import pg from 'pg';
const { Pool } = pg;

const poolOptions = {
  max: Number(process.env.PG_POOL_MAX || 12),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined
};
export const pool = new Pool({ ...poolOptions, connectionString: process.env.DATABASE_URL });
// This separate login can execute only the narrowly scoped Razorpay webhook function.
export const webhookPool = new Pool({ ...poolOptions, connectionString: process.env.WEBHOOK_DATABASE_URL || process.env.DATABASE_URL, max: 3 });
// Reminder worker DB role can execute only the two scheduled-reminder functions.
export const workerPool = new Pool({ ...poolOptions, connectionString: process.env.WORKER_DATABASE_URL || process.env.DATABASE_URL, max: 2 });

for (const [name, dbPool] of [['application', pool], ['webhook', webhookPool], ['worker', workerPool]]) {
  // pg-pool emits 'error' for idle clients that disconnect unexpectedly. A listener
  // prevents an unhandled EventEmitter error from terminating the Node process.
  dbPool.on('error', error => console.error(`PostgreSQL ${name} pool idle-client error:`, error.message));
}

export async function withTenant(userId, shopId, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id', $1, true), set_config('app.shop_id', $2, true)", [userId, shopId]);
    const membership = await client.query('SELECT role FROM shop_members WHERE shop_id=$1 AND user_id=$2', [shopId, userId]);
    if (!membership.rowCount) {
      const error = new Error('You do not have access to this shop.');
      error.status = 403;
      throw error;
    }
    const result = await work(client, membership.rows[0].role);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function withUser(userId, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id', $1, true), set_config('app.shop_id', '', true)", [userId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function withNewShop(userId, shopId, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id', $1, true), set_config('app.shop_id', $2, true)", [userId, shopId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function appendAudit(client, userId, shopId, eventType, resourceType, resourceId = null, metadata = {}) {
  await client.query(
    `INSERT INTO audit_logs(shop_id, actor_user_id, event_type, resource_type, resource_id, metadata)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [shopId, userId, eventType, resourceType, resourceId, JSON.stringify(metadata)]
  );
}

export async function closePool() {
  await Promise.all([pool.end(), webhookPool.end(), workerPool.end()]);
}
