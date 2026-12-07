import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST as checkout } from '@/app/api/billing/checkout/route'
import { POST as portal } from '@/app/api/billing/portal/route'
import { POST as refresh } from '@/app/api/billing/refresh/route'
import { POST as creative } from '@/app/api/billing/creative/checkout/route'
import { POST as topup } from '@/app/api/billing/creative/top-up/route'
import { POST as video } from '@/app/api/billing/creative/video-top-up/route'
import { POST as quantity } from '@/app/api/billing/creative/quantity/route'
import { POST as cancel } from '@/app/api/billing/creative/cancel/route'
import { sessionCookie } from './auth'
import { closeDatabases, database } from './database'
let cookie: string
function request(
  body: unknown = {},
  origin = 'https://example.com',
  signedIn = true,
) {
  return new Request('https://example.com/api/billing/test', {
    method: 'POST',
    headers: {
      origin,
      'content-type': 'application/json',
      ...(signedIn ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  })
}
beforeEach(() => {
  closeDatabases()
  vi.stubEnv('NEXORA_DB_PATH', ':memory:')
  vi.stubEnv('APP_ORIGIN', 'https://example.com')
  vi.stubEnv('GROWTH_CHECKOUT_ENABLED', 'false')
  vi.stubEnv('STRIPE_SECRET_KEY', '')
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Network forbidden')
    }),
  )
  database()
    .prepare('INSERT INTO users VALUES(?,?,?,?,?)')
    .run(
      'route-owner',
      'route@example.com',
      'unused',
      'en-US',
      new Date().toISOString(),
    )
  cookie = sessionCookie(
    new Request('https://example.com'),
    'route-owner',
  ).split(';')[0]
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
describe('billing HTTP boundaries', () => {
  it.each([
    checkout,
    portal,
    refresh,
    creative,
    topup,
    video,
    quantity,
    cancel,
  ])(
    'requires authentication and same-origin JSON for each mutation',
    async (post) => {
      expect(
        (await post(request({}, 'https://example.com', false))).status,
      ).toBe(401)
      expect((await post(request({}, 'https://attacker.example'))).status).toBe(
        403,
      )
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it.each([checkout, portal, refresh])(
    'rejects client-controlled billing fields',
    async (post) => {
      const response = await post(
        request({ owner: 'other', paid: true, amount: 1 }),
      )
      expect(response.status).toBe(400)
      expect((await response.json()).code).toBe('INVALID_BILLING_INPUT')
    },
  )
  it('does not charge through checkout while closed, and refresh returns inactive server billing only', async () => {
    const unavailable = await checkout(request())
    expect(unavailable.status).toBe(503)
    expect((await unavailable.json()).code).toBe('BILLING_UNAVAILABLE')
    const response = await refresh(request()),
      result = await response.json()
    expect(response.status).toBe(200)
    expect(result.billing.active).toBe(false)
    expect(result.billing.checkoutAvailable).toBe(false)
    expect(result).not.toHaveProperty('workspace')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each([creative, topup, video, quantity, cancel])(
    'retires legacy mutations with reconciliation guidance and no external writes',
    async (post) => {
      const response = await post(request())
      expect(response.status).toBe(410)
      expect((await response.json()).code).toBe('LEGACY_BILLING_RETIRED')
      expect(fetch).not.toHaveBeenCalled()
    },
  )
})
