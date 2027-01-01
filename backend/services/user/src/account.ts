// U1-U9: a signed-in person's own account. Every query is scoped to the token's user id.
// Admin user management (U10-U12) lives in admin.ts.
import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  activity, asyncHandler, audit, badRequest, conflict, db, forbidden, getAuth, notFound, requireAuth, sendCreated, sendNoContent,
  sendOk, unauthorized,
} from '@nutrivedha/shared';
import { openDeletionRequest } from './lifecycle.js';

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid request.', result.error.flatten());
  return result.data;
}

const me = (req: Request) => getAuth(req).userId;
const text = (max: number) => z.string().trim().min(1).max(max);
// Trimmed, with repeats removed regardless of case.
const list = z.array(text(100)).max(50)
  .transform((items) => [...new Map(items.map((item) => [item.toLowerCase(), item])).values()]);
const DOSHAS = ['Vata', 'Pitta', 'Kapha', 'Vata-Pitta', 'Pitta-Kapha', 'Vata-Kapha', 'Tridoshic'] as const;

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const;

const profileSchema = z.object({
  fullName: text(150),
  // Same normalisation as registration, so login still matches.
  email: z.string().trim().toLowerCase().pipe(z.email().max(255)),
  phone: z.string().transform((v) => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+?\d{10,15}$/, 'Invalid phone number')),
  gender: z.enum(['male', 'female', 'other', 'prefer-not-to-say']),
  dateOfBirth: z.iso.date(),
  heightCm: z.number().min(50).max(250),
  weightKg: z.number().min(20).max(400),
  primaryDosha: z.enum(DOSHAS),
  secondaryDosha: z.enum(DOSHAS),
  bloodGroup: z.enum(BLOOD_GROUPS),
  avatarUrl: z.url({ protocol: /^https?$/ }).max(2000),
  emergencyContact: z.object({ name: text(150), relationship: text(60), phone: text(20) }),
}).partial();

const addressSchema = z.object({
  addressLine1: text(255),
  addressLine2: z.string().trim().max(255).optional(),
  city: text(100), state: text(100), postalCode: text(20),
  country: text(100).optional(),
  isDefault: z.boolean().optional(),
});

const preferencesSchema = z.object({
  emailNotifications: z.boolean(),
  smsNotifications: z.boolean(),
  pushNotifications: z.boolean(),
  dietaryPreference: z.enum(['Vegetarian', 'Vegan', 'Sattvic', 'Ayurvedic-Balanced', 'Non-Vegetarian']),
  allergies: list, chronicConditions: list, healthGoals: list,
}).partial();

const settingsSchema = z.object({
  emailAlerts: z.boolean(),
  pushAlerts: z.boolean(),
  twoFactor: z.boolean(), // a preference only, not MFA enrolment
  shareWithDoctors: z.boolean(),
  researchConsent: z.boolean(),
  allowAnalytics: z.boolean(),
}).partial().strict();

/** Sharing and consent stay off until the person turns them on. */
const SETTING_DEFAULTS = {
  emailAlerts: true, pushAlerts: true, twoFactor: false,
  shareWithDoctors: false, researchConsent: false, allowAnalytics: false,
};
const RECORDED_SETTINGS = ['twoFactor', 'shareWithDoctors', 'researchConsent', 'allowAnalytics'] as const;

const itemType = z.enum(['RECIPE', 'DIET_PLAN', 'REPORT', 'PRODUCT']);
const savedSchema = z.object({ itemType, itemId: z.guid(), title: z.string().trim().max(255).default('') });

// Read-only existence checks. Diet plans and reports must belong to the person saving them.
const ITEM_EXISTS: Record<z.infer<typeof itemType>, string> = {
  RECIPE: `SELECT 1 FROM recipes WHERE id = $1 AND $2::uuid IS NOT NULL`,
  PRODUCT: `SELECT 1 FROM products WHERE id = $1 AND is_active AND $2::uuid IS NOT NULL`,
  REPORT: `SELECT 1 FROM medical_reports WHERE id = $1 AND user_id = $2`,
  DIET_PLAN: `SELECT 1 FROM diet_plans WHERE id = $1 AND user_id = $2
              UNION ALL SELECT 1 FROM nutritionist_diet_plans WHERE id = $1 AND patient_id = $2`,
};

