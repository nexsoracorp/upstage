// Start an isolated, local-only production copy. Never targets an existing host or database.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'growth-smoke-')),
  probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = `http://127.0.0.1:${port}`
const env = {
  PATH: process.env.PATH,
  HOME: temp,
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  APP_ORIGIN: base,
  NEXORA_DB_PATH: join(temp, 'isolated.sqlite'),
  NEXORA_MEDIA_PATH: join(temp, 'files'),
  GROWTH_CHECKOUT_ENABLED: 'false',
  GROWTH_GENERATION_PAUSED: 'true',
  AI_API_KEY: '',
  AI_MODEL: '',
  STRIPE_SECRET_KEY: '',
  RESEND_API_KEY: '',
}
const proc = spawn(
  process.execPath,
  [
    'node_modules/next/dist/bin/next',
    'start',
    '--hostname',
    '127.0.0.1',
    '--port',
    String(port),
  ],
  { env, stdio: ['ignore', 'pipe', 'pipe'] },
)
let logs = ''
for (const s of [proc.stdout, proc.stderr])
  s.on('data', (b) => {
    logs = (logs + b.toString()).slice(-4000)
  })
const done = once(proc, 'exit')
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const req = (route, method = 'GET', body, session) =>
  fetch(base + route, {
    method,
    headers: {
      origin: base,
      'content-type': 'application/json',
      ...(session ? { cookie: session } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'manual',
  })
async function expectError(response, status, code) {
  assert.equal(response.status, status, response.url)
  assert.equal((await response.json()).code, code, response.url)
}
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try {
      if ((await req('/api/health')).ok) {
        ready = true
        break
      }
    } catch {}
    if (proc.exitCode !== null) break
    await pause(200)
  }
  assert.ok(ready, `Local app unavailable: ${logs}`)
  for (const p of [
    '/',
    '/sample',
    '/pricing',
    '/login',
    '/register',
    '/workspace',
    '/privacy',
    '/terms',
  ])
    assert.equal((await req(p)).status, 200, p)
  for (const p of ['/api/growth', '/api/account/data'])
    assert.equal((await req(p)).status, 401, p)
  for (const p of ['/api/generate', '/api/internal/image-worker'])
    assert.equal((await req(p, 'POST', {})).status, 404, p)
  const auth = await req('/api/auth/register', 'POST', {
    email: 'local-smoke@example.test',
    password: 'synthetic-test-password',
  })
  assert.ok(auth.ok)
  const cookie = auth.headers.get('set-cookie').split(';')[0]
  for (const action of ['checkout', 'cancel', 'quantity', 'top-up', 'video-top-up'])
    await expectError(
      await req(`/api/billing/creative/${action}`, 'POST', {}, cookie),
      410,
      'LEGACY_BILLING_RETIRED',
    )
  const profile = {
    businessName: 'Synthetic shop',
    offerName: 'Cup',
    audience: 'Independent shoppers',
    brandVoice: 'Clear',
    confirmedFacts: ['Available in blue.'],
    priceCents: 6000,
    unitCostCents: 2600,
    shippingCents: 0,
    feesCents: 0,
    adCostCents: 1200,
  }
  assert.equal(
    (
      await req(
        '/api/growth',
        'POST',
        { action: 'profile', version: 0, profile },
        cookie,
      )
    ).status,
    200,
  )
  assert.equal(
    (
      await req(
        '/api/growth',
        'POST',
        { action: 'profile', version: 0, profile },
        cookie,
      )
    ).status,
    409,
  )
  const rejected = await req(
    '/api/growth',
    'POST',
    {
      action: 'create',
      idempotencyKey: 'smoke-request-001',
      profileVersion: 1,
      brief: {
        goal: 'Prepare next week',
        channels: ['email'],
        discountPercent: 10,
        designCount: 1,
      },
    },
    cookie,
  )
  await expectError(rejected, 503, 'GENERATION_PAUSED')
  const checkout = await req('/api/billing/checkout', 'POST', {}, cookie)
  await expectError(checkout, 503, 'BILLING_UNAVAILABLE')
  const workspace = await req('/api/growth', 'GET', undefined, cookie)
  assert.equal(workspace.status, 200)
  const { billing, campaigns, quota } = await workspace.json()
  assert.equal(billing.active, false)
  assert.deepEqual(campaigns, [])
  assert.equal(quota.campaignsUsed, 0)
  assert.equal(quota.designsUsed, 0)
  const exported = await req('/api/account/data', 'GET', undefined, cookie)
  assert.equal(exported.status, 200)
  assert.match(await exported.text(), /Synthetic shop/)
  const deletion = await req(
    '/api/account/delete',
    'POST',
    { confirm: 'DELETE', password: 'synthetic-test-password' },
    cookie,
  )
  assert.equal(deletion.status, 200)
  assert.equal((await req('/api/growth', 'GET', undefined, cookie)).status, 401)
  console.log(
    'PASS: isolated production pages, private routes, retired APIs and billing, register/profile/conflict, paused generation, disabled checkout, unchanged access and usage, personal export, erase and session revocation.',
  )
} finally {
  if (proc.exitCode === null) {
    proc.kill('SIGTERM')
    const killer = setTimeout(() => proc.kill('SIGKILL'), 5000)
    try {
      await done
    } finally {
      clearTimeout(killer)
    }
  }
  rmSync(temp, { recursive: true, force: true })
}
