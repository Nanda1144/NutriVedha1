// MK6-MK8: admin products and categories. Responses are raw JSON for the admin portal.
import { randomBytes } from 'node:crypto';
import { Request, Router } from 'express';
import { z } from 'zod';
import {
  adminGuard, asyncHandler, audit, badRequest, conflict, db, getAuth, likeTerm, notFound, pageQuery, paginated,
  parseInput, sendNoContent, sendRaw, uuidParam,
} from '@nutrivedha/shared';

const LOW_STOCK = 20;
const GROUPS = ['HERBAL_SUPPLEMENTS', 'AYURVEDIC_FOODS', 'ORGANIC_CROPS', 'WELLNESS_OILS', 'TEAS_INFUSIONS'] as const;
const STATUS = `CASE WHEN NOT p.is_active THEN 'DRAFT' WHEN p.stock_quantity = 0 THEN 'OUT_OF_STOCK'
  WHEN p.stock_quantity <= ${LOW_STOCK} THEN 'LOW_STOCK' ELSE 'IN_STOCK' END`;
const SELECT = `SELECT p.*, c.product_group, ${STATUS} AS stock_status
  FROM products p JOIN product_categories c ON c.id = p.category_id WHERE p.deleted_at IS NULL`;

const toAdmin = (p: any) => ({
  id: p.id, name: p.title, sanskritName: p.sanskrit_name, category: p.product_group, categoryId: p.category_id,
  price: Number(p.price), discountPrice: p.discount_price == null ? undefined : Number(p.discount_price),
  stock: p.stock_quantity, sku: p.sku, status: p.stock_status, rating: Number(p.rating), salesCount: p.sales_count,
  description: p.description, doshaTags: p.dosha_tags, imageUrl: p.image_url ?? '',
  farmerName: p.farmer_name ?? undefined, createdAt: p.created_at, updatedAt: p.updated_at,
});

const text = (max: number) => z.string().trim().min(1).max(max);
const list = z.array(text(100)).max(40);
const productSchema = z.object({
  name: text(255), sanskritName: z.string().trim().max(150), description: text(5000),
  category: z.enum(GROUPS), categoryId: z.guid(),
  price: z.number().min(0).max(1_000_000), discountPrice: z.number().min(0).nullable(),
  stock: z.number().int().min(0).max(1_000_000), sku: text(60),
  status: z.enum(['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK', 'DRAFT']),
  unit: z.string().max(40), originRegion: z.string().max(150), farmerName: z.string().max(150),
  isOrganicCertified: z.boolean(), doshaTags: list, ingredients: list,
  imageUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(2000)]),
}).partial();
type ProductInput = z.infer<typeof productSchema>;

const record = (req: Request, action: string, id: string) => audit({
  actorId: getAuth(req).userId, actorRole: getAuth(req).role, action, targetType: 'product', targetId: id,
  description: action, ip: req.ip,
});

async function one(id: string) {
  const row = await db.one<any>(`${SELECT} AND p.id = $1`, [id]);
  if (!row) throw notFound('Product not found.');
  return toAdmin(row);
}

async function categoryFor(input: ProductInput): Promise<string | undefined> {
  if (!input.categoryId && !input.category) return undefined;
  const row = input.categoryId
    ? await db.one<any>(`SELECT id FROM product_categories WHERE id = $1`, [input.categoryId])
    : await db.one<any>(`SELECT id FROM product_categories WHERE product_group = $1 ORDER BY display_order, name LIMIT 1`, [input.category]);
  if (!row) throw badRequest('Category does not exist.');
  return row.id;
}

/** Column names are fixed here; only values come from the client. */
async function columns(input: ProductInput): Promise<[string, unknown][]> {
  const values: Record<string, unknown> = {
    title: input.name, sanskrit_name: input.sanskritName, description: input.description,
    category_id: await categoryFor(input), price: input.price, discount_price: input.discountPrice,
    stock_quantity: input.stock, sku: input.sku, unit: input.unit, origin_region: input.originRegion,
    farmer_name: input.farmerName, is_organic: input.isOrganicCertified, dosha_tags: input.doshaTags,
    ingredients: input.ingredients, image_url: input.imageUrl,
    is_active: input.status === undefined ? undefined : input.status !== 'DRAFT',
  };
  return Object.entries(values).filter(([, v]) => v !== undefined);
}

