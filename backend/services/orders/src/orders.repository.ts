import { AppError, conflict, db, DbClient, notFound } from '@nutrivedha/shared';
import { payments } from './payments.js';

export const MILESTONES = ['Order Placed', 'Quality Verified', 'Dispatched from Farm Hub', 'Out for Delivery', 'Delivered'] as const;
export const STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const;
export type Status = (typeof STATUSES)[number];
const RANK: Record<string, number> = { PENDING: 0, CONFIRMED: 0, PROCESSING: 1, SHIPPED: 2, OUT_FOR_DELIVERY: 3, DELIVERED: 4 };
export const CANCELLABLE = ['PENDING', 'CONFIRMED', 'PROCESSING'];
export const TRANSITIONS: Record<string, Status[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

const BASE = `SELECT o.*, pay.status AS payment_status, pay.transaction_reference,
    u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone
  FROM orders o LEFT JOIN payments pay ON pay.order_id = o.id JOIN users u ON u.id = o.user_id`;

export async function loadOrders(where: string, params: unknown[], tail = 'ORDER BY o.created_at DESC, o.id') {
  const orders = await db.many<any>(`${BASE} WHERE ${where} ${tail}`, params);
  const ids = orders.map((o) => o.id);
  if (!ids.length) return [];
  const [items, events] = await Promise.all([
    db.many<any>(`SELECT i.*, COALESCE(i.product_title, p.title) AS title, COALESCE(i.product_image, p.image_url, '') AS image
      FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = ANY($1::uuid[]) ORDER BY title`, [ids]),
    db.many<any>(`SELECT * FROM tracking_events WHERE order_id = ANY($1::uuid[]) ORDER BY event_time`, [ids]),
  ]);
  return orders.map((o) => ({ ...o, items: items.filter((i) => i.order_id === o.id), events: events.filter((e) => e.order_id === o.id) }));
}

const address = (o: any) => o.address_snapshot ?? {};
const label = (status: string) => (status === 'CANCELLED' ? 'Cancelled' : MILESTONES[RANK[status] ?? 0]);
const paymentLabel = (s: string) => (s === 'PAID' || s === 'REFUND_PENDING' ? 'Paid' : s === 'REFUNDED' ? 'Refunded' : 'Pending');

/** Recorded events plus, for open orders, the remaining steps marked as not completed. */
export function timeline(o: any) {
  const done = new Map<string, any>(o.events.map((e: any) => [e.milestone, e]));
  const present = (milestone: string, e?: any, completed = Boolean(e)) => ({
    milestone, completed, timestamp: e ? new Date(e.event_time).toISOString() : '', location: e?.location ?? '', notes: e?.notes ?? '',
  });
  if (o.status === 'CANCELLED') return o.events.map((e: any) => present(e.milestone, e));
  return MILESTONES.map((m, i) => present(m, done.get(m), i <= RANK[o.status]));
}

const eta = (o: any) => new Date(new Date(o.created_at).getTime() + 3 * 86_400_000).toISOString().slice(0, 10);

export const toUserOrder = (o: any) => ({
  id: o.id, orderNumber: o.order_number, userId: o.user_id,
  items: o.items.map((i: any) => ({
    productId: i.product_id, productTitle: i.title, productImage: i.image,
    unitPriceINR: Number(i.unit_price), quantity: i.quantity, subtotalINR: Number(i.subtotal),
  })),
  deliveryAddress: address(o),
  totalAmountINR: Number(o.total_amount), discountINR: Number(o.discount_amount), deliveryFeeINR: Number(o.delivery_fee),
  finalAmountINR: Number(o.final_amount), paymentMethod: o.payment_method, paymentStatus: paymentLabel(o.payment_status),
  transactionReference: o.transaction_reference ?? undefined, orderStatus: label(o.status),
  trackingTimeline: timeline(o), estimatedDeliveryDate: eta(o), createdAt: o.created_at,
});

export const toAdminOrder = (o: any) => ({
  id: o.id, orderNumber: o.order_number, customerId: o.user_id, customerName: o.customer_name,
  customerEmail: o.customer_email, customerMobile: o.customer_phone ?? '',
  items: o.items.map((i: any) => ({
    id: i.id, productId: i.product_id, name: i.title, quantity: i.quantity,
    unitPrice: Number(i.unit_price), totalPrice: Number(i.subtotal), imageUrl: i.image,
  })),
  subtotal: Number(o.total_amount), discount: Number(o.discount_amount), tax: Number(o.tax_amount),
  deliveryFee: Number(o.delivery_fee), totalAmount: Number(o.final_amount),
  status: o.status === 'OUT_FOR_DELIVERY' ? 'SHIPPED' : o.status,
  paymentStatus: o.payment_status === 'REFUND_PENDING' ? 'PAID' : (o.payment_status ?? 'PENDING'),
  paymentMethod: o.payment_method,
  shippingAddress: {
    street: [address(o).addressLine1, address(o).addressLine2].filter(Boolean).join(', '),
    city: address(o).city ?? '', state: address(o).state ?? '', pincode: address(o).postalCode ?? '',
  },
  trackingNumber: o.tracking_number ?? undefined, carrier: o.carrier ?? undefined,
  createdAt: o.created_at, updatedAt: o.updated_at,
  timeline: timeline(o).map((t: any) => ({ step: t.milestone, label: t.milestone, timestamp: t.timestamp, completed: t.completed, description: t.notes })),
});

const addEvent = (tx: DbClient, orderId: string, milestone: string, location: string, notes: string) =>
  tx.query(`INSERT INTO tracking_events (order_id, milestone, location, notes) VALUES ($1, $2, $3, $4)`,
    [orderId, milestone, location, notes]);

export interface Checkout {
  items: { productId: string; quantity: number }[];
  addressId: string;
  paymentMethod: string;
  idempotencyKey?: string;
}

/** Money is added up in paise to avoid rounding errors. */
export async function checkout(userId: string, input: Checkout): Promise<{ id: string; created: boolean }> {
  return db.transaction(async (tx) => {
    if (input.idempotencyKey) {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${userId}:${input.idempotencyKey}`]);
      const old = await tx.query(`SELECT id FROM orders WHERE user_id = $1 AND idempotency_key = $2`, [userId, input.idempotencyKey]);
      if (old.rows[0]) return { id: old.rows[0].id as string, created: false };
    }
    const found = await tx.query(
      `SELECT id, user_id AS "userId", address_line1 AS "addressLine1", address_line2 AS "addressLine2", city, state,
              postal_code AS "postalCode", country, is_default AS "isDefault", created_at AS "createdAt"
         FROM user_addresses WHERE id = $1 AND user_id = $2`, [input.addressId, userId]);
    if (!found.rows[0]) throw notFound('Delivery address not found.');

    // Rows are locked in id order so that two checkouts cannot deadlock.
    const ids = input.items.map((i) => i.productId);
    const locked = await tx.query(
      `SELECT p.id, p.title, p.image_url, p.stock_quantity, COALESCE(p.discount_price, p.price) AS price
         FROM products p JOIN product_categories c ON c.id = p.category_id
        WHERE p.id = ANY($1::uuid[]) AND p.is_active AND p.deleted_at IS NULL AND c.status = 'ACTIVE'
        ORDER BY p.id FOR UPDATE OF p`, [ids]);
    const products = new Map(locked.rows.map((p) => [p.id, p]));
    const lines = input.items.map((item) => {
      const product = products.get(item.productId);
      if (!product) throw conflict('A product is no longer available.', { productId: item.productId });
      if (product.stock_quantity < item.quantity) throw conflict(`Only ${product.stock_quantity} of ${product.title} in stock.`);
      const unit = Math.round(Number(product.price) * 100);
      return { ...item, product, unit, total: unit * item.quantity };
    });
    const subtotal = lines.reduce((sum, l) => sum + l.total, 0);
    const discount = Math.min(5000, subtotal);
    const fee = subtotal > 100_000 ? 0 : 4000;
    const final = subtotal - discount + fee;

    const number = await tx.query(
      `SELECT 'NV-' || to_char(NOW(), 'YYYY') || '-' || lpad(nextval('order_number_seq')::text, 5, '0') AS n`);
    const orderNumber: string = number.rows[0].n;
    const order = await tx.query(
      `INSERT INTO orders (order_number, user_id, delivery_address_id, total_amount, discount_amount, delivery_fee,
                           final_amount, status, payment_method, idempotency_key, address_snapshot)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',$8,$9,$10) RETURNING id`,
      [orderNumber, userId, input.addressId, subtotal / 100, discount / 100, fee / 100, final / 100, input.paymentMethod,
        input.idempotencyKey ?? null, JSON.stringify(found.rows[0])]);
    const id: string = order.rows[0].id;
    for (const l of lines) {
      await tx.query(
        `INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal, product_title, product_image)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, l.productId, l.quantity, l.unit / 100, l.total / 100, l.product.title, l.product.image_url]);
      await tx.query(
        `UPDATE products SET stock_quantity = stock_quantity - $2, sales_count = sales_count + $2, updated_at = NOW()
          WHERE id = $1`, [l.productId, l.quantity]);
    }
    await addEvent(tx, id, MILESTONES[0], 'NutriVedha', 'Order received.');

    const charge = await payments().charge({ orderNumber, amount: final / 100, method: input.paymentMethod });
    if (charge.status === 'FAILED') throw new AppError(402, 'PAYMENT_FAILED', 'Payment was not successful.');
    await tx.query(
      `INSERT INTO payments (order_id, transaction_reference, payment_gateway, amount, currency, status, paid_at)
       VALUES ($1,$2,$3,$4,'INR',$5::varchar, CASE WHEN $5::varchar = 'PAID' THEN NOW() END)`,
      [id, charge.reference, payments().name, final / 100, charge.status]);
    await tx.query(`UPDATE carts SET items = '[]'::jsonb, updated_at = NOW() WHERE user_id = $1`, [userId]);
    return { id, created: true };
  });
}

async function lockOrder(tx: DbClient, id: string, userId?: string) {
  const found = await tx.query(`SELECT * FROM orders WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2) FOR UPDATE`,
    [id, userId ?? null]);
  if (!found.rows[0]) throw notFound('Order not found.');
  return found.rows[0];
}

/** Runs only on the move to CANCELLED, so stock is returned exactly once. */
async function cancelLocked(tx: DbClient, orderId: string, note: string) {
  await tx.query(`UPDATE orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1`, [orderId]);
  await tx.query(
    `UPDATE products p SET stock_quantity = p.stock_quantity + i.quantity,
            sales_count = GREATEST(p.sales_count - i.quantity, 0), updated_at = NOW()
       FROM (SELECT product_id, SUM(quantity)::int AS quantity FROM order_items WHERE order_id = $1 GROUP BY product_id) i
      WHERE p.id = i.product_id`, [orderId]);
  await addEvent(tx, orderId, 'Cancelled', 'NutriVedha', note);
}

/** Returns the new payment status, or null when there was nothing to refund. */
async function refundLocked(tx: DbClient, orderId: string): Promise<string | null> {
  const payment = (await tx.query(`SELECT * FROM payments WHERE order_id = $1 FOR UPDATE`, [orderId])).rows[0];
  if (!payment || !['PAID', 'REFUND_PENDING'].includes(payment.status)) return null;
  const result = await payments().refund(payment.transaction_reference, Number(payment.amount));
  const status = result.status === 'REFUNDED' ? 'REFUNDED' : 'REFUND_PENDING';
  await tx.query(
    `UPDATE payments SET status = $2::varchar, refund_reference = $3,
            refunded_at = CASE WHEN $2::varchar = 'REFUNDED' THEN NOW() END WHERE id = $1`,
    [payment.id, status, result.status === 'FAILED' ? null : result.reference]);
  return status;
}

export async function cancelByUser(orderId: string, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId, userId);
    if (!CANCELLABLE.includes(order.status)) throw conflict(`An order that is ${order.status} cannot be cancelled.`);
    await cancelLocked(tx, orderId, 'Cancelled by customer.');
    await refundLocked(tx, orderId);
  });
}

export async function changeStatus(
  orderId: string, input: { status: Status; carrier?: string; trackingNumber?: string; note?: string; location?: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (!TRANSITIONS[order.status]?.includes(input.status)) throw conflict(`Cannot change ${order.status} to ${input.status}.`);
    if (input.status === 'CANCELLED') {
      await cancelLocked(tx, orderId, input.note ?? 'Cancelled by NutriVedha.');
      await refundLocked(tx, orderId);
    } else {
      await tx.query(
        `UPDATE orders SET status = $2, carrier = COALESCE($3, carrier), tracking_number = COALESCE($4, tracking_number),
                updated_at = NOW() WHERE id = $1`, [orderId, input.status, input.carrier ?? null, input.trackingNumber ?? null]);
      // PENDING -> CONFIRMED stays on the first milestone, which already exists.
      if (RANK[input.status] !== RANK[order.status]) {
        await addEvent(tx, orderId, label(input.status), input.location ?? '', input.note ?? '');
      }
      if (input.status === 'DELIVERED') {
        await tx.query(`UPDATE payments SET status = 'PAID', paid_at = NOW() WHERE order_id = $1 AND status = 'PENDING'
          AND EXISTS (SELECT 1 FROM orders WHERE id = $1 AND payment_method = 'Cash on Delivery')`, [orderId]);
      }
    }
    return order.user_id as string;
  });
}

export async function refundByAdmin(orderId: string): Promise<{ userId: string; status: string }> {
  return db.transaction(async (tx) => {
    const order = await lockOrder(tx, orderId);
    const status = await refundLocked(tx, orderId);
    if (!status) throw conflict('This order has no payment that can be refunded.');
    if (CANCELLABLE.includes(order.status)) await cancelLocked(tx, orderId, 'Cancelled and refunded.');
    return { userId: order.user_id as string, status };
  });
}
