// A1-A4, A6-A9 and A14: user and provider identity. Admin identity lives in admin.ts.
import { randomBytes, randomInt } from 'node:crypto';
import { Request, Response, Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import {
  asyncHandler, audit, badRequest, conflict, db, forbidden, getAuth, logger, notFound,
  requireAuth, requireInternal, sendCreated, sendOk, sha256, unauthorized,
} from '@nutrivedha/shared';
import { send } from './delivery.js';

const ACCESS_SECONDS = 15 * 60;
const BLOCKED_PROVIDER = ['SUSPENDED', 'INACTIVE', 'REJECTED'];
const PROVIDERS = {
  doctor: { role: 'Doctor', table: 'doctor_profiles' },
  nutritionist: { role: 'Nutritionist', table: 'nutritionist_profiles' },
  'fitness-partner': { role: 'Trainer', table: 'fitness_partner_profiles' },
} as const;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid request.', result.error.flatten());
  return result.data;
}

const email = z.string().trim().toLowerCase().pipe(z.email().max(255));
const phone = z.string().transform((v) => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+?\d{10,15}$/, 'Invalid phone number'));
const password = z.string().min(8).max(72)
  .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'Use upper case, lower case and a number');
const identifier = z.string().trim().min(3).max(255);

/** Email is matched case-insensitively; phones ignore spaces and punctuation. */
const BY_IDENTIFIER = `(LOWER(u.email) = LOWER($1) OR u.phone = regexp_replace($1, '[\\s()-]', '', 'g'))`;
const SELECT_USER = `SELECT u.*, r.name AS role_name, p.avatar_url,
    u.locked_until > NOW() AS locked
  FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN user_profiles p ON p.user_id = u.id`;

const usable = (u: any) => u && u.is_active && !u.deletion_requested_at && !u.deleted_at && u.role_name !== 'Admin';

const present = (u: any) => ({
  id: u.id,
  email: u.email,
  fullName: u.full_name,
  phone: u.phone ?? undefined,
  role: u.role_name === 'DeliveryPartner' ? 'Delivery' : u.role_name,
  isActive: u.is_active,
  isVerified: u.is_verified,
  avatarUrl: u.avatar_url ?? undefined,
  createdAt: new Date(u.created_at).toISOString(),
});

function secret(): string {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error('JWT_SECRET is not set.');
  return value;
}

type Queryable = { query(text: string, params?: unknown[]): Promise<{ rows: any[] }> };

