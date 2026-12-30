// Deletion requests and status history, shared by the user (U7) and admin (U11, U12) routes.
import { DbClient } from '@nutrivedha/shared';

export async function addStatusHistory(
  client: DbClient, userId: string, from: string, to: string, by: string, reason: string | null,
): Promise<void> {
  await client.query(
    `INSERT INTO user_status_history (user_id, old_status, new_status, changed_by, reason) VALUES ($1, $2, $3, $4, $5)`,
    [userId, from, to, by, reason]);
}

/** Marks the account pending and ends its sessions. Returns false if it was already pending. */
export async function openDeletionRequest(
  client: DbClient, userId: string, by: string, reason: string | null,
): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT deletion_requested_at, is_active, deactivated FROM users WHERE id = $1 FOR UPDATE`, [userId]);
  const user = rows[0];
  if (!user || user.deletion_requested_at) return false;
  await client.query(
    `UPDATE users SET deletion_requested_at = NOW(), deletion_reason = $2, updated_at = NOW() WHERE id = $1`,
    [userId, reason]);
  await client.query(`INSERT INTO user_deletion_requests (user_id, reason) VALUES ($1, $2)`, [userId, reason]);
  await client.query(`UPDATE refresh_tokens SET is_revoked = TRUE WHERE user_id = $1`, [userId]);
  const from = user.is_active ? 'ACTIVE' : user.deactivated ? 'INACTIVE' : 'SUSPENDED';
  await addStatusHistory(client, userId, from, 'PENDING_DELETION', by, reason);
  return true;
}
