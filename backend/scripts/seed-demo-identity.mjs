// Demo accounts for local development. Never stores a password in the repository:
//   DATABASE_URL=... DEMO_PASSWORD='...' npm run db:seed:demo --prefix backend
import pg from 'pg';

const { DATABASE_URL, DEMO_PASSWORD = '', NODE_ENV } = process.env;
if (NODE_ENV === 'production') throw new Error('Demo accounts must not be created in production.');
if (!DATABASE_URL) throw new Error('DATABASE_URL is required.');
if (DEMO_PASSWORD.length < 8 || DEMO_PASSWORD.length > 72 || !/[a-z]/.test(DEMO_PASSWORD)
  || !/[A-Z]/.test(DEMO_PASSWORD) || !/\d/.test(DEMO_PASSWORD)) {
  throw new Error('DEMO_PASSWORD needs 8 to 72 characters with upper case, lower case and a number.');
}

const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  for (const role of ['User', 'Doctor', 'Nutritionist', 'Trainer', 'Farmer', 'DeliveryPartner']) {
    const email = `demo.${role.toLowerCase()}@nutrivedha.local`;
    const made = await client.query(
      `INSERT INTO users (email, password_hash, full_name, role_id, is_verified)
       SELECT $1, crypt($2, gen_salt('bf', 12)), $3, id, TRUE FROM roles WHERE name = $4
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [email, DEMO_PASSWORD, `Demo ${role}`, role]);
    if (made.rows[0]) {
      for (const table of ['user_profiles', 'user_preferences']) {
        await client.query(`INSERT INTO ${table} (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [made.rows[0].id]);
      }
    }
    console.log(`${made.rows[0] ? 'created' : 'skipped'} ${email}`);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
