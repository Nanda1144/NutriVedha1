// A7 for administrators. A session stays one row, so logout, revoke and suspension apply unchanged.
import { randomBytes, randomUUID } from 'node:crypto';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { asyncHandler, badRequest, db, logger, sendRaw, sha256, unauthorized } from '@nutrivedha/shared';

/** A session can never be extended beyond this, however active it is. */
const MAX_SESSION_HOURS = 12;

export async function startAdminRefresh(sessionId: string): Promise<string> {
  const refreshToken = randomBytes(48).toString('base64url');
  await db.query(`UPDATE refresh_tokens SET admin_refresh_hash = $2 WHERE id = $1`, [sessionId, sha256(refreshToken)]);
  return refreshToken;
}

export function createAdminRefreshRouter(): Router {
  const router = Router();

  router.post('/auth/refresh', asyncHandler(async (req, res) => {
    const body = z.object({ refreshToken: z.string().min(20).max(200) }).safeParse(req.body);
    if (!body.success) throw badRequest('refreshToken is required.');
    const hash = sha256(body.data.refreshToken);
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is not set.');

    const result = await db.transaction(async (client) => {
      // Idle limit and absolute limit both come from the database clock.
      const { rows } = await client.query(
        `SELECT t.id, a.id AS admin_id, a.role, p.session_timeout_minutes AS minutes,
                NOT t.is_revoked AND a.is_active
                  AND t.last_active_at > NOW() - p.session_timeout_minutes * INTERVAL '1 minute'
                  AND t.created_at > NOW() - $2::int * INTERVAL '1 hour' AS usable,
                FLOOR(EXTRACT(EPOCH FROM t.created_at + $2::int * INTERVAL '1 hour' - NOW()))::int AS remaining
           FROM refresh_tokens t JOIN admin_accounts a ON a.id = t.admin_id
           CROSS JOIN security_policies p
          WHERE p.id = 1 AND t.admin_refresh_hash = $1
          FOR UPDATE OF t`,
        [hash, MAX_SESSION_HOURS]);
      const session = rows[0];
      if (!session) {
        // An already exchanged token is being replayed: end that session.
        const replay = await client.query(
          `UPDATE refresh_tokens SET is_revoked = TRUE WHERE previous_refresh_hash = $1 RETURNING admin_id`, [hash]);
        if (replay.rows.length) logger.warn('admin refresh token reuse detected', { adminId: replay.rows[0].admin_id });
        return null;
      }
      if (!session.usable) return null;

      const jti = randomUUID();
      const refreshToken = randomBytes(48).toString('base64url');
      const seconds = Math.max(1, Math.min(session.minutes * 60, session.remaining));
      await client.query(
        `UPDATE refresh_tokens SET token_hash = $2, admin_refresh_hash = $3, previous_refresh_hash = $4,
                expires_at = NOW() + $5::int * INTERVAL '1 second', last_active_at = NOW()
          WHERE id = $1`,
        [session.id, sha256(jti), sha256(refreshToken), hash, seconds]);
      const isSuper = String(session.role).replace(/_/g, '').toUpperCase() === 'SUPERADMIN';
      const role = isSuper ? 'SUPER_ADMIN' : 'ADMIN';
      const token = jwt.sign(
        { sub: session.admin_id, role, adminRole: isSuper ? role : session.role, typ: 'admin_session', jti },
        secret, { expiresIn: seconds });
      return { token, refreshToken };
    });
    // Thrown outside the transaction, so a revocation is kept.
    if (!result) throw unauthorized('Session has ended. Please sign in again.');
    sendRaw(res, result);
  }));

  return router;
}