/** Updates only the columns that were sent. Column names come from this file, never from the client. */
/** Email and phone can reset a password, so changing either needs the current one. */
async function confirmContactChange(userId: string, email?: string, phone?: string, password?: string) {
  if (!email && !phone) return;
  const user: any = await db.one(
    `SELECT LOWER(email) AS email, regexp_replace(COALESCE(phone, ''), '[\\s()-]', '', 'g') AS phone,
            password_hash, locked_until > NOW() AS locked FROM users WHERE id = $1`, [userId]);
  if ((!email || email === user.email) && (!phone || phone === user.phone)) return;
  if (!password) throw badRequest('Enter your current password to change your email or phone.');
  const check: any = user.locked ? null
    : await db.one(`SELECT $1::text = crypt($2, $1) AS ok`, [user.password_hash, password]).catch(() => null);
  if (check?.ok) return;
  await db.query(
    `UPDATE users SET
       locked_until = CASE WHEN failed_login_attempts >= 4 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END,
       failed_login_attempts = CASE WHEN failed_login_attempts >= 4 THEN 0 ELSE failed_login_attempts + 1 END
     WHERE id = $1`, [userId]);
  // Not 401, which would sign the person out.
  throw forbidden('Current password is incorrect.');
}

function assignments(input: Record<string, unknown>, columns: Record<string, string>) {
  const keys = Object.keys(columns).filter((key) => input[key] !== undefined);
  return { names: keys.map((key) => columns[key]), values: keys.map((key) => input[key]) };
}

async function upsert(
  table: 'user_profiles' | 'user_preferences', userId: string, names: string[], values: unknown[],
  client: { query(sql: string, params?: unknown[]): Promise<unknown> } = db,
) {
  const sets = [...names.map((n) => `${n} = EXCLUDED.${n}`), 'updated_at = NOW()'];
  await client.query(
    `INSERT INTO ${table} (user_id${names.map((n) => `, ${n}`).join('')})
     VALUES ($1${names.map((_, i) => `, $${i + 2}`).join('')})
     ON CONFLICT (user_id) DO UPDATE SET ${sets.join(', ')}`,
    [userId, ...values],
  );
}

const optional = <T>(value: T | null) => value ?? undefined;

