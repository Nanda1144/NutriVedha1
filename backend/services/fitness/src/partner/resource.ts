// One gym-scoped CRUD engine, so tenant and trainer checks live in a single place.
// Table and column names come only from the definitions in this service.
import { Router } from 'express';
import { z } from 'zod';
import {
  asyncHandler, badRequest, db, DbClient, forbidden, notFound, parseInput, sendCreated, sendNoContent, sendOk, uuidParam,
} from '@nutrivedha/shared';
import { operational, Partner, partnerOf } from './context.js';

export type Data = Record<string, any>;
export const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camel = (key: string) => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export interface Resource {
  table: string;
  fields: Record<string, z.ZodType>;
  required: string[];
  numbers?: string[];
  dates?: string[];
  /** Extra selected expressions (row alias is x). */
  select?: string;
  where?: string;
  order: string;
  /** SQL limiting rows to a trainer; `$t` is replaced by the trainer id parameter. */
  trainerRead?: string;
  /** Who may write. 'owner' excludes trainers. */
  write: 'owner' | 'both';
  trainerWrite?: string;
  trainerFields?: string[];
  trainerCreate?: boolean;
  filters?: Record<string, (p: string) => string>;
  remove?: 'delete' | 'soft';
  present?: (row: Data) => Data;
  /** Columns derived on the server, checks and side effects, inside the transaction. */
  before?: (tx: DbClient, data: Data, p: Partner, existing?: Data) => Promise<void>;
  after?: (tx: DbClient, id: string, data: Data, p: Partner, existing?: Data) => Promise<void>;
  notify?: (row: Data, created: boolean, p: Partner) => Promise<unknown>;
}

/** Any reference to another record must belong to the caller's gym (and trainer, for members). */
export async function checkRefs(tx: DbClient, data: Data, p: Partner) {
  const refs: [string, string, string][] = [
    ['memberId', `SELECT 1 FROM fitness_members WHERE id = $1 AND gym_id = $2 AND ($3::uuid IS NULL OR assigned_trainer_id = $3)`, 'Member'],
    ['trainerId', `SELECT 1 FROM fitness_trainers WHERE id = $1 AND gym_id = $2 AND ($3::uuid IS NULL OR id = $3)`, 'Trainer'],
    ['assignedTrainerId', `SELECT 1 FROM fitness_trainers WHERE id = $1 AND gym_id = $2 AND ($3::uuid IS NULL OR id = $3)`, 'Trainer'],
    ['membershipPlanId', `SELECT 1 FROM membership_plans WHERE id = $1 AND gym_id = $2 AND $3::uuid IS NULL`, 'Plan'],
    ['planId', `SELECT 1 FROM membership_plans WHERE id = $1 AND gym_id = $2 AND $3::uuid IS NULL`, 'Plan'],
  ];
  for (const [key, sql, label] of refs) {
    if (!data[key]) continue;
    const found = await tx.query(sql, [data[key], p.gymId, p.trainerId]);
    if (!found.rows.length) throw notFound(`${label} not found.`);
  }
}

export function reader(def: Resource) {
  const dates = (def.dates ?? []).map((d) => `to_char(x.${snake(d)}, 'YYYY-MM-DD') AS ${snake(d)}`);
  const columns = ['x.*', ...dates, def.select].filter(Boolean).join(', ');

  return async function read(p: Partner, extra: { id?: string; query?: Data; client?: DbClient } = {}): Promise<Data[]> {
    const params: unknown[] = [p.gymId];
    const where = [def.where ?? 'x.gym_id = $1'];
    const add = (sql: (n: string) => string, value: unknown) => where.push(sql(`$${params.push(value)}`));
    if (p.trainerId && def.trainerRead) add((n) => def.trainerRead!.replaceAll('$t', n), p.trainerId);
    if (extra.id) add((n) => `x.id = ${n}`, extra.id);
    for (const [key, sql] of Object.entries(def.filters ?? {})) {
      if (typeof extra.query?.[key] === 'string' && extra.query[key]) add(sql, extra.query[key]);
    }
    const sql = `SELECT ${columns} FROM ${def.table} x WHERE ${where.join(' AND ')} ORDER BY ${def.order} LIMIT 500`;
    const rows: Data[] = extra.client ? (await extra.client.query(sql, params)).rows : await db.many<Data>(sql, params);
    return rows.map((row) => {
      const out: Data = {};
      for (const [key, value] of Object.entries(row)) {
        if (['gym_id', 'deleted_at', 'created_by', 'user_id', 'position'].includes(key) || value === null) continue;
        out[camel(key)] = def.numbers?.includes(camel(key)) ? Number(value) : value;
      }
      return def.present ? def.present(out) : out;
    });
  };
}

