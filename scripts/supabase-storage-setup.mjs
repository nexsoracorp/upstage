if (process.env.NEXORA_MIGRATION_CONFIRMED !== 'true')
  throw new Error('Explicit staging migration approval required.')
const baseUrl = process.env.SUPABASE_URL?.trim()
const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
if (!baseUrl || !secretKey)
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required')

const u = new URL(baseUrl)
if (
  u.protocol !== 'https:' ||
  u.username ||
  u.password ||
  u.search ||
  u.hash ||
  u.pathname !== '/'
)
  throw new Error('Set a trusted HTTPS project origin.')
const endpoint = u.origin + '/storage/v1/bucket',
  headers = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
  }
const specification = {
  id: 'nexora-private',
  name: 'nexora-private',
  public: false,
  file_size_limit: 20 * 1024 * 1024,
  allowed_mime_types: ['image/png', 'image/jpeg'],
}
const created = await fetch(endpoint, {
  method: 'POST',
  headers,
  body: JSON.stringify(specification),
  redirect: 'error',
  signal: AbortSignal.timeout(10000),
})
await created.body?.cancel()
if (!created.ok && created.status !== 409)
  throw new Error(
    `Staging bucket creation was not confirmed (HTTP ${created.status}). Do not change production buckets.`,
  )
const result = await fetch(endpoint + '/nexora-private', {
  headers,
  redirect: 'error',
  signal: AbortSignal.timeout(10000),
})
if (!result.ok)
  throw new Error(`Unable to verify staging bucket (${result.status}).`)
const actual = await result.json()
if (
  actual.id !== specification.id ||
  actual.public !== false ||
  Number(actual.file_size_limit) !== specification.file_size_limit ||
  !Array.isArray(actual.allowed_mime_types) ||
  JSON.stringify([...actual.allowed_mime_types].sort()) !==
    JSON.stringify([...specification.allowed_mime_types].sort())
)
  throw new Error(
    'Existing bucket configuration differs; no existing bucket was modified. Review legacy media requirements separately.',
  )
console.log(
  JSON.stringify({
    privateStagingBucketVerified: true,
    binaryDataTransferred: false,
  }),
)