async function profile(userId: string) {
  const r: any = await db.one(
    `SELECT u.id AS user_id, u.full_name, u.email, u.phone, u.updated_at AS user_updated, p.*,
            to_char(p.date_of_birth, 'YYYY-MM-DD') AS dob
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  return {
    id: r.id ?? r.user_id, userId: r.user_id, fullName: r.full_name, email: r.email, phone: optional(r.phone),
    gender: optional(r.gender), dateOfBirth: optional(r.dob),
    heightCm: r.height_cm == null ? undefined : Number(r.height_cm),
    weightKg: r.weight_kg == null ? undefined : Number(r.weight_kg),
    primaryDosha: optional(r.primary_dosha), secondaryDosha: optional(r.secondary_dosha),
    bloodGroup: optional(r.blood_group), avatarUrl: optional(r.avatar_url),
    emergencyContact: optional(r.emergency_contact),
    updatedAt: new Date(r.updated_at ?? r.user_updated).toISOString(),
  };
}

const ADDRESS = `id, user_id AS "userId", address_line1 AS "addressLine1", address_line2 AS "addressLine2",
  city, state, postal_code AS "postalCode", country, is_default AS "isDefault", created_at AS "createdAt"`;

const addresses = (userId: string) =>
  db.many(`SELECT ${ADDRESS} FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at`, [userId]);

function addressId(req: Request): string {
  const id = z.guid().safeParse(req.params.id);
  if (!id.success) throw badRequest('Invalid address id.');
  return id.data;
}

/** Creates or updates an address. The user row lock keeps "one default" true under concurrency. */
async function saveAddress(userId: string, input: Record<string, unknown>, id?: string) {
  return db.transaction(async (client) => {
    await client.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    const current = await client.query(`SELECT id FROM user_addresses WHERE user_id = $1`, [userId]);
    if (id && !current.rows.some((r) => r.id === id)) throw notFound('Address not found.');
    const makeDefault = input.isDefault === true || (!id && current.rows.length === 0);
    if (makeDefault) await client.query(`UPDATE user_addresses SET is_default = FALSE WHERE user_id = $1`, [userId]);
    const { names, values } = assignments({ ...input, isDefault: makeDefault || undefined }, {
      addressLine1: 'address_line1', addressLine2: 'address_line2', city: 'city', state: 'state',
      postalCode: 'postal_code', country: 'country', isDefault: 'is_default',
    });
    if (id && !names.length) {
      return (await client.query(`SELECT ${ADDRESS} FROM user_addresses WHERE id = $1`, [id])).rows[0];
    }
    const sql = id
      ? `UPDATE user_addresses SET ${names.map((n, i) => `${n} = $${i + 3}`).join(', ')}
          WHERE user_id = $1 AND id = $2 RETURNING ${ADDRESS}`
      : `INSERT INTO user_addresses (user_id, ${names.join(', ')})
         VALUES ($1, ${names.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING ${ADDRESS}`;
    return (await client.query(sql, id ? [userId, id, ...values] : [userId, ...values])).rows[0];
  });
}

async function preferences(userId: string) {
  await db.query(`INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
  return db.one(
    `SELECT id, user_id AS "userId", email_notifications AS "emailNotifications",
       sms_notifications AS "smsNotifications", push_notifications AS "pushNotifications",
       dietary_preference AS "dietaryPreference", allergies, chronic_conditions AS "chronicConditions",
       health_goals AS "healthGoals", updated_at AS "updatedAt"
     FROM user_preferences WHERE user_id = $1`, [userId]);
}

async function settings(userId: string): Promise<typeof SETTING_DEFAULTS> {
  const row: any = await db.one(`SELECT settings FROM user_settings WHERE user_id = $1`, [userId]);
  const keys = Object.keys(SETTING_DEFAULTS) as (keyof typeof SETTING_DEFAULTS)[];
  return Object.fromEntries(keys.map((k) => [k, row?.settings?.[k] ?? SETTING_DEFAULTS[k]])) as typeof SETTING_DEFAULTS;
}

const saved = (userId: string) => db.many(
  `SELECT item_type AS "itemType", item_id AS "itemId", title, created_at AS "createdAt"
     FROM user_saved_items WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [userId]);

const orders = (userId: string, limit: number) => db.many(
  `SELECT id, order_number AS "orderNumber", status, final_amount::float AS "finalAmount", created_at AS "createdAt"
     FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, [userId, limit]);

const appointments = (userId: string, upcomingOnly: boolean, limit: number) => db.many(
  `SELECT id, doctor_id AS "doctorId", status, appointment_time AS "appointmentTime",
          consultation_type AS "consultationType"
     FROM appointments WHERE user_id = $1 AND (NOT $2 OR (appointment_time > NOW()
       AND status NOT IN ('CANCELLED','REJECTED','COMPLETED','NO_SHOW')))
    ORDER BY appointment_time ${upcomingOnly ? 'ASC' : 'DESC'} LIMIT $3`, [userId, upcomingOnly, limit]);

/** Rejects admin tokens and accounts that were suspended or deleted after the token was issued. */
async function activeAccount(req: Request, _res: Response, next: NextFunction) {
  try {
    const id = z.guid().safeParse(me(req));
    const row: any = id.success ? await db.one(
      `SELECT is_active AND deleted_at IS NULL AND deletion_requested_at IS NULL AS ok FROM users WHERE id = $1`,
      [id.data]) : null;
    if (getAuth(req).role.includes('ADMIN')) throw forbidden('Use the admin endpoints.');
    if (!row?.ok) throw unauthorized('Account is not available.');
    next();
  } catch (error) {
    next(error);
  }
}

export function createAccountRouter(): Router {
  const router = Router();
  const guard = [requireAuth, activeAccount];

  router.get('/dashboard', guard, asyncHandler(async (req, res) => {
    const id = me(req);
    const [person, upcoming, recentOrders, counts] = await Promise.all([
      profile(id),
      appointments(id, true, 5),
      orders(id, 5),
      db.one(
        `SELECT
          (SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND NOT is_read AND deleted_at IS NULL)::int AS "unreadNotifications",
          (SELECT COUNT(*) FROM medical_reports WHERE user_id = $1)::int AS "medicalReports",
          (SELECT COUNT(*) FROM ai_requests WHERE user_id = $1)::int AS "healthScans",
          (SELECT COUNT(*) FROM user_saved_items WHERE user_id = $1)::int AS "savedItems"`, [id]),
    ]);
    sendOk(res, { profile: person, upcomingAppointments: upcoming, recentOrders, counts });
  }));

  router.get('/profile', guard, asyncHandler(async (req, res) => sendOk(res, await profile(me(req)))));

  router.put('/profile', guard, asyncHandler(async (req, res) => {
    const body = parse(profileSchema, req.body);
    if (body.dateOfBirth && new Date(body.dateOfBirth) > new Date()) throw badRequest('Date of birth is in the future.');
    const { names, values } = assignments(body, {
      gender: 'gender', dateOfBirth: 'date_of_birth', heightCm: 'height_cm', weightKg: 'weight_kg',
      primaryDosha: 'primary_dosha', secondaryDosha: 'secondary_dosha', bloodGroup: 'blood_group',
      avatarUrl: 'avatar_url', emergencyContact: 'emergency_contact',
    });
    const userId = me(req);
    const { currentPassword } = parse(z.object({ currentPassword: z.string().max(200).optional() }), req.body);
    await confirmContactChange(userId, body.email, body.phone, currentPassword);
    await db.transaction(async (client) => {
      const current = (await client.query(`SELECT email, phone FROM users WHERE id = $1 FOR UPDATE`, [userId])).rows[0];
      const newEmail = body.email && body.email !== current.email.toLowerCase() ? body.email : null;
      const newPhone = body.phone && body.phone !== current.phone ? body.phone : null;
      if (newEmail || newPhone) {
        const taken = await client.query(
          `SELECT 1 FROM users WHERE id <> $1 AND (LOWER(email) = $2 OR phone = $3)`, [userId, newEmail, newPhone]);
        if (taken.rows.length) throw conflict('That email or phone is already in use.');
        // Codes and reset links sent to the old contact must stop working.
        await client.query(`UPDATE otp_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [userId]);
        await client.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [userId]);
      }
      await client.query(
        `UPDATE users SET full_name = COALESCE($2, full_name), email = COALESCE($3, email), phone = COALESCE($4, phone),
           is_verified = is_verified AND NOT $5, updated_at = NOW() WHERE id = $1`,
        [userId, body.fullName ?? null, newEmail, newPhone, Boolean(newEmail || newPhone)]);
      await upsert('user_profiles', userId, names, values, client);
    });
    sendOk(res, await profile(me(req)));
  }));

  router.get('/addresses', guard, asyncHandler(async (req, res) => sendOk(res, await addresses(me(req)))));
  router.post('/addresses', guard, asyncHandler(async (req, res) =>
    sendCreated(res, await saveAddress(me(req), parse(addressSchema, req.body)))));
  router.put('/addresses/:id', guard, asyncHandler(async (req, res) =>
    sendOk(res, await saveAddress(me(req), parse(addressSchema.partial(), req.body), addressId(req)))));
  router.patch('/addresses/:id/default', guard, asyncHandler(async (req, res) =>
    sendOk(res, await saveAddress(me(req), { isDefault: true }, addressId(req)))));

  router.delete('/addresses/:id', guard, asyncHandler(async (req, res) => {
    const userId = me(req);
    const id = addressId(req);
    await db.transaction(async (client) => {
      await client.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      // Orders keep a reference to their delivery address, so those cannot be removed.
      const used = await client.query(`SELECT 1 FROM orders WHERE delivery_address_id = $1 AND user_id = $2 LIMIT 1`, [id, userId]);
      if (used.rows.length) throw badRequest('This address is used by an order and cannot be deleted.');
      const gone = await client.query(`DELETE FROM user_addresses WHERE id = $1 AND user_id = $2 RETURNING is_default`, [id, userId]);
      if (!gone.rows.length) throw notFound('Address not found.');
      if (gone.rows[0].is_default) {
        await client.query(
          `UPDATE user_addresses SET is_default = TRUE
            WHERE id = (SELECT id FROM user_addresses WHERE user_id = $1 ORDER BY created_at LIMIT 1)`, [userId]);
      }
    });
    sendNoContent(res);
  }));

  router.get('/preferences', guard, asyncHandler(async (req, res) => sendOk(res, await preferences(me(req)))));
  router.put('/preferences', guard, asyncHandler(async (req, res) => {
    const changes = parse(preferencesSchema, req.body);
    const before: any = await preferences(me(req));
    const { names, values } = assignments(changes, {
      emailNotifications: 'email_notifications', smsNotifications: 'sms_notifications',
      pushNotifications: 'push_notifications', dietaryPreference: 'dietary_preference', allergies: 'allergies',
      chronicConditions: 'chronic_conditions', healthGoals: 'health_goals',
    });
    await upsert('user_preferences', me(req), names, values);
    // Only the field names are sent, never the health details themselves.
    const changed = (['dietaryPreference', 'allergies', 'chronicConditions', 'healthGoals'] as const)
      .filter((key) => changes[key] !== undefined && JSON.stringify(changes[key]) !== JSON.stringify(before[key]));
    if (changed.length) await activity(me(req), 'PREFERENCES_UPDATED', { fields: changed });
    sendOk(res, await preferences(me(req)));
  }));

  router.get('/settings', guard, asyncHandler(async (req, res) => sendOk(res, await settings(me(req)))));
  router.put('/settings', guard, asyncHandler(async (req, res) => {
    const changes = parse(settingsSchema, req.body);
    await db.query(
      `INSERT INTO user_settings (user_id, settings) VALUES ($1, $2::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET settings = user_settings.settings || EXCLUDED.settings, updated_at = NOW()`,
      [me(req), JSON.stringify(changes)]);
    const changed = RECORDED_SETTINGS.filter((key) => changes[key] !== undefined);
    if (changed.length) {
      await audit({ actorId: me(req), actorRole: getAuth(req).role, action: 'USER_CONSENT_SETTINGS_CHANGE',
        targetType: 'user', targetId: me(req), ip: req.ip,
        description: changed.map((key) => `${key}=${changes[key]}`).join(', ') });
    }
    sendOk(res, await settings(me(req)));
  }));

  router.get('/saved', guard, asyncHandler(async (req, res) => sendOk(res, await saved(me(req)))));
  router.post('/saved', guard, asyncHandler(async (req, res) => {
    const item = parse(savedSchema, req.body);
    if (!(await db.one(ITEM_EXISTS[item.itemType], [item.itemId, me(req)]))) throw notFound('Item not found.');
    await db.query(
      `INSERT INTO user_saved_items (user_id, item_type, item_id, title) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`, [me(req), item.itemType, item.itemId, item.title]);
    sendCreated(res, item);
  }));
  router.delete('/saved/:itemType/:itemId', guard, asyncHandler(async (req, res) => {
    const key = parse(z.object({ itemType, itemId: z.guid() }),
      { itemType: String(req.params.itemType).toUpperCase(), itemId: req.params.itemId });
    const gone = await db.one(
      `DELETE FROM user_saved_items WHERE user_id = $1 AND item_type = $2 AND item_id = $3 RETURNING item_id`,
      [me(req), key.itemType, key.itemId]);
    if (!gone) throw notFound('Saved item not found.');
    sendNoContent(res);
  }));

  // Returned directly to the signed-in owner, so no file or download link is left behind.
  // Medical report contents are encrypted and owned by the medical service.
  router.post('/export-data', guard, asyncHandler(async (req, res) => {
    const id = me(req);
    const account = await db.one(
      `SELECT id, email, phone, full_name AS "fullName", created_at AS "createdAt" FROM users WHERE id = $1`, [id]);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="nutrivedha-data.json"');
    sendOk(res, {
      account, profile: await profile(id), addresses: await addresses(id), preferences: await preferences(id),
      settings: await settings(id), savedItems: await saved(id), orders: await orders(id, 1000),
      appointments: await appointments(id, false, 1000),
    });
  }));

  // Opens a review that an administrator approves or rejects (U12). Repeating it is harmless,
  // so this route also accepts an account that is already pending.
  router.delete('/account', requireAuth, asyncHandler(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.body ?? {});
    const id = parse(z.guid(), me(req));
    if (getAuth(req).role.includes('ADMIN')) throw forbidden('Use the admin endpoints.');
    const opened = await db.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL AND (is_active OR deletion_requested_at IS NOT NULL)`, [id]);
      if (!rows.length) throw unauthorized('Account is not available.');
      return openDeletionRequest(client, id, id, reason ?? null);
    });
    if (opened) {
      await audit({ actorId: id, actorRole: getAuth(req).role, action: 'ACCOUNT_DELETION_REQUEST', targetType: 'user',
        targetId: id, description: 'User requested account deletion.', ip: req.ip });
    }
    sendOk(res, { status: 'PENDING_DELETION', message: 'Your request is waiting for review.' });
  }));

  router.get('/search', guard, asyncHandler(async (req, res) => {
    const { q, filterType } = parse(z.object({
      q: z.string().trim().min(2).max(100),
      filterType: z.enum(['all', 'products', 'doctors', 'recipes']).default('all'),
    }), req.query);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const run = (kind: string, sql: string) =>
      filterType === 'all' || filterType === kind ? db.many(sql, [like]) : Promise.resolve([]);
    const [products, doctors, recipes] = await Promise.all([
      run('products', `SELECT id, title, price::float AS price, image_url AS "imageUrl" FROM products
        WHERE is_active AND (title ILIKE $1 OR description ILIKE $1) ORDER BY title LIMIT 10`),
      run('doctors', `SELECT id, COALESCE(NULLIF(full_name, ''), name) AS name, specialization FROM doctor_profiles
        WHERE verification_status = 'APPROVED' AND (full_name ILIKE $1 OR name ILIKE $1 OR specialization ILIKE $1)
        ORDER BY 2 LIMIT 10`),
      run('recipes', `SELECT id, name, category FROM recipes WHERE name ILIKE $1 OR description ILIKE $1 ORDER BY name LIMIT 10`),
    ]);
    sendOk(res, { products, doctors, recipes });
  }));

  return router;
}
