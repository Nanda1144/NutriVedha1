import { createHash } from 'node:crypto';
import { NextFunction, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AuthedRequest } from './auth.js';
import { db } from './db.js';
import { unauthorized } from './errors.js';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/**
 * Use after requireAuth on admin routes. Rejects logged-out or suspended admin sessions and
 * reloads the role and permissions, so changes apply at once. Other tokens pass unchanged.
 */
export function requireActiveSession(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = req.header('authorization')?.slice(7).trim();
  const claims = token ? (jwt.decode(token) as Record<string, unknown> | null) : null;
  if (claims?.typ !== 'admin_session' || typeof claims.jti !== 'string') {
    next();
    return;
  }
  db.one<any>(
    `UPDATE refresh_tokens t SET last_active_at = NOW()
       FROM admin_accounts a
      WHERE a.id = t.admin_id AND t.token_hash = $1 AND NOT t.is_revoked AND t.expires_at > NOW() AND a.is_active
      RETURNING a.role,
        ARRAY(SELECT p.code FROM roles r JOIN role_permissions rp ON rp.role_id = r.id
               JOIN permissions p ON p.id = rp.permission_id WHERE UPPER(r.name) = UPPER(a.role)) AS permissions`,
    [sha256(claims.jti)],
  )
    .then((row) => {
      if (!row || !req.auth) {
        next(unauthorized('Session has ended. Please sign in again.'));
        return;
      }
      const isSuper = row.role.replace(/_/g, '').toUpperCase() === 'SUPERADMIN';
      req.auth.role = isSuper ? 'SUPER_ADMIN' : 'ADMIN';
      // An empty list means "full access" to requirePermission, so a role without permissions gets a placeholder.
      req.auth.permissions = isSuper ? ['*'] : row.permissions.length ? row.permissions : ['none'];
      next();
    })
    .catch(next);
}
