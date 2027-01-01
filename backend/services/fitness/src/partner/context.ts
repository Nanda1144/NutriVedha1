// Who is calling: resolved from the token on every request, never from the request body.
import { NextFunction, Request, Response } from 'express';
import { db, forbidden, getAuth, requireAuth, requireRole } from '@nutrivedha/shared';

export interface Partner {
  userId: string;
  profileId: string;
  role: 'GYM_OWNER' | 'FITNESS_TRAINER';
  gymId: string | null;
  trainerId: string | null;
  status: string;
}

export const partnerOf = (req: Request) => (req as Request & { partner: Partner }).partner;

async function load(req: Request, _res: Response, next: NextFunction) {
  try {
    const userId = getAuth(req).userId;
    const row = await db.one<any>(
      `SELECT p.id, p.role, p.status, g.id AS owned, t.id AS trainer_id, t.gym_id, t.status AS trainer_status
         FROM fitness_partner_profiles p
         LEFT JOIN gyms g ON g.owner_user_id = p.user_id
         LEFT JOIN fitness_trainers t ON t.user_id = p.user_id
        WHERE p.user_id = $1`, [userId]);
    if (!row) throw forbidden('No fitness partner profile exists for this account.');
    const owner = row.role === 'GYM_OWNER';
    (req as Request & { partner: Partner }).partner = {
      userId, profileId: row.id, role: row.role, status: row.status,
      gymId: owner ? row.owned : row.trainer_status === 'Inactive' ? null : row.gym_id,
      trainerId: owner ? null : row.trainer_id,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export const partner = [requireAuth, requireRole('TRAINER', 'FITNESS_PARTNER'), load] as const;

/** For gym operations: a gym is needed and the account must not be rejected or suspended. */
export const operational = [...partner, (req: Request, _res: Response, next: NextFunction) => {
  const p = partnerOf(req);
  if (['REJECTED', 'SUSPENDED', 'INACTIVE'].includes(p.status)) return next(forbidden(`Account is ${p.status.toLowerCase()}.`));
  if (!p.gymId) return next(forbidden('This account is not linked to a gym yet.'));
  next();
}] as const;
