import { readFileSync } from 'node:fs'

/** Operator-only, explicit migration. URI flags must not downgrade TLS verification. */
export function migrationConnection(env = process.env) {
  if (env.NEXORA_MIGRATION_CONFIRMED !== 'true')
    throw new Error(
      'Read the migration runbook, then explicitly enable NEXORA_MIGRATION_CONFIRMED for the isolated target.',
    )
  if (!env.SUPABASE_DATABASE_URL)
    throw new Error('SUPABASE_DATABASE_URL is required.')
  const url = new URL(env.SUPABASE_DATABASE_URL)
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !url.hostname)
    throw new Error('Invalid PostgreSQL connection URI.')
  for (const flag of [
    'ssl',
    'sslmode',
    'sslcert',
    'sslkey',
    'sslrootcert',
    'uselibpqcompat',
  ])
    if (url.searchParams.has(flag))
      throw new Error(
        'Remove URI SSL overrides. Set SUPABASE_CA_FILE if a private root CA is required.',
      )
  return {
    connectionString: url.href,
    connectionTimeoutMillis: 10000,
    ssl: {
      rejectUnauthorized: true,
      ...(env.SUPABASE_CA_FILE
        ? { ca: readFileSync(env.SUPABASE_CA_FILE, 'utf8') }
        : {}),
    },
  }
}
