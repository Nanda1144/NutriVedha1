// OR1-OR5 for customers and OA1-OA3 for administrators.
import { Request, Router } from 'express';
import { z } from 'zod';
import {
  adminGuard, asyncHandler, audit, badRequest, db, getAuth, likeTerm, notFound, notify, pageQuery, paginated,
  parseInput, requireAuth, sendCreated, sendOk, sendRaw, uuidParam,
} from '@nutrivedha/shared';
import * as repo from './orders.repository.js';

const checkoutSchema = z.object({
  items: z.array(z.object({
    productId: z.guid().optional(), product: z.object({ id: z.guid() }).optional(), quantity: z.number().int().min(1).max(1000),
  }).refine((i) => i.productId ?? i.product, 'productId is required')).min(1).max(50),
  deliveryAddressId: z.guid().optional(),
  deliveryAddress: z.object({ id: z.guid() }).optional(),
  paymentMethod: z.enum(['UPI', 'NetBanking', 'Card', 'Cash on Delivery']),
  idempotencyKey: z.string().min(8).max(100).optional(),
}).refine((b) => b.deliveryAddressId ?? b.deliveryAddress, { message: 'A delivery address is required.' });

const tell = (userId: string, title: string, message: string) =>
  notify({ recipientType: 'USER', recipientId: userId, type: 'ORDER_UPDATE', title, message, link: '/orders' });

async function mine(id: string, userId: string) {
  const [order] = await repo.loadOrders('o.id = $1 AND o.user_id = $2', [id, userId]);
  if (!order) throw notFound('Order not found.');
  return repo.toUserOrder(order);
}

export function userOrderRouter(): Router {
  const router = Router();

  router.post('/checkout', requireAuth, asyncHandler(async (req, res) => {
    const body = parseInput(checkoutSchema, req.body);
    const merged = new Map<string, number>();
    for (const i of body.items) {
      const id = (i.productId ?? i.product!.id).toLowerCase();
      merged.set(id, (merged.get(id) ?? 0) + i.quantity);
    }
    const userId = getAuth(req).userId;
    const key = body.idempotencyKey ?? req.header('idempotency-key')?.slice(0, 100);
    const { id, created } = await repo.checkout(userId, {
      items: [...merged].map(([productId, quantity]) => ({ productId, quantity })),
      addressId: body.deliveryAddressId ?? body.deliveryAddress!.id, paymentMethod: body.paymentMethod, idempotencyKey: key,
    });
    const order = await mine(id, userId);
    if (!created) return sendOk(res, order);
    await tell(userId, 'Order placed', `Order ${order.orderNumber} has been placed.`);
    sendCreated(res, order);
  }));

  router.get('/my-orders', requireAuth, asyncHandler(async (req, res) => {
    const q = parseInput(z.object({ ...pageQuery, limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
    const rows = await repo.loadOrders('o.user_id = $1', [getAuth(req).userId, q.limit, (q.page - 1) * q.limit],
      'ORDER BY o.created_at DESC, o.id LIMIT $2 OFFSET $3');
    sendOk(res, rows.map(repo.toUserOrder));
  }));

  router.get('/:id', requireAuth, asyncHandler(async (req, res) =>
    sendOk(res, await mine(uuidParam(req.params.id), getAuth(req).userId))));
  router.get('/:id/tracking', requireAuth, asyncHandler(async (req, res) =>
    sendOk(res, (await mine(uuidParam(req.params.id), getAuth(req).userId)).trackingTimeline)));

  router.post('/:id/cancel', requireAuth, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const userId = getAuth(req).userId;
    await repo.cancelByUser(id, userId);
    const order = await mine(id, userId);
    await tell(userId, 'Order cancelled', `Order ${order.orderNumber} was cancelled.`);
    await audit({ actorId: userId, actorRole: getAuth(req).role, action: 'ORDER_CANCEL', targetType: 'order', targetId: id,
      description: 'Cancelled by customer.', ip: req.ip });
    sendOk(res, order);
  }));

  return router;
}

async function adminOrder(id: string) {
  const [order] = await repo.loadOrders('o.id = $1', [id]);
  if (!order) throw notFound('Order not found.');
  return repo.toAdminOrder(order);
}

const record = (req: Request, action: string, id: string, description: string) => audit({
  actorId: getAuth(req).userId, actorRole: getAuth(req).role, action, targetType: 'order', targetId: id, description, ip: req.ip,
});

export function adminOrderRouter(): Router {
  const router = Router();

  router.get('/', ...adminGuard('orders:read', 'orders:manage'), asyncHandler(async (req, res) => {
    const q = parseInput(z.object({
      ...pageQuery, search: z.string().max(100).optional(), status: z.string().max(20).optional(), paymentStatus: z.string().max(20).optional(),
    }), req.query);
    const pick = (v?: string) => (v && v !== 'ALL' ? v : null);
    const params = [q.search ? likeTerm(q.search) : null, pick(q.status), pick(q.paymentStatus)];
    const where = `($1::text IS NULL OR o.order_number ILIKE $1 OR u.full_name ILIKE $1 OR u.email ILIKE $1)
      AND ($2::text IS NULL OR o.status = $2) AND ($3::text IS NULL OR pay.status = $3)`;
    const count = await db.one<any>(
      `SELECT COUNT(*)::int AS n FROM orders o LEFT JOIN payments pay ON pay.order_id = o.id JOIN users u ON u.id = o.user_id
        WHERE ${where}`, params);
    const rows = await repo.loadOrders(where, [...params, q.limit, (q.page - 1) * q.limit],
      'ORDER BY o.created_at DESC, o.id LIMIT $4 OFFSET $5');
    sendRaw(res, paginated(rows.map(repo.toAdminOrder), count!.n, q.page, q.limit));
  }));

  router.get('/:id', ...adminGuard('orders:read', 'orders:manage'), asyncHandler(async (req, res) =>
    sendRaw(res, await adminOrder(uuidParam(req.params.id)))));

  router.patch('/:id/status', ...adminGuard('orders:write', 'orders:manage'), asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const body = parseInput(z.object({
      status: z.enum(repo.STATUSES), carrier: z.string().trim().max(80).optional(),
      trackingNumber: z.string().trim().max(80).optional(), note: z.string().trim().max(500).optional(),
      location: z.string().trim().max(150).optional(),
    }), req.body);
    const userId = await repo.changeStatus(id, body);
    await record(req, 'ORDER_STATUS_UPDATE', id, `Status set to ${body.status}.`);
    const order = await adminOrder(id);
    await tell(userId, 'Order update', `Order ${order.orderNumber} is now ${body.status}.`);
    sendRaw(res, order);
  }));

  router.post('/:id/refund', ...adminGuard('orders:refund'), asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const { amount } = parseInput(z.object({ amount: z.number().positive().optional() }), req.body ?? {});
    if (amount !== undefined) {
      const order = await adminOrder(id);
      if (amount !== order.totalAmount) throw badRequest('Only full refunds are supported.');
    }
    const result = await repo.refundByAdmin(id);
    await record(req, 'ORDER_REFUND_PROCESSED', id, `Refund ${result.status}.`);
    await tell(result.userId, 'Refund update', result.status === 'REFUNDED' ? 'Your refund is complete.' : 'Your refund is being processed.');
    sendRaw(res, await adminOrder(id));
  }));

  return router;
}
