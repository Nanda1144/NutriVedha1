// AA1-AA6: admin login, sessions, administrators and roles.
import { randomBytes, randomUUID } from 'node:crypto';
import { Request, Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import {
  asyncHandler, audit, badRequest, conflict, db, forbidden, getAuth, notFound, requireActiveSession,
  requireAuth, requireRole, sendRaw, sha256, unauthorized,
} from '@nutrivedha/shared';
import { startAdminRefresh } from './adminRefresh.js';

const SYSTEM_ROLES = ['USER', 'DOCTOR', 'NUTRITIONIST', 'TRAINER', 'FARMER', 'DELIVERYPARTNER', 'ADMIN'];
const ADMIN_ROLES = ['SUPER_ADMIN', 'SYSTEM_OPERATOR', 'CONTENT_MANAGER', 'SUPPORT_AGENT', 'SUPPORT_SPECIALIST', 'COMPLIANCE_OFFICER', 'ADMIN'];
const isSuper = (role: string) => role.replace(/_/g, '').toUpperCase() === 'SUPERADMIN';
const SUPER_SQL = `UPPER(REPLACE(role, '_', '')) = 'SUPERADMIN'`;
const uuid = z.guid();

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest('Invalid request.', result.error.flatten());
  return result.data;
}

async function policy(): Promise<any> {
  return db.one(`SELECT * FROM security_policies WHERE id = 1`);
}

async function assertStrong(password: string): Promise<void> {
  const rules = await policy();
  const complex = /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password);
  if (password.length < rules.min_password_length || password.length > 72 || (rules.require_complexity && !complex)) {
    throw badRequest(`Use ${rules.min_password_length} to 72 characters${rules.require_complexity ? ' with upper case, lower case and a number' : ''}.`);
  }
}

async function record(req: Request, action: string, targetType: string, targetId: string, description: string) {
  const auth = getAuth(req);
  await audit({ actorId: auth.userId, actorRole: auth.role, action, targetType, targetId, description, ip: req.ip });
}

async function profile(id: string) {
  const row: any = await db.one(
    `SELECT a.*, ARRAY(SELECT p.code FROM roles r JOIN role_permissions rp ON rp.role_id = r.id
        JOIN permissions p ON p.id = rp.permission_id WHERE UPPER(r.name) = UPPER(a.role)) AS permissions
     FROM admin_accounts a WHERE a.id = $1`,
    [id],
  );
  if (!row) throw notFound('Administrator not found.');
  return {
    id: row.id,
    name: row.display_name,
    email: row.email,
    role: isSuper(row.role) ? 'SUPER_ADMIN' : row.role,
    permissions: isSuper(row.role) ? ['*'] : row.permissions,
    lastLogin: row.last_login_at ? new Date(row.last_login_at).toISOString() : 'Never',
    status: row.invite_token_hash ? 'INVITED' : row.is_active ? 'ACTIVE' : 'SUSPENDED',
    createdAt: new Date(row.created_at).toISOString(),
  };
}

