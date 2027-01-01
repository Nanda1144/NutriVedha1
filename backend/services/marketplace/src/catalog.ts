// MK1-MK5: public catalog, wishlist and cart.
import { Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, badRequest, conflict, db, getAuth, likeTerm, metaFor, notFound, pageQuery, parseInput,
  requireAuth, sendOk, uuidParam,
} from '@nutrivedha/shared';

export const PRODUCT_FIELDS = `p.id, p.category_id, p.title, p.description, p.price, p.discount_price, p.stock_quantity,
  p.unit, p.origin_region, p.farmer_name, p.is_organic, p.dosha_tags, p.rating, p.review_count, p.image_url,
  p.ingredients, to_char(p.harvest_date, 'YYYY-MM-DD') AS harvest_date`;
const VISIBLE = `p.is_active AND p.deleted_at IS NULL AND c.status = 'ACTIVE'`;
const FROM = `FROM products p JOIN product_categories c ON c.id = p.category_id`;

export const toProduct = (p: any) => ({
  id: p.id, categoryId: p.category_id, title: p.title, description: p.description,
  priceINR: Number(p.discount_price ?? p.price),
  originalPriceINR: p.discount_price == null ? undefined : Number(p.price),
  stockQuantity: p.stock_quantity, unit: p.unit ?? '', originRegion: p.origin_region ?? '',
  farmerName: p.farmer_name ?? undefined, isOrganicCertified: p.is_organic, doshaRecommendation: p.dosha_tags,
  rating: Number(p.rating), reviewCount: p.review_count, imageUrl: p.image_url ?? '', ingredients: p.ingredients,
  harvestDate: p.harvest_date ?? undefined, isAvailable: p.stock_quantity > 0,
});

const SORTS = {
  'price-low': 'COALESCE(p.discount_price, p.price) ASC',
  'price-high': 'COALESCE(p.discount_price, p.price) DESC',
  rating: 'p.rating DESC, p.review_count DESC',
  newest: 'p.created_at DESC',
} as const;

/** Accepts both {productId} and the frontend's {product: {id}} cart shape. */
export const itemsSchema = z.array(
  z.object({ productId: z.guid().optional(), product: z.object({ id: z.guid() }).optional(), quantity: z.number().int().min(1).max(1000) })
    .refine((i) => i.productId ?? i.product, 'productId is required'),
).max(50).transform((items) => {
  const merged = new Map<string, number>();
  for (const i of items) {
    const id = (i.productId ?? i.product!.id).toLowerCase();
    merged.set(id, (merged.get(id) ?? 0) + i.quantity);
  }
  return [...merged].map(([productId, quantity]) => ({ productId, quantity }));
});

async function visibleProduct(id: string) {
  const row = await db.one<any>(`SELECT ${PRODUCT_FIELDS} ${FROM} WHERE p.id = $1 AND ${VISIBLE}`, [id]);
  if (!row) throw notFound('Product not found.');
  return row;
}

async function cart(userId: string) {
  const row = await db.one<any>(`SELECT items FROM carts WHERE user_id = $1`, [userId]);
  const items: { productId: string; quantity: number }[] = row?.items ?? [];
  if (!items.length) return [];
  const products = await db.many<any>(
    `SELECT ${PRODUCT_FIELDS} ${FROM} WHERE p.id = ANY($1::uuid[]) AND ${VISIBLE}`, [items.map((i) => i.productId)]);
  const byId = new Map(products.map((p) => [p.id, toProduct(p)]));
  // Products withdrawn since they were added are left out.
  return items.filter((i) => byId.has(i.productId)).map((i) => ({ product: byId.get(i.productId)!, quantity: i.quantity }));
}

