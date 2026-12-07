import type Stripe from 'stripe'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { closeDatabases, database, getRecord, saveRecord } from './database'
import {
  cancelCreativeRenewal,
  changeMonthlyScenes,
  createCreativeCheckout,
  createLongVideoTopUp,
  createMotionTopUp,
  creativeCheckoutAvailable,
  readCreativeSubscription,
} from './creative-billing'
const user = {
  id: 'legacy',
  email: 'legacy@example.com',
  locale: 'en-US' as const,
}
beforeEach(() => {
  closeDatabases()
  vi.stubEnv('NEXORA_DB_PATH', ':memory:')
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Network forbidden')
    }),
  )
  database()
    .prepare('INSERT INTO users VALUES(?,?,?,?,?)')
    .run(user.id, user.email, 'unused', user.locale, new Date().toISOString())
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
it('permanently closes all old sales, quantity and automatic cancellation surfaces without changing historical data', async () => {
  const historical = {
    id: 'sub_legacy',
    status: 'active',
    paid: true,
    plan: 'growth',
  }
  const extra = { id: 'old_topup', scenes: 5, consumed: 1, refunded: false }
  saveRecord(user.id, 'billing', 'current', historical)
  saveRecord(user.id, 'creative_topup', extra.id, extra)
  expect(creativeCheckoutAvailable()).toBe(false)
  for (const operation of [
    () => createCreativeCheckout(user, {}),
    () => createMotionTopUp(user, {}),
    () => createLongVideoTopUp(user, {}),
    () => changeMonthlyScenes(user.id, {}),
    () => cancelCreativeRenewal(user.id, {}),
  ]) {
    await expect(operation()).rejects.toMatchObject({
      status: 410,
      code: 'LEGACY_BILLING_RETIRED',
    })
  }
  expect(getRecord(user.id, 'billing', 'current')).toEqual(historical)
  expect(getRecord(user.id, 'creative_topup', extra.id)).toEqual(extra)
  expect(fetch).not.toHaveBeenCalled()
})
it('returns historical creative detail read-only rather than reinterpreting it as Growth rights', async () => {
  const creative = {
    plan: 'focus',
    paid: true,
    canChange: true,
    canCancel: true,
    monthlyScenes: 5,
  }
  saveRecord(user.id, 'billing', 'current', { creative })
  expect(
    await readCreativeSubscription(
      user.id,
      {} as Stripe.Subscription,
      {} as Stripe,
    ),
  ).toEqual({ ...creative, canChange: false, canCancel: false })
  expect(getRecord(user.id, 'billing', 'current')).toEqual({ creative })
})