const revokeSessions = (adminId: string, exceptHash = '') =>
  db.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE admin_id = $1 AND token_hash <> $2`, [adminId, exceptHash]);

const currentHash = (req: Request): string => {
  const claims = jwt.decode(req.header('authorization')?.slice(7) ?? '') as { jti?: string } | null;
  return claims?.jti ? sha256(claims.jti) : '';
};

export function createAdminRouter(): Router {
  const router = Router();

  router.post('/auth/login', asyncHandler(async (req, res) => {
    const { email, password } = parse(z.object({ email: z.email(), password: z.string().min(1).max(200) }), req.body);
    const rules = await policy();
    const account: any = await db.one(
      `SELECT id, role, is_active, locked_until > NOW() AS locked,
              password_hash = crypt($2, password_hash) AS valid
       FROM admin_accounts WHERE LOWER(email) = LOWER($1)`,
      [email, password],
    );
    if (!account || !account.valid || !account.is_active || account.locked) {
      if (account && !account.locked) {
        await db.query(
          `UPDATE admin_accounts SET
             locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN NOW() + $3::int * INTERVAL '1 minute' END,
             failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END
           WHERE id = $1`,
          [account.id, rules.max_login_attempts, rules.lockout_minutes],
        );
      }
      await audit({ actorId: account?.id ?? 'unknown', actorRole: 'ADMIN', action: 'ADMIN_LOGIN_FAILED',
        targetType: 'admin_account', targetId: account?.id ?? 'unknown', description: 'Failed admin sign-in.', ip: req.ip });
      if (account?.locked) throw forbidden('Account is temporarily locked. Try again later.');
      throw unauthorized('Invalid email or password.');
    }
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is not set.');
    const jti = randomUUID();
    const role = isSuper(account.role) ? 'SUPER_ADMIN' : 'ADMIN';
    const session: any = await db.one(
      `INSERT INTO refresh_tokens (admin_id, token_hash, expires_at, ip_address, user_agent)
       VALUES ($1, $2, NOW() + $3::int * INTERVAL '1 minute', $4, $5) RETURNING id`,
      [account.id, sha256(jti), rules.session_timeout_minutes, req.ip ?? null, req.header('user-agent') ?? ''],
    );
    await db.query(
      `UPDATE admin_accounts SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`,
      [account.id],
    );
    const admin = await profile(account.id);
    const token = jwt.sign({ sub: account.id, role, adminRole: admin.role, typ: 'admin_session', jti }, secret,
      { expiresIn: rules.session_timeout_minutes * 60 });
    await audit({ actorId: account.id, actorRole: role, action: 'ADMIN_LOGIN', targetType: 'admin_account',
      targetId: account.id, description: 'Admin signed in.', ip: req.ip });
    sendRaw(res, { token, refreshToken: await startAdminRefresh(session.id), admin });
  }));

  router.post('/auth/accept-invite', asyncHandler(async (req, res) => {
    const body = parse(z.object({ token: z.string().length(64), password: z.string().max(200) }), req.body);
    await assertStrong(body.password);
    const row = await db.one(
      `UPDATE admin_accounts SET password_hash = crypt($2, gen_salt('bf', 12)), is_active = TRUE,
         invite_token_hash = NULL, invite_expires_at = NULL, updated_at = NOW()
       WHERE invite_token_hash = $1 AND invite_expires_at > NOW() RETURNING id`,
      [sha256(body.token), body.password],
    );
    if (!row) throw badRequest('Invitation is invalid or has expired.');
    sendRaw(res, { success: true });
  }));

  router.use(requireAuth, requireRole('ADMIN', 'SUPER_ADMIN'), requireActiveSession);

  router.get('/auth/me', asyncHandler(async (req, res) => sendRaw(res, await profile(getAuth(req).userId))));

  router.post('/auth/logout', asyncHandler(async (req, res) => {
    await db.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE token_hash = $1 AND admin_id = $2`,
      [currentHash(req), getAuth(req).userId]);
    await record(req, 'ADMIN_LOGOUT', 'admin_account', getAuth(req).userId, 'Admin signed out.');
    sendRaw(res, { success: true });
  }));

  router.get('/auth/sessions', asyncHandler(async (req, res) => {
    const current = currentHash(req);
    const rows = await db.many(
      `SELECT * FROM refresh_tokens WHERE admin_id = $1 AND NOT is_revoked AND expires_at > NOW()
       ORDER BY last_active_at DESC`,
      [getAuth(req).userId],
    );
    sendRaw(res, rows.map((row: any) => ({
      id: row.id,
      ipAddress: row.ip_address ?? '',
      userAgent: row.user_agent ?? '',
      location: 'Unknown',
      createdAt: new Date(row.created_at).toISOString(),
      lastActive: new Date(row.last_active_at).toISOString(),
      isCurrent: row.token_hash === current,
    })));
  }));

  router.delete('/auth/sessions/:id', asyncHandler(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) throw badRequest('Invalid session id.');
    const row = await db.one(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE id = $1 AND admin_id = $2 RETURNING id`,
      [req.params.id, getAuth(req).userId]);
    if (!row) throw notFound('Session not found.');
    await record(req, 'ADMIN_SESSION_REVOKE', 'admin_session', String(req.params.id), 'Admin session revoked.');
    sendRaw(res, { success: true });
  }));

  router.post('/auth/change-password', asyncHandler(async (req, res) => {
    const body = parse(z.object({
      currentPassword: z.string().max(200), newPassword: z.string().max(200), confirmPassword: z.string().max(200).optional(),
    }), req.body);
    if (body.confirmPassword !== undefined && body.confirmPassword !== body.newPassword) throw badRequest('Passwords do not match.');
    if (body.newPassword === body.currentPassword) throw badRequest('Choose a password different from the current one.');
    await assertStrong(body.newPassword);
    const row = await db.one(
      `UPDATE admin_accounts SET password_hash = crypt($3, gen_salt('bf', 12)), updated_at = NOW()
       WHERE id = $1 AND password_hash = crypt($2, password_hash) RETURNING id`,
      [getAuth(req).userId, body.currentPassword, body.newPassword],
    );
    if (!row) throw badRequest('Current password is incorrect.');
    await revokeSessions(getAuth(req).userId, currentHash(req));
    await record(req, 'ADMIN_PASSWORD_CHANGE', 'admin_account', getAuth(req).userId, 'Password changed.');
    sendRaw(res, { success: true });
  }));

  // ---- Administrators and roles: super administrators only ----
  const superOnly = requireRole('SUPER_ADMIN');

  router.get('/administrators', superOnly, asyncHandler(async (req, res) => {
    const search = String(req.query.search ?? '');
    const rows = await db.many(
      `SELECT id FROM admin_accounts WHERE display_name ILIKE $1 OR email ILIKE $1 ORDER BY created_at LIMIT 200`,
      [`%${search}%`],
    );
    const all = await Promise.all(rows.map((row: any) => profile(row.id)));
    sendRaw(res, all.filter((a) => (!req.query.status || a.status === req.query.status)
      && (!req.query.role || a.role === req.query.role)));
  }));

  router.post('/administrators/invite', superOnly, asyncHandler(async (req, res) => {
    const body = parse(z.object({ name: z.string().trim().min(2).max(150), email: z.email(), role: z.enum(ADMIN_ROLES as [string, ...string[]]) }), req.body);
    if (await db.one(`SELECT 1 FROM admin_accounts WHERE LOWER(email) = LOWER($1)`, [body.email])) {
      throw conflict('An administrator with this email already exists.');
    }
    const token = randomBytes(32).toString('hex');
    // The account cannot sign in until the invitation sets a password.
    const row: any = await db.one(
      `INSERT INTO admin_accounts (username, email, password_hash, display_name, role, is_active, invite_token_hash, invite_expires_at)
       VALUES (LOWER($1), LOWER($1), crypt($2, gen_salt('bf', 12)), $3, $4, FALSE, $5, NOW() + INTERVAL '48 hours')
       RETURNING id`,
      [body.email, randomBytes(32).toString('hex'), body.name, body.role, sha256(token)],
    );
    await record(req, 'ADMIN_INVITE', 'admin_account', row.id, 'Administrator invited.');
    const admin = await profile(row.id);
    // No email adapter exists yet, so the token is shown to the inviter outside production.
    sendRaw(res, process.env.NODE_ENV === 'production' ? admin : { ...admin, inviteToken: token }, 201);
  }));

  async function assertCanRemove(req: Request, id: string): Promise<void> {
    if (!uuid.safeParse(id).success) throw badRequest('Invalid administrator id.');
    if (id === getAuth(req).userId) throw forbidden('You cannot suspend or delete your own account.');
    const target: any = await db.one(`SELECT role, is_active FROM admin_accounts WHERE id = $1`, [id]);
    if (!target) throw notFound('Administrator not found.');
    if (isSuper(target.role) && target.is_active) {
      const others: any = await db.one(
        `SELECT COUNT(*)::int AS count FROM admin_accounts WHERE is_active AND ${SUPER_SQL} AND id <> $1`, [id]);
      if (!others.count) throw conflict('The last active super administrator cannot be removed.');
    }
  }

  router.patch('/administrators/:id/status', superOnly, asyncHandler(async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }), req.body);
    const id = String(req.params.id);
    if (status === 'SUSPENDED') await assertCanRemove(req, id);
    else if (!uuid.safeParse(id).success) throw badRequest('Invalid administrator id.');
    const row = await db.one(
      `UPDATE admin_accounts SET is_active = $2, updated_at = NOW() WHERE id = $1 AND invite_token_hash IS NULL RETURNING id`,
      [id, status === 'ACTIVE']);
    if (!row) throw notFound('Active or suspended administrator not found.');
    if (status === 'SUSPENDED') await revokeSessions(id);
    await record(req, 'ADMIN_STATUS_CHANGE', 'admin_account', id, `Status set to ${status}.`);
    sendRaw(res, await profile(id));
  }));

  router.delete('/administrators/:id', superOnly, asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    await assertCanRemove(req, id);
    await db.query(`DELETE FROM admin_accounts WHERE id = $1`, [id]);
    await record(req, 'ADMIN_DELETE', 'admin_account', id, 'Administrator removed.');
    sendRaw(res, { success: true });
  }));

  async function roles(id?: string) {
    const rows = await db.many(
      `SELECT r.id, r.name, r.description,
         ARRAY(SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                WHERE rp.role_id = r.id ORDER BY p.code) AS permissions,
         ((SELECT COUNT(*) FROM users u WHERE u.role_id = r.id)
          + (SELECT COUNT(*) FROM admin_accounts a WHERE UPPER(a.role) = UPPER(r.name)))::int AS "userCount"
       FROM roles r WHERE $1::uuid IS NULL OR r.id = $1 ORDER BY r.name`,
      [id ?? null],
    );
    return rows.map((r: any) => ({
      ...r,
      displayName: r.name,
      label: r.name,
      description: r.description ?? '',
      isSystemRole: SYSTEM_ROLES.includes(r.name.toUpperCase()),
      isSystem: SYSTEM_ROLES.includes(r.name.toUpperCase()),
      isFutureRole: false,
    }));
  }

  async function oneRole(id: string) {
    if (!uuid.safeParse(id).success) throw badRequest('Invalid role id.');
    const [role] = await roles(id);
    if (!role) throw notFound('Role not found.');
    return role;
  }

  async function setPermissions(id: string, codes: string[]) {
    const unique = [...new Set(codes)];
    const known = await db.many(`SELECT id FROM permissions WHERE code = ANY($1::text[])`, [unique]);
    if (known.length !== unique.length) throw badRequest('Unknown permission name.');
    await db.transaction(async (client) => {
      await client.query(`DELETE FROM role_permissions WHERE role_id = $1`, [id]);
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code = ANY($2::text[])`,
        [id, unique]);
    });
  }

  router.get('/roles', superOnly, asyncHandler(async (_req, res) => sendRaw(res, await roles())));

  router.post('/roles', superOnly, asyncHandler(async (req, res) => {
    const body = parse(z.object({ name: z.string().trim().regex(/^[A-Za-z][A-Za-z_ ]{2,49}$/), description: z.string().max(300).default('') }), req.body);
    const row: any = await db.one(
      `INSERT INTO roles (name, description) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING RETURNING id`,
      [body.name, body.description]);
    if (!row) throw conflict('A role with this name already exists.');
    await record(req, 'ROLE_CREATE', 'role', row.id, 'Custom role created.');
    sendRaw(res, await oneRole(row.id), 201);
  }));

  router.put('/roles/:id', superOnly, asyncHandler(async (req, res) => {
    const role = await oneRole(String(req.params.id));
    const body = parse(z.object({ name: z.string().trim().min(3).max(50).optional(), description: z.string().max(300).optional() }), req.body);
    if (role.isSystem && body.name && body.name !== role.name) throw forbidden('System role names cannot change.');
    await db.query(`UPDATE roles SET name = COALESCE($2, name), description = COALESCE($3, description) WHERE id = $1`,
      [role.id, body.name ?? null, body.description ?? null]);
    sendRaw(res, await oneRole(role.id));
  }));

  const updatePermissions = asyncHandler(async (req, res) => {
    const role = await oneRole(String(req.params.id));
    const { permissions } = parse(z.object({ permissions: z.array(z.string()).max(200) }), req.body);
    await setPermissions(role.id, permissions);
    await record(req, 'ROLE_PERMISSIONS_UPDATE', 'role', role.id, 'Role permissions updated.');
    sendRaw(res, await oneRole(role.id));
  });
  router.put('/roles/:id/permissions', superOnly, updatePermissions);
  router.patch('/roles/:id/permissions', superOnly, updatePermissions);

  return router;
}
