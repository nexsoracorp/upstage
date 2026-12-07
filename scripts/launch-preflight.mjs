// No charges, user data reads, provider calls or secret-value output.
import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
for (const p of ['.env.local', '.env'])
  if (existsSync(p)) process.loadEnvFile(p)
const env = process.env,
  checks = []
const add = (label, ok) => checks.push({ label, ok: !!ok })
const yes = (k) => env[k] === 'true',
  has = (k) => !!env[k]?.trim(),
  positive = (k) => Number.isFinite(Number(env[k])) && Number(env[k]) > 0
function httpsOrigin(s) {
  try {
    const u = new URL(s)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      u.origin === s &&
      !['localhost', '127.0.0.1'].includes(u.hostname)
    )
  } catch {
    return false
  }
}
add(
  'Canonical public HTTPS origin and matching sitemap',
  httpsOrigin(env.APP_ORIGIN) && env.APP_ORIGIN === env.NEXT_PUBLIC_SITE_URL,
)
const db = env.NEXORA_DB_PATH ?? '',
  rel = relative(resolve('public'), resolve(db || '.'))
add(
  'Explicit private persistent SQLite path (volume must also be verified)',
  isAbsolute(db) &&
    (rel === '..' || rel.startsWith('..' + sep)) &&
    !db.includes('.qa'),
)
add(
  'Explicit server-side text provider, key and pinned model',
  ['openai', 'google'].includes(env.AI_PROVIDER) &&
    has('AI_API_KEY') &&
    has('AI_MODEL'),
)
add('Work generation not paused', env.GROWTH_GENERATION_PAUSED !== 'true')
for (const k of [
  'GROWTH_INPUT_KRW_PER_MILLION_TOKENS',
  'GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS',
  'GROWTH_MAX_CALL_KRW',
  'GROWTH_PERIOD_BUDGET_KRW',
])
  add(`Positive reviewed ${k}`, positive(k))
for (const k of [
  'GROWTH_LIVE_PROOF_REFERENCE',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRICE_GROWTH_OPERATOR',
  'STRIPE_PORTAL_CONFIGURATION',
  'RESEND_API_KEY',
  'NEXORA_EMAIL_FROM',
  'NEXT_PUBLIC_SUPPORT_EMAIL',
  'NEXORA_LEGAL_NAME',
  'NEXORA_LEGAL_ADDRESS',
])
  add(`${k} configured`, has(k))
add(
  'Operator-owned live Stripe key (no charge performed)',
  /^(?:sk|rk)_live_/.test(env.STRIPE_SECRET_KEY || ''),
)
for (const k of [
  'GROWTH_LEGAL_APPROVED',
  'GROWTH_LIVE_TESTS_APPROVED',
  'GROWTH_OPERATIONS_APPROVED',
  'GROWTH_CHECKOUT_ENABLED',
])
  add(k, yes(k))
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'BLOCK'} ${c.label}`)
const blocked = checks.filter((c) => !c.ok).length
console.log(
  blocked
    ? `Paid launch blocked: ${blocked} configuration checks. Preview remains available.`
    : 'Configuration present only. Verify live billing/refund, restore, isolation, support and paid customer evidence in the runbook.',
)
process.exitCode = blocked ? 1 : 0