export function catalogRouter(): Router {
  const router = Router();

  router.get('/categories', asyncHandler(async (_req, res) => {
    sendOk(res, await db.many(
      `SELECT c.id, c.name, c.slug, COALESCE(c.description, '') AS description, c.icon,
              COUNT(p.id)::int AS "productCount"
         FROM product_categories c
         LEFT JOIN products p ON p.category_id = c.id AND p.is_active AND p.deleted_at IS NULL
        WHERE c.status = 'ACTIVE' GROUP BY c.id ORDER BY c.display_order, c.name`));
  }));

  router.get('/products', asyncHandler(async (req, res) => {
    const q = parseInput(z.object({
      ...pageQuery,
      limit: z.coerce.number().int().min(1).max(100).default(100),
      categoryId: z.union([z.literal('all'), z.guid()]).optional(),
      search: z.string().trim().max(100).optional(),
      sort: z.enum(['price-low', 'price-high', 'rating', 'newest', 'featured']).default('newest'),
    }), req.query);
    const params = [q.categoryId && q.categoryId !== 'all' ? q.categoryId : null, q.search ? likeTerm(q.search) : null];
    const where = `${VISIBLE} AND ($1::uuid IS NULL OR p.category_id = $1)
      AND ($2::text IS NULL OR p.title ILIKE $2 OR p.description ILIKE $2)`;
    const count = await db.one<any>(`SELECT COUNT(*)::int AS total ${FROM} WHERE ${where}`, params);
    const sort = q.sort === 'featured' ? 'rating' : q.sort;
    const rows = await db.many<any>(
      `SELECT ${PRODUCT_FIELDS} ${FROM} WHERE ${where} ORDER BY ${SORTS[sort]}, p.id LIMIT $3 OFFSET $4`,
      [...params, q.limit, (q.page - 1) * q.limit]);
    res.json({ success: true, data: rows.map(toProduct),
      meta: metaFor(res, { total: count.total, page: q.page, limit: q.limit }) });
  }));

  router.get('/products/:id', asyncHandler(async (req, res) =>
    sendOk(res, toProduct(await visibleProduct(uuidParam(req.params.id))))));

  const wishlist = async (userId: string) => (await db.many<any>(
    `SELECT w.created_at, ${PRODUCT_FIELDS} ${FROM} JOIN wishlists w ON w.product_id = p.id
      WHERE w.user_id = $1 AND ${VISIBLE} ORDER BY w.created_at DESC`, [userId]))
    .map((r) => ({ productId: r.id, addedAt: r.created_at, product: toProduct(r) }));

  router.get('/wishlist', requireAuth, asyncHandler(async (req, res) => sendOk(res, await wishlist(getAuth(req).userId))));
  router.post('/wishlist/:productId', requireAuth, asyncHandler(async (req, res) => {
    const productId = uuidParam(req.params.productId);
    await visibleProduct(productId);
    await db.query(`INSERT INTO wishlists (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [getAuth(req).userId, productId]);
    sendOk(res, await wishlist(getAuth(req).userId));
  }));
  router.delete('/wishlist/:productId', requireAuth, asyncHandler(async (req, res) => {
    const gone = await db.one(`DELETE FROM wishlists WHERE user_id = $1 AND product_id = $2 RETURNING id`,
      [getAuth(req).userId, uuidParam(req.params.productId)]);
    if (!gone) throw notFound('Item is not in your wishlist.');
    sendOk(res, await wishlist(getAuth(req).userId));
  }));

  router.get('/cart', requireAuth, asyncHandler(async (req, res) => sendOk(res, await cart(getAuth(req).userId))));
  router.put('/cart', requireAuth, asyncHandler(async (req, res) => {
    const { items } = parseInput(z.object({ items: itemsSchema }), req.body);
    if (items.length) {
      const rows = await db.many<any>(`SELECT p.id, p.title, p.stock_quantity ${FROM} WHERE p.id = ANY($1::uuid[]) AND ${VISIBLE}`,
        [items.map((i) => i.productId)]);
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const item of items) {
        const product = byId.get(item.productId);
        if (!product) throw badRequest('A product in the cart is not available.', { productId: item.productId });
        if (item.quantity > product.stock_quantity) throw conflict(`Only ${product.stock_quantity} of ${product.title} in stock.`);
      }
    }
    // One row per user; a single upsert keeps concurrent updates consistent.
    await db.query(
      `INSERT INTO carts (user_id, items) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET items = EXCLUDED.items, updated_at = NOW()`,
      [getAuth(req).userId, JSON.stringify(items)]);
    sendOk(res, await cart(getAuth(req).userId));
  }));

  return router;
}