export function adminProductRouter(): Router {
  const router = Router();
  const read = adminGuard('products:read', 'marketplace:manage');
  const write = adminGuard('products:write', 'marketplace:manage');

  router.get('/', ...read, asyncHandler(async (req, res) => {
    const q = parseInput(z.object({
      ...pageQuery, search: z.string().max(100).optional(), category: z.string().max(40).optional(), status: z.string().max(20).optional(),
    }), req.query);
    const pick = (v?: string) => (v && v !== 'ALL' ? v : null);
    const params = [q.search ? likeTerm(q.search) : null, pick(q.category), pick(q.status)];
    const where = `AND ($1::text IS NULL OR p.title ILIKE $1 OR p.sku ILIKE $1)
      AND ($2::text IS NULL OR c.product_group = $2) AND ($3::text IS NULL OR ${STATUS} = $3)`;
    const count = await db.one<any>(`SELECT COUNT(*)::int AS n FROM (${SELECT} ${where}) x`, params);
    const rows = await db.many<any>(`${SELECT} ${where} ORDER BY p.created_at DESC, p.id LIMIT $4 OFFSET $5`,
      [...params, q.limit, (q.page - 1) * q.limit]);
    sendRaw(res, paginated(rows.map(toAdmin), count!.n, q.page, q.limit));
  }));

  router.get('/:id', ...read, asyncHandler(async (req, res) => sendRaw(res, await one(uuidParam(req.params.id)))));

  router.post('/', ...write, asyncHandler(async (req, res) => {
    const input = parseInput(productSchema, req.body);
    if (!input.name || !input.description || input.price === undefined || (!input.category && !input.categoryId)) {
      throw badRequest('name, description, price and category are required.');
    }
    if (input.discountPrice != null && input.discountPrice > input.price) throw badRequest('Discount price exceeds the price.');
    input.sku ??= `NV-${randomBytes(5).toString('hex').toUpperCase()}`;
    const entries = await columns(input);
    const row = await db.one<any>(
      `INSERT INTO products (${entries.map(([c]) => c).join(', ')})
       VALUES (${entries.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, entries.map(([, v]) => v));
    await record(req, 'PRODUCT_CREATE', row!.id);
    sendRaw(res, await one(row!.id), 201);
  }));

  router.put('/:id', ...write, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const input = parseInput(productSchema, req.body);
    const current = await one(id);
    const price = input.price ?? current.price;
    const discount = input.discountPrice === undefined ? current.discountPrice : input.discountPrice;
    if (discount != null && discount > price) throw badRequest('Discount price exceeds the price.');
    const entries = await columns(input);
    if (entries.length) {
      await db.query(`UPDATE products SET ${entries.map(([c], i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
        [id, ...entries.map(([, v]) => v)]);
    }
    await record(req, 'PRODUCT_UPDATE', id);
    sendRaw(res, await one(id));
  }));

  // Soft delete, so existing order lines keep their product.
  router.delete('/:id', ...write, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const row = await db.one(`UPDATE products SET deleted_at = NOW(), is_active = FALSE, updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL RETURNING id`, [id]);
    if (!row) throw notFound('Product not found.');
    await record(req, 'PRODUCT_DELETE', id);
    sendNoContent(res);
  }));

  return router;
}

const categorySchema = z.object({
  name: text(100), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(100),
  description: z.string().trim().max(1000), icon: text(60), parentCategory: z.string().max(100).nullable(),
  status: z.enum(['ACTIVE', 'HIDDEN']), displayOrder: z.number().int().min(0).max(10_000),
}).partial();

const CATEGORY = `SELECT c.id, c.name, c.slug, COALESCE(c.description, '') AS description, c.icon,
  parent.name AS "parentCategory", c.status, c.display_order AS "displayOrder", c.created_at AS "createdAt",
  (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL)::int AS "productCount"
  FROM product_categories c LEFT JOIN product_categories parent ON parent.id = c.parent_id`;

