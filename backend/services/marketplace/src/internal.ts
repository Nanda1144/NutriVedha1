// MK10: service-to-service stock APIs. Orders locks stock itself inside the shared database;
// reserve is for other callers.
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, conflict, db, notFound, parseInput, requireInternal, sendOk, uuidParam } from '@nutrivedha/shared';
import { itemsSchema } from './catalog.js';

export function internalRouter(): Router {
  const router = Router();

  router.get('/products/:id/stock', requireInternal, asyncHandler(async (req, res) => {
    const row = await db.one<any>(
      `SELECT id AS "productId", is_active AND deleted_at IS NULL AS "isActive",
              COALESCE(discount_price, price)::float AS price, stock_quantity AS "stockQuantity"
         FROM products WHERE id = $1`, [uuidParam(req.params.id)]);
    if (!row) throw notFound('Product not found.');
    sendOk(res, row);
  }));

  router.post('/products/reserve', requireInternal, asyncHandler(async (req, res) => {
    const body = parseInput(z.object({ idempotencyKey: z.string().min(8).max(100), items: itemsSchema }), req.body);
    const items = [...body.items].sort((a, b) => a.productId.localeCompare(b.productId));
    const repeated = await db.transaction(async (client) => {
      const fresh = await client.query(
        `INSERT INTO stock_reservations (idempotency_key, items) VALUES ($1, $2::jsonb) ON CONFLICT DO NOTHING RETURNING 1`,
        [body.idempotencyKey, JSON.stringify(items)]);
      if (!fresh.rows.length) return true;
      for (const item of items) {
        const done = await client.query(
          `UPDATE products SET stock_quantity = stock_quantity - $2, updated_at = NOW()
            WHERE id = $1 AND is_active AND deleted_at IS NULL AND stock_quantity >= $2 RETURNING id`,
          [item.productId, item.quantity]);
        if (!done.rows.length) throw conflict('Not enough stock to reserve.', { productId: item.productId });
      }
      return false;
    });
    sendOk(res, { reserved: true, repeated });
  }));

  return router;
}
