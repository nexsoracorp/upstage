import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { Client } from 'pg'
import { migrationConnection } from './migration-connection.mjs'

const sqlitePath =
  process.env.NEXORA_DB_PATH || resolve(process.cwd(), '.data', 'nexora.sqlite')
if (!existsSync(sqlitePath)) {
  console.log(
    JSON.stringify({
      imported: false,
      reason: 'sqlite_database_not_found',
      path: sqlitePath,
    }),
  )
  process.exit(0)
}
const sqlite = new DatabaseSync(sqlitePath, { readOnly: true })
const pg = new Client(migrationConnection())
const count = (table) =>
  Number(sqlite.prepare(`select count(*) as n from ${table}`).get().n)

try {
  await pg.connect()
  await pg.query('begin')
  // One stable source snapshot, and refuse to merge over live or previously copied accounts.
  sqlite.exec('BEGIN')
  const ownedTables = [
    'users',
    'sessions',
    'records',
    'generation_keys',
    'rate_limits',
    'billing_customers',
    'billing_events',
    'account_tokens',
  ]
  await pg.query(
    'LOCK TABLE ' +
      ownedTables.map((t) => 'public.' + t).join(',') +
      ' IN ACCESS EXCLUSIVE MODE',
  )
  for (const t of ownedTables)
    if ((await pg.query('SELECT 1 FROM public.' + t + ' LIMIT 1')).rowCount)
      throw new Error(
        'Refusing to import into a nonempty destination. Use a new staging database.',
      )
  if (
    sqlite
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='pending_media_deletions'",
      )
      .get() &&
    sqlite.prepare('SELECT 1 FROM pending_media_deletions LIMIT 1').get()
  )
    throw new Error('Finish pending file cleanup before importing.')
  if (
    sqlite
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_jobs'",
      )
      .get() &&
    sqlite.prepare('SELECT 1 FROM media_jobs LIMIT 1').get()
  )
    throw new Error(
      'Legacy media jobs need a reviewed migration; import stopped without copying rows.',
    )
  for (const row of sqlite
    .prepare('select id,email,password_hash,locale,created_at from users')
    .all()) {
    await pg.query(
      `insert into public.users(id,email,password_hash,locale,created_at) values($1,$2,$3,$4,$5)`,
      [row.id, row.email, row.password_hash, row.locale, row.created_at],
    )
  }
  for (const row of sqlite
    .prepare('select token_hash,user_id,expires_at from sessions')
    .all()) {
    await pg.query(
      `insert into public.sessions(token_hash,user_id,expires_at) values($1,$2,$3)`,
      [row.token_hash, row.user_id, row.expires_at],
    )
  }
  for (const row of sqlite
    .prepare('select owner_id,kind,id,payload,created_at from records')
    .all()) {
    await pg.query(
      `insert into public.records(owner_id,kind,id,payload,created_at) values($1,$2,$3,$4::jsonb,$5)`,
      [row.owner_id, row.kind, row.id, row.payload, row.created_at],
    )
  }
  for (const row of sqlite
    .prepare('select owner_id,key,payload_hash,job_id from generation_keys')
    .all()) {
    await pg.query(
      `insert into public.generation_keys(owner_id,key,payload_hash,job_id) values($1,$2,$3,$4)`,
      [row.owner_id, row.key, row.payload_hash, row.job_id],
    )
  }
  for (const row of sqlite
    .prepare('select key,count,resets_at from rate_limits')
    .all()) {
    await pg.query(
      `insert into public.rate_limits(key,count,resets_at) values($1,$2,$3)`,
      [row.key, row.count, row.resets_at],
    )
  }
  for (const row of sqlite
    .prepare(
      'select owner_id,customer_id,revision,applied_revision,checkout_key,checkout_plan,checkout_expires from billing_customers',
    )
    .all()) {
    await pg.query(
      `insert into public.billing_customers(owner_id,customer_id,revision,applied_revision,checkout_key,checkout_plan,checkout_expires) values($1,$2,$3,$4,$5,$6,$7)`,
      [
        row.owner_id,
        row.customer_id,
        row.revision,
        row.applied_revision,
        row.checkout_key,
        row.checkout_plan,
        row.checkout_expires,
      ],
    )
  }
  for (const row of sqlite
    .prepare('select id,processed_at from billing_events')
    .all()) {
    await pg.query(
      `insert into public.billing_events(id,processed_at) values($1,$2)`,
      [row.id, row.processed_at],
    )
  }
  for (const row of sqlite
    .prepare(
      'select token_hash,owner_id,purpose,expires_at,created_at from account_tokens',
    )
    .all()) {
    await pg.query(
      `insert into public.account_tokens(token_hash,owner_id,purpose,expires_at,created_at) values($1,$2,$3,$4,$5)`,
      [
        row.token_hash,
        row.owner_id,
        row.purpose,
        row.expires_at,
        row.created_at,
      ],
    )
  }
  for (const t of ownedTables)
    if (
      Number(
        (await pg.query('SELECT count(*) AS n FROM public.' + t)).rows[0].n,
      ) !== count(t)
    )
      throw new Error('Row count mismatch; rolling back.')
  await pg.query('commit')
  console.log(
    JSON.stringify({
      imported: true,
      rows: {
        users: count('users'),
        sessions: count('sessions'),
        records: count('records'),
        generation_keys: count('generation_keys'),
        rate_limits: count('rate_limits'),
        billing_customers: count('billing_customers'),
        billing_events: count('billing_events'),
        account_tokens: count('account_tokens'),
      },
    }),
  )
} catch (error) {
  try {
    await pg.query('rollback')
  } catch {}
  console.error(error instanceof Error ? error.message : 'SQLite import failed')
  process.exitCode = 1
} finally {
  sqlite.close()
  await pg.end().catch(() => {})
}