async function category(id: string) {
  const row = await db.one<any>(`${CATEGORY} WHERE c.id = $1`, [id]);
  if (!row) throw notFound('Category not found.');
  return { ...row, parentCategory: row.parentCategory ?? undefined };
}

async function saveCategory(input: z.infer<typeof categorySchema>, id?: string): Promise<string> {
  return db.transaction(async (client) => {
    // Serialises tree edits so two requests cannot create a cycle between them.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('product_categories'))`);
    let parentId: string | null | undefined;
    if (input.parentCategory !== undefined) {
      parentId = null;
      if (input.parentCategory) {
        const found = await client.query(`SELECT id FROM product_categories WHERE name = $1 OR id::text = $1`, [input.parentCategory]);
        parentId = found.rows[0]?.id;
        if (!parentId) throw badRequest('Parent category does not exist.');
        const cycle = id ? await client.query(
          `WITH RECURSIVE up AS (SELECT id, parent_id FROM product_categories WHERE id = $1
             UNION SELECT c.id, c.parent_id FROM product_categories c JOIN up ON c.id = up.parent_id)
           SELECT 1 FROM up WHERE id = $2`, [parentId, id]) : null;
        if (cycle?.rows.length) throw badRequest('A category cannot be inside itself.');
      }
    }
    const entries = Object.entries({
      name: input.name, slug: input.slug, description: input.description, icon: input.icon,
      parent_id: parentId, status: input.status, display_order: input.displayOrder,
    }).filter(([, v]) => v !== undefined);
    if (!id) {
      const made = await client.query(
        `INSERT INTO product_categories (${entries.map(([c]) => c).join(', ')})
         VALUES (${entries.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, entries.map(([, v]) => v));
      return made.rows[0].id as string;
    }
    if (entries.length) {
      const done = await client.query(
        `UPDATE product_categories SET ${entries.map(([c], i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`,
        [id, ...entries.map(([, v]) => v)]);
      if (!done.rows.length) throw notFound('Category not found.');
    }
    return id;
  });
}

export function adminCategoryRouter(): Router {
  const router = Router();
  const read = adminGuard('products:read', 'marketplace:manage');
  const write = adminGuard('products:write', 'marketplace:manage');

  router.get('/', ...read, asyncHandler(async (_req, res) => {
    const rows = await db.many<any>(`${CATEGORY} ORDER BY c.display_order, c.name`);
    sendRaw(res, rows.map((r) => ({ ...r, parentCategory: r.parentCategory ?? undefined })));
  }));
  router.post('/', ...write, asyncHandler(async (req, res) => {
    const input = parseInput(categorySchema, req.body);
    if (!input.name) throw badRequest('name is required.');
    input.slug ??= input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    sendRaw(res, await category(await saveCategory(input)), 201);
  }));
  router.put('/:id', ...write, asyncHandler(async (req, res) => {
    const id = await saveCategory(parseInput(categorySchema, req.body), uuidParam(req.params.id));
    sendRaw(res, await category(id));
  }));
  router.patch('/:id/status', ...write, asyncHandler(async (req, res) => {
    const { status } = parseInput(z.object({ status: z.enum(['ACTIVE', 'HIDDEN']) }), req.body);
    sendRaw(res, await category(await saveCategory({ status }, uuidParam(req.params.id))));
  }));
  router.delete('/:id', ...write, asyncHandler(async (req, res) => {
    const id = uuidParam(req.params.id);
    const used = await db.one(`SELECT 1 FROM products WHERE category_id = $1
      UNION ALL SELECT 1 FROM product_categories WHERE parent_id = $1 LIMIT 1`, [id]);
    if (used) throw conflict('Move its products and subcategories first, or hide the category.');
    if (!(await db.one(`DELETE FROM product_categories WHERE id = $1 RETURNING id`, [id]))) throw notFound('Category not found.');
    sendNoContent(res);
  }));
  return router;
}
