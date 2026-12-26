import './env.js';
import { Pool, PoolClient, QueryResult, QueryResultRow, types } from 'pg';

// Return DATE values as plain strings to keep frontend contracts stable.
types.setTypeParser(1082, (value: string) => value);
// Return BIGINT as number where safe.
types.setTypeParser(20, (value: string) => Number(value));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  host: process.env.PGHOST || undefined,
  port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
  database: process.env.PGDATABASE || undefined,
  user: process.env.PGUSER || undefined,
  password: process.env.PGPASSWORD || undefined,
  max: Number(process.env.PG_POOL_SIZE ?? 20),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (error) => {
  // eslint-disable-next-line no-console
  console.error(JSON.stringify({ level: 'error', msg: 'postgres pool error', error: error.message }));
});

export const db = {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    return pool.query<T>(text, params as never[]);
  },
  async one<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<T | null> {
    const result = await pool.query<T>(text, params as never[]);
    return result.rows[0] ?? null;
  },
  async many<T extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<T[]> {
    const result = await pool.query<T>(text, params as never[]);
    return result.rows;
  },
  async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
  async healthCheck(): Promise<boolean> {
    try {
      await pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  },
  pool,
};

export type DbClient = PoolClient;
export async function closeDb(): Promise<void> {
  await pool.end();
}