async function issue(client: Queryable, user: any, remember: boolean, extra: Record<string, unknown> = {}) {
  const refreshToken = randomBytes(48).toString('base64url');
  const { rows } = await client.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, remember_me)
     VALUES ($1, $2, NOW() + $3::int * INTERVAL '1 day', $4) RETURNING id`,
    [user.id, sha256(refreshToken), remember ? 30 : 7, remember],
  );
  const role = String(user.role_name).toUpperCase();
  const token = jwt.sign(
    { sub: user.id, role, email: user.email, sid: rows[0].id, ...extra },
    secret(), { expiresIn: ACCESS_SECONDS },
  );
  return { user: present(user), token, refreshToken };
}

/** Checks the password, applying the 5 attempts / 15 minutes lockout. Errors stay generic. */
async function authenticate(who: string, pass: string): Promise<any> {
  const user: any = await db.one(`${SELECT_USER} WHERE ${BY_IDENTIFIER}`, [who]);
  if (!user || user.locked) {
    // Spend the same hashing time, so response speed does not reveal which accounts exist.
    await db.query(`SELECT crypt($1, gen_salt('bf', 12))`, [pass]);
    throw unauthorized('Invalid credentials.');
  }
  const check: any = await db.one(`SELECT $1::text = crypt($2, $1) AS ok`, [user.password_hash, pass]).catch(() => null);
  if (!check?.ok) {
    await db.query(
      `UPDATE users SET
         locked_until = CASE WHEN failed_login_attempts >= 4 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END,
         failed_login_attempts = CASE WHEN failed_login_attempts >= 4 THEN 0 ELSE failed_login_attempts + 1 END
       WHERE id = $1`,
      [user.id],
    );
    throw unauthorized('Invalid credentials.');
  }
  if (!usable(user)) throw unauthorized('Invalid credentials.');
  await db.query(`UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`, [user.id]);
  return user;
}

const record = (req: Request, userId: string, role: string, action: string) =>
  audit({ actorId: userId, actorRole: role, action, targetType: 'user', targetId: userId, description: action, ip: req.ip });

/** Not awaited, so the response time does not reveal whether the account exists. */
function deliver(kind: 'otp' | 'reset', user: any, code: string, channel: 'email' | 'sms'): Record<string, string> {
  const resetPage = process.env.PASSWORD_RESET_URL;
  void send({
    channel,
    to: channel === 'sms' ? user.phone : user.email,
    template: kind === 'otp' ? 'otp' : 'password_reset',
    code,
    link: kind === 'reset' && resetPage ? `${resetPage}?token=${code}` : undefined,
    expiresInMinutes: kind === 'otp' ? 10 : 30,
  }, user.id);
  const expose = process.env.NODE_ENV !== 'production' && process.env.AUTH_EXPOSE_DEV_CODES === 'true';
  return expose ? { [kind === 'otp' ? 'devOtp' : 'devResetToken']: code } : {};
}

const generic = (res: Response, extra: object = {}) =>
  sendOk(res, { message: 'If the account exists, instructions have been sent.', ...extra });

export function createIdentityRouter(): Router {
  const router = Router();

  router.post('/register', asyncHandler(async (req, res) => {
    const body = parse(z.object({
      fullName: z.string().trim().min(2).max(150),
      email, phone, password,
      confirmPassword: z.string(),
      agreeToTerms: z.literal(true),
    }).refine((b) => b.password === b.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] }), req.body);

    const result = await db.transaction(async (client) => {
      if ((await client.query(`SELECT 1 FROM users WHERE LOWER(email) = $1 OR phone = $2`, [body.email, body.phone])).rows.length) {
        throw conflict('An account with this email or phone already exists.');
      }
      // The role is fixed here; anything sent by the client is ignored.
      const { rows } = await client.query(
        `INSERT INTO users (email, phone, password_hash, full_name, role_id)
         SELECT $1, $2, crypt($3, gen_salt('bf', 12)), $4, id FROM roles WHERE name = 'User' RETURNING *`,
        [body.email, body.phone, body.password, body.fullName],
      );
      const user = { ...rows[0], role_name: 'User' };
      for (const table of ['user_profiles', 'user_preferences', 'user_settings']) {
        await client.query(`INSERT INTO ${table} (user_id) VALUES ($1)`, [user.id]);
      }
      return issue(client, user, false);
    });
    await record(req, result.user.id, 'USER', 'USER_REGISTER');
    sendCreated(res, result);
  }));

  const credentials = z.object({
    identifier: identifier.optional(), email: identifier.optional(),
    password: z.string().min(1).max(200), rememberMe: z.boolean().default(false),
  }).refine((b) => b.identifier || b.email, { message: 'identifier is required' });

  router.post('/login', asyncHandler(async (req, res) => {
    const body = parse(credentials, req.body);
    const user = await authenticate((body.identifier ?? body.email)!, body.password);
    // Providers must use their portal login, which checks their approval status.
    if (['Doctor', 'Nutritionist', 'Trainer'].includes(user.role_name)) throw forbidden('Use your provider portal to sign in.');
    const result = await issue(db, user, body.rememberMe);
    await record(req, user.id, user.role_name.toUpperCase(), 'USER_LOGIN');
    sendOk(res, result);
  }));

  async function providerStatus(table: string, userId: string): Promise<string> {
    const column = table === 'fitness_partner_profiles' ? 'status' : 'verification_status';
    const row: any = await db.one(`SELECT ${column} AS status FROM ${table} WHERE user_id = $1`, [userId]);
    return row?.status ?? 'NOT_SUBMITTED';
  }

  for (const [portal, { role, table }] of Object.entries(PROVIDERS)) {
    router.post(`/${portal}/login`, asyncHandler(async (req, res) => {
      const body = parse(credentials, req.body);
      const user = await authenticate((body.identifier ?? body.email)!, body.password);
      if (user.role_name !== role) throw forbidden('This account cannot use this portal.');
      const status = table ? await providerStatus(table, user.id) : undefined;
      if (status && BLOCKED_PROVIDER.includes(status)) throw forbidden(`Account is ${status.toLowerCase()}.`);
      // Pending providers may sign in to finish verification; services still check the status.
      const result = await issue(db, user, body.rememberMe, { portal });
      await record(req, user.id, role.toUpperCase(), 'PROVIDER_LOGIN');
      sendOk(res, { ...result, verificationStatus: status });
    }));
  }

  router.post('/otp/request', asyncHandler(async (req, res) => {
    const body = parse(z.object({ identifier }), req.body);
    const user: any = await db.one(`${SELECT_USER} WHERE ${BY_IDENTIFIER}`, [body.identifier]);
    if (!usable(user) || !['User', 'Farmer', 'DeliveryPartner'].includes(user.role_name)) return generic(res);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const made = await db.transaction(async (client) => {
      await client.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [user.id]);
      const recent = await client.query(
        `SELECT COUNT(*)::int AS n FROM otp_codes WHERE user_id = $1 AND created_at > NOW() - INTERVAL '10 minutes'`, [user.id]);
      if (recent.rows[0].n >= 3) return false;
      await client.query(`UPDATE otp_codes SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
      await client.query(`INSERT INTO otp_codes (user_id, code_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '10 minutes')`,
        [user.id, sha256(`${user.id}:${code}`)]);
      return true;
    });
    generic(res, made ? deliver('otp', user, code, body.identifier.includes('@') ? 'email' : 'sms') : {});
  }));

  router.post('/otp/verify', asyncHandler(async (req, res) => {
    const body = parse(z.object({ identifier, otp: z.string().regex(/^\d{6}$/), rememberMe: z.boolean().default(false) }), req.body);
    const user: any = await db.one(`${SELECT_USER} WHERE ${BY_IDENTIFIER}`, [body.identifier]);
    if (!usable(user) || user.locked) throw unauthorized('Invalid or expired code.');
    // Count the attempt first, so parallel guesses cannot exceed the limit.
    const otp: any = await db.one(
      `UPDATE otp_codes SET attempts = attempts + 1
        WHERE id = (SELECT id FROM otp_codes WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
                     ORDER BY created_at DESC LIMIT 1) AND attempts < 5
        RETURNING id, code_hash`,
      [user.id],
    );
    if (!otp || otp.code_hash !== sha256(`${user.id}:${body.otp}`)) throw unauthorized('Invalid or expired code.');
    const used = await db.one(`UPDATE otp_codes SET used_at = NOW() WHERE id = $1 AND used_at IS NULL RETURNING id`, [otp.id]);
    if (!used) throw unauthorized('Invalid or expired code.');
    const result = await issue(db, user, body.rememberMe);
    await record(req, user.id, user.role_name.toUpperCase(), 'USER_LOGIN_OTP');
    sendOk(res, result);
  }));

  router.get('/me', requireAuth, asyncHandler(async (req, res) => {
    const id = z.guid().safeParse(getAuth(req).userId);
    const user: any = id.success ? await db.one(`${SELECT_USER} WHERE u.id = $1`, [id.data]) : null;
    if (!usable(user)) throw unauthorized('Account is not available.');
    const sid = z.guid().safeParse((jwt.decode(req.header('authorization')?.slice(7) ?? '') as { sid?: string } | null)?.sid);
    // A session ended by logout stops here. A merely rotated one stays valid until its access token expires.
    if (sid.success && !(await db.one(
      `SELECT 1 FROM refresh_tokens WHERE id = $1 AND user_id = $2 AND (NOT is_revoked OR rotated_at IS NOT NULL)`,
      [sid.data, user.id]))) {
      throw unauthorized('Session has ended. Please sign in again.');
    }
    sendOk(res, present(user));
  }));

  router.post('/refresh', asyncHandler(async (req, res) => {
    const { refreshToken } = parse(z.object({ refreshToken: z.string().min(20).max(200) }), req.body);
    const result = await db.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT *, expires_at > NOW() AS live FROM refresh_tokens WHERE token_hash = $1 AND user_id IS NOT NULL FOR UPDATE`,
        [sha256(refreshToken)]);
      const session = rows[0];
      if (!session) return null;
      if (session.rotated_at) {
        // A token that was already exchanged is being replayed: end every session.
        await client.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1`, [session.user_id]);
        logger.warn('refresh token reuse detected', { userId: session.user_id });
        return null;
      }
      if (session.is_revoked || !session.live) return null;
      const user = (await client.query(`${SELECT_USER} WHERE u.id = $1`, [session.user_id])).rows[0];
      if (!usable(user)) return null;
      await client.query(`UPDATE refresh_tokens SET is_revoked = TRUE, rotated_at = NOW() WHERE id = $1`, [session.id]);
      const portal = Object.entries(PROVIDERS).find(([, p]) => p.role === user.role_name);
      if (portal?.[1].table) {
        const status = await providerStatus(portal[1].table, user.id);
        if (BLOCKED_PROVIDER.includes(status)) return null;
      }
      return issue(client, user, session.remember_me, portal ? { portal: portal[0] } : {});
    });
    // Thrown outside the transaction so that revocation is committed, not rolled back.
    if (!result) throw unauthorized('Session has ended. Please sign in again.');
    sendOk(res, result);
  }));

  // Idempotent. The finalized frontend sends only the access token, so its session id is used.
  router.post('/logout', asyncHandler(async (req, res) => {
    const body = parse(z.object({ refreshToken: z.string().max(200).optional(), allDevices: z.boolean().optional() }), req.body ?? {});
    let claims: { sub?: string; sid?: string } = {};
    try {
      claims = jwt.verify(req.header('authorization')?.slice(7) ?? '', secret()) as typeof claims;
    } catch { /* an expired access token can still log out with its refresh token */ }
    if (body.refreshToken) {
      await db.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE token_hash = $1`, [sha256(body.refreshToken)]);
    }
    if (claims.sub && claims.sid) {
      await db.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1 AND ($2::boolean OR id = $3)`,
        [claims.sub, body.allDevices ?? false, claims.sid]);
    }
    sendOk(res, { success: true });
  }));

  router.post('/forgot-password', asyncHandler(async (req, res) => {
    const body = parse(z.object({ identifier: identifier.optional(), email: identifier.optional() }), req.body);
    const user: any = await db.one(`${SELECT_USER} WHERE ${BY_IDENTIFIER}`, [body.identifier ?? body.email ?? '']);
    if (!usable(user)) return generic(res);
    const token = randomBytes(32).toString('hex');
    await db.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
    await db.query(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
      [user.id, sha256(token)]);
    generic(res, deliver('reset', user, token, 'email'));
  }));

  router.post('/reset-password', asyncHandler(async (req, res) => {
    const body = parse(z.object({ token: z.string().length(64), password, confirmPassword: z.string().optional() })
      .refine((b) => b.confirmPassword === undefined || b.confirmPassword === b.password, { message: 'Passwords do not match' }), req.body);
    const userId = await db.transaction(async (client) => {
      const used = await client.query(
        `UPDATE password_reset_tokens SET used_at = NOW()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id`, [sha256(body.token)]);
      const id = used.rows[0]?.user_id;
      if (!id) throw badRequest('Reset link is invalid or has expired.');
      await client.query(
        `UPDATE users SET password_hash = crypt($2, gen_salt('bf', 12)), failed_login_attempts = 0,
           locked_until = NULL, updated_at = NOW() WHERE id = $1`, [id, body.password]);
      await client.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1`, [id]);
      return id as string;
    });
    await record(req, userId, 'USER', 'PASSWORD_RESET');
    sendOk(res, { success: true });
  }));

  return router;
}

/** A14: trusted services create provider logins. Blocked at the gateway, needs the service token. */
export function createInternalRouter(): Router {
  const router = Router();
  // Lets the gateway reject logged-out sessions and suspended accounts before the access token expires.
  router.get('/sessions/:sid', requireInternal, asyncHandler(async (req, res) => {
    const sid = z.guid().safeParse(req.params.sid);
    const row: any = sid.success ? await db.one(
      `SELECT u.is_active AND u.deleted_at IS NULL AND u.deletion_requested_at IS NULL
              AND (NOT t.is_revoked OR t.rotated_at IS NOT NULL)
              AND COALESCE(d.verification_status, n.verification_status, f.status, '') <> ALL($2::text[]) AS active
         FROM refresh_tokens t JOIN users u ON u.id = t.user_id
         LEFT JOIN doctor_profiles d ON d.user_id = u.id
         LEFT JOIN nutritionist_profiles n ON n.user_id = u.id
         LEFT JOIN fitness_partner_profiles f ON f.user_id = u.id
        WHERE t.id = $1`, [sid.data, BLOCKED_PROVIDER]) : null;
    sendOk(res, { active: Boolean(row?.active) });
  }));

  router.post('/accounts', requireInternal, asyncHandler(async (req, res) => {
    const body = parse(z.object({
      fullName: z.string().trim().min(2).max(150), email, phone: phone.optional(), password,
      role: z.string().transform((v) => v.toUpperCase()).pipe(z.enum(['DOCTOR', 'NUTRITIONIST', 'FITNESS_PARTNER', 'TRAINER'])),
    }), req.body);
    // Fitness partners are stored under the existing 'Trainer' role.
    const role = { DOCTOR: 'Doctor', NUTRITIONIST: 'Nutritionist', FITNESS_PARTNER: 'Trainer', TRAINER: 'Trainer' }[body.role];
    const id = await db.transaction(async (client) => {
      const taken = await client.query(`SELECT 1 FROM users WHERE LOWER(email) = $1 OR phone = $2`, [body.email, body.phone ?? null]);
      if (taken.rows.length) throw conflict('An account with this email or phone already exists.');
      const { rows } = await client.query(
        `INSERT INTO users (email, phone, password_hash, full_name, role_id)
         SELECT $1, $2, crypt($3, gen_salt('bf', 12)), $4, id FROM roles WHERE name = $5
         RETURNING id`,
        [body.email, body.phone ?? null, body.password, body.fullName, role]);
      if (!rows.length) throw notFound('Role not found. Run the seed first.');
      await client.query(`INSERT INTO user_profiles (user_id) VALUES ($1)`, [rows[0].id]);
      return rows[0].id as string;
    });
    await audit({ actorId: 'internal', actorRole: 'SERVICE', action: 'PROVIDER_ACCOUNT_CREATE',
      targetType: 'user', targetId: id, description: `${role} account created.`, ip: req.ip });
    sendCreated(res, { id, email: body.email, role });
  }));
  return router;
}