export function resourceRouter(def: Resource): Router {
  const router = Router();
  const read = reader(def);
  const shape = z.object(def.fields).partial();

  const one = async (p: Partner, id: string) => {
    const [row] = await read(p, { id });
    if (!row) throw notFound('Record not found.');
    return row;
  };

  async function save(p: Partner, body: unknown, id?: string): Promise<Data> {
    const data: Data = parseInput(shape, body);
    if (p.trainerId) {
      if (def.write === 'owner') throw forbidden('Only the gym owner can do this.');
      if (!id && def.trainerCreate === false) throw forbidden('Only the gym owner can add these.');
      if (id && def.trainerFields && Object.keys(data).some((k) => !def.trainerFields!.includes(k))) {
        throw forbidden(`Trainers may only change: ${def.trainerFields.join(', ')}.`);
      }
      if (!id && 'trainerId' in def.fields) data.trainerId = p.trainerId;
    }
    if (!id) {
      const missing = def.required.filter((k) => data[k] === undefined);
      if (missing.length) throw badRequest(`Missing: ${missing.join(', ')}.`);
    }
    const saved = await db.transaction(async (client) => {
      let existing: Data | undefined;
      if (id) {
        // Lock the row, then apply the same visibility rules used for reading.
        await client.query(`SELECT 1 FROM ${def.table} WHERE id = $1 FOR UPDATE`, [id]);
        [existing] = await read(p, { id, client });
        if (!existing) throw notFound('Record not found.');
        if (p.trainerId && def.trainerWrite) {
          const own = await client.query(`SELECT 1 FROM ${def.table} x WHERE x.id = $1 AND ${def.trainerWrite.replaceAll('$t', '$2')}`,
            [id, p.trainerId]);
          if (!own.rows.length) throw forbidden('You can only change your own records.');
        }
      }
      await checkRefs(client, data, p);
      await def.before?.(client, data, p, existing);
      // Keys without a column (such as plan days) are saved by `after`.
      const entries = Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'days');
      let rowId = id;
      if (rowId) {
        if (entries.length) {
          await client.query(`UPDATE ${def.table} SET ${entries.map(([k], i) => `${snake(k)} = $${i + 2}`).join(', ')} WHERE id = $1`,
            [rowId, ...entries.map(([, v]) => v)]);
        }
      } else {
        const all: [string, unknown][] = [['gymId', p.gymId], ...entries];
        const made = await client.query(
          `INSERT INTO ${def.table} (${all.map(([k]) => snake(k)).join(', ')})
           VALUES (${all.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, all.map(([, v]) => v));
        rowId = made.rows[0].id as string;
      }
      await def.after?.(client, rowId!, data, p, existing);
      return rowId!;
    });
    const row = await one(p, saved);
    await def.notify?.(row, !id, p);
    return row;
  }

  router.get('/', ...operational, asyncHandler(async (req, res) => {
    sendOk(res, await read(partnerOf(req), { query: req.query as Data }));
  }));
  router.get('/:id', ...operational, asyncHandler(async (req, res) => sendOk(res, await one(partnerOf(req), uuidParam(req.params.id)))));
  router.post('/', ...operational, asyncHandler(async (req, res) => sendCreated(res, await save(partnerOf(req), req.body))));
  router.put('/:id', ...operational, asyncHandler(async (req, res) =>
    sendOk(res, await save(partnerOf(req), req.body, uuidParam(req.params.id)))));
  router.patch('/:id/status', ...operational, asyncHandler(async (req, res) => {
    const { status } = parseInput(z.object({ status: def.fields.status ?? z.never() }), req.body);
    sendOk(res, await save(partnerOf(req), { status }, uuidParam(req.params.id)));
  }));
  if (def.remove) {
    router.delete('/:id', ...operational, asyncHandler(async (req, res) => {
      const p = partnerOf(req);
      const id = uuidParam(req.params.id);
      await one(p, id);
      if (p.trainerId && def.write === 'owner') throw forbidden('Only the gym owner can do this.');
      const owns = p.trainerId && def.trainerWrite ? def.trainerWrite.replaceAll('$t', '$3') : '$3::uuid IS NULL';
      const sql = def.remove === 'soft' ? `UPDATE ${def.table} x SET deleted_at = NOW()` : `DELETE FROM ${def.table} x`;
      const gone = await db.one(`${sql} WHERE x.id = $1 AND x.gym_id = $2 AND ${owns} RETURNING x.id`, [id, p.gymId, p.trainerId]);
      if (!gone) throw forbidden('This record cannot be removed by you.');
      sendNoContent(res);
    }));
  }
  return router;
}
