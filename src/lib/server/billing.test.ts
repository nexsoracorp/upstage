import Stripe from 'stripe'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDatabases, database, getRecord, saveRecord } from './database'
import {
  billingSummary,
  canDeleteBillingAccount,
  createCheckout,
  createPortal,
  growthEntitlement,
  handleBillingWebhook,
  paidCheckoutAvailable,
  syncBilling,
} from './billing'
import type { SessionUser } from './account-types'

const user: SessionUser = {
  id: 'owner',
  email: 'owner@example.com',
  locale: 'en-US',
}
const start = Math.floor(Date.now() / 1000) - 60,
  end = start + 30 * 86400
const metadata = {
  nexora_owner: user.id,
  nexora_catalog: 'growth-operator-v1',
  nexora_intent: 'intent',
}
function fixture() {
  const price = {
    id: 'price_operator',
    active: true,
    livemode: true,
    type: 'recurring',
    billing_scheme: 'per_unit',
    currency: 'usd',
    unit_amount: 7900,
    tax_behavior: 'exclusive',
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  }
  const sub = {
    id: 'sub_growth',
    status: 'active',
    livemode: true,
    customer: 'cus_owner',
    metadata,
    discounts: [],
    schedule: null,
    trial_end: null,
    collection_method: 'charge_automatically',
    latest_invoice: 'in_paid',
    cancel_at_period_end: false,
    items: {
      has_more: false,
      data: [
        {
          id: 'si_growth',
          quantity: 1,
          price,
          current_period_start: start,
          current_period_end: end,
        },
      ],
    },
  }
  const session = {
    id: 'cs_paid',
    url: 'https://checkout.stripe.com/c/pay/fake',
    mode: 'subscription',
    status: 'complete',
    payment_status: 'paid',
    livemode: true,
    client_reference_id: user.id,
    customer: 'cus_owner',
    subscription: sub.id,
    metadata,
    consent: { terms_of_service: 'accepted' },
  }
  const invoice = {
    id: 'in_paid',
    livemode: true,
    status: 'paid',
    currency: 'usd',
    amount_paid: 7900,
    amount_due: 7900,
    amount_remaining: 0,
    discounts: [],
    pre_payment_credit_notes_amount: 0,
    post_payment_credit_notes_amount: 0,
    customer: 'cus_owner',
    billing_reason: 'subscription_create',
    parent: { subscription_details: { subscription: sub.id } },
    lines: {
      has_more: false,
      data: [
        {
          amount: 7900,
          quantity: 1,
          pricing: { price_details: { price: price.id } },
          parent: {
            subscription_item_details: {
              subscription_item: 'si_growth',
              proration: false,
            },
          },
          period: { start, end },
        },
      ],
    },
  }
  const payment = {
    id: 'ip_paid',
    invoice: invoice.id,
    amount_paid: 7900,
    currency: 'usd',
    livemode: true,
    status: 'paid',
    payment: { type: 'payment_intent', payment_intent: 'pi_paid' },
  }
  const intent = {
    id: 'pi_paid',
    status: 'succeeded',
    livemode: true,
    customer: 'cus_owner',
    currency: 'usd',
    amount_received: 7900,
    latest_charge: 'ch_paid',
  }
  const charge = {
    id: 'ch_paid',
    livemode: true,
    customer: 'cus_owner',
    payment_intent: intent.id,
    paid: true,
    captured: true,
    status: 'succeeded',
    currency: 'usd',
    amount: 7900,
    amount_refunded: 0,
    refunded: false,
    disputed: false,
  }
  const api = {
    prices: { retrieve: vi.fn(async () => price) },
    customers: { create: vi.fn(async () => ({ id: 'cus_owner' })) },
    subscriptions: {
      list: vi.fn(async () => ({ has_more: false, data: [sub] })),
      retrieve: vi.fn(async () => sub),
      update: vi.fn(),
      cancel: vi.fn(),
    },
    checkout: {
      sessions: {
        create: vi.fn(async () => session),
        retrieve: vi.fn(async () => session),
      },
    },
    invoices: { retrieve: vi.fn(async () => invoice) },
    invoicePayments: {
      list: vi.fn(async () => ({ has_more: false, data: [payment] })),
    },
    paymentIntents: { retrieve: vi.fn(async () => intent) },
    charges: { retrieve: vi.fn(async () => charge) },
    billingPortal: {
      sessions: {
        create: vi.fn(async () => ({ url: 'https://billing.stripe.com/fake' })),
      },
    },
    webhooks: new Stripe('sk_test_not_used').webhooks,
  }
  return {
    price,
    sub,
    session,
    invoice,
    payment,
    intent,
    charge,
    api,
    stripe: api as unknown as Stripe,
  }
}
let f: ReturnType<typeof fixture>
function link() {
  database()
    .prepare('INSERT INTO billing_customers(owner_id,customer_id) VALUES(?,?)')
    .run(user.id, 'cus_owner')
  saveRecord(user.id, 'growth_checkout', 'intent', {
    sessionId: 'cs_paid',
    owner: user.id,
    verified: true,
    catalog: 'growth-operator-v1',
  })
}
beforeEach(() => {
  closeDatabases()
  vi.stubEnv('NEXORA_DB_PATH', ':memory:')
  for (const [key, value] of Object.entries({
    STRIPE_SECRET_KEY: 'sk_live_fixture',
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    STRIPE_PRICE_GROWTH_OPERATOR: 'price_operator',
    STRIPE_PORTAL_CONFIGURATION: 'bpc_fixture',
    GROWTH_CHECKOUT_ENABLED: 'true',
    GROWTH_LEGAL_APPROVED: 'true',
    GROWTH_LIVE_TESTS_APPROVED: 'true',
    GROWTH_OPERATIONS_APPROVED: 'true',
    GROWTH_LIVE_PROOF_REFERENCE: 'fixture-evidence-not-real',
    NEXORA_LEGAL_NAME: 'Fixture',
    NEXORA_LEGAL_ADDRESS: 'Fixture address',
    NEXT_PUBLIC_SUPPORT_EMAIL: 'support@example.com',
    RESEND_API_KEY: 'fake',
    NEXORA_EMAIL_FROM: 'account@example.com',
    APP_ORIGIN: 'https://example.com',
    AI_PROVIDER: 'openai',
    AI_API_KEY: 'fake',
    AI_MODEL: 'fake',
    GROWTH_INPUT_KRW_PER_MILLION_TOKENS: '1',
    GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS: '1',
    GROWTH_MAX_CALL_KRW: '1',
    GROWTH_PERIOD_BUDGET_KRW: '1',
  }))
    vi.stubEnv(key, value)
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('Network forbidden')
    }),
  )
  database()
    .prepare('INSERT INTO users VALUES(?,?,?,?,?)')
    .run(user.id, user.email, 'unused', user.locale, new Date().toISOString())
  saveRecord(user.id, 'email_verified', 'current', {
    verifiedAt: new Date().toISOString(),
  })
  f = fixture()
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('isolated checkout boundary', () => {
  it.each([
    'GROWTH_CHECKOUT_ENABLED',
    'GROWTH_LEGAL_APPROVED',
    'GROWTH_LIVE_TESTS_APPROVED',
    'GROWTH_OPERATIONS_APPROVED',
    'GROWTH_LIVE_PROOF_REFERENCE',
    'STRIPE_PRICE_GROWTH_OPERATOR',
    'STRIPE_WEBHOOK_SECRET',
    'AI_API_KEY',
    'AI_MODEL',
    'GROWTH_PERIOD_BUDGET_KRW',
  ])('fails closed without %s before any provider call', async (key) => {
    vi.stubEnv(key, '')
    expect(paidCheckoutAvailable()).toBe(false)
    await expect(createCheckout(user, {}, f.stripe)).rejects.toMatchObject({
      code: 'BILLING_UNAVAILABLE',
    })
    expect(f.api.prices.retrieve).not.toHaveBeenCalled()
  })
  it.each([
    ['STRIPE_SECRET_KEY', 'sk_test_fixture'],
    ['STRIPE_PRICE_GROWTH', 'price_operator'],
    ['APP_ORIGIN', 'https://example.com/untrusted'],
    ['GROWTH_MAX_CALL_KRW', 'NaN'],
    ['AI_TIMEOUT_MS', '0'],
    ['GROWTH_GENERATION_PAUSED', 'true'],
  ])('rejects invalid readiness %s=%s', (key, value) => {
    expect(paidCheckoutAvailable()).toBe(true)
    vi.stubEnv(key, value)
    expect(paidCheckoutAvailable()).toBe(false)
  })
  it.each([
    { plan: 'growth' },
    { price: 'cheap' },
    { owner: 'other' },
    { quantity: 2 },
    { paid: true },
    { consent: true },
  ])('does not trust client selection %j', async (input) => {
    await expect(createCheckout(user, input, f.stripe)).rejects.toMatchObject({
      code: 'INVALID_BILLING_INPUT',
    })
    expect(f.api.prices.retrieve).not.toHaveBeenCalled()
  })
  it('requires verified email before contacting the provider', async () => {
    database().prepare("DELETE FROM records WHERE kind='email_verified'").run()
    await expect(createCheckout(user, {}, f.stripe)).rejects.toMatchObject({
      code: 'EMAIL_VERIFICATION_REQUIRED',
    })
    expect(f.api.prices.retrieve).not.toHaveBeenCalled()
  })
  it('creates only one USD 79 monthly unit with explicit consent, no trial, and retry idempotency; checkout itself grants no access', async () => {
    f.api.subscriptions.list.mockResolvedValue({ data: [], has_more: false })
    await createCheckout(user, {}, f.stripe)
    await createCheckout(user, {}, f.stripe)
    const calls = f.api.checkout.sessions.create.mock.calls as unknown as Array<
      [Stripe.Checkout.SessionCreateParams, { idempotencyKey: string }]
    >
    expect(calls[0][0]).toMatchObject({
      mode: 'subscription',
      line_items: [{ price: 'price_operator', quantity: 1 }],
      consent_collection: { terms_of_service: 'required' },
      allow_promotion_codes: false,
    })
    expect(calls[0][0].subscription_data).not.toHaveProperty(
      'trial_period_days',
    )
    expect(calls[0][1]).toEqual(calls[1][1])
    expect(f.api.customers.create).toHaveBeenCalledTimes(1)
    expect(growthEntitlement(user.id).active).toBe(false)
  })
  it('blocks legacy or pending subscriptions and never modifies them', async () => {
    link()
    f.sub.metadata = { ...metadata, nexora_catalog: 'legacy-creative' }
    await expect(createCheckout(user, {}, f.stripe)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_EXISTS',
    })
    expect(f.api.subscriptions.update).not.toHaveBeenCalled()
    expect(f.api.subscriptions.cancel).not.toHaveBeenCalled()
  })
  it.each([14900, 29900, 0, 7901])(
    'rejects catalog amount %i before creating a customer or checkout',
    async (amount) => {
      f.price.unit_amount = amount
      await expect(createCheckout(user, {}, f.stripe)).rejects.toMatchObject({
        code: 'BILLING_CATALOG_MISMATCH',
      })
      expect(f.api.customers.create).not.toHaveBeenCalled()
      expect(f.api.checkout.sessions.create).not.toHaveBeenCalled()
    },
  )
})

describe('paid entitlement reconciliation', () => {
  it('grants exact 2 × 6 = 12 allowance and real provider period; cancellation at period end retains access until expiry', async () => {
    link()
    f.sub.cancel_at_period_end = true
    await syncBilling(user.id, f.stripe)
    expect(growthEntitlement(user.id)).toMatchObject({
      active: true,
      packagesLimit: 2,
      assetsPerPackage: 6,
      designsLimit: 12,
      periodStart: new Date(start * 1000).toISOString(),
      periodEnd: new Date(end * 1000).toISOString(),
      cancelAtPeriodEnd: true,
    })
    const period = growthEntitlement(user.id)
    saveRecord(user.id, 'growth_attempt', 'a', {
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      creates: 1,
      designs: 6,
    })
    saveRecord(user.id, 'job', 'legacy-job', {
      status: 'succeeded',
      createdAt: new Date().toISOString(),
    })
    expect(billingSummary(user.id).packagesUsed).toBe(1)
    expect(canDeleteBillingAccount(user.id)).toBe(false)
    vi.spyOn(Date, 'now').mockReturnValue(end * 1000)
    expect(growthEntitlement(user.id).active).toBe(false)
  })
  it.each([
    'unpaid',
    'zero',
    'credit',
    'refund',
    'dispute',
    'quantity',
    'period',
    'consent',
    'owner',
    'testmode',
    'trial',
    'past_due',
    'canceled',
  ])('denies %s without deleting saved data', async (mode) => {
    link()
    saveRecord(user.id, 'saved_work', 'draft', { title: 'Keep' })
    if (mode === 'unpaid') f.invoice.status = 'open'
    if (mode === 'zero') f.invoice.amount_paid = 0
    if (mode === 'credit') f.payment.payment.type = 'payment_record'
    if (mode === 'refund') f.charge.amount_refunded = 1
    if (mode === 'dispute') f.charge.disputed = true
    if (mode === 'quantity') f.sub.items.data[0].quantity = 2
    if (mode === 'period') f.invoice.lines.data[0].period.start--
    if (mode === 'consent') f.session.consent.terms_of_service = 'not_accepted'
    if (mode === 'owner') f.session.client_reference_id = 'other'
    if (mode === 'testmode') f.charge.livemode = false
    if (mode === 'trial') f.sub.trial_end = end as unknown as null
    if (mode === 'past_due' || mode === 'canceled') f.sub.status = mode
    await syncBilling(user.id, f.stripe)
    expect(growthEntitlement(user.id).active).toBe(false)
    expect(getRecord(user.id, 'saved_work', 'draft')).toEqual({ title: 'Keep' })
  })
  it('fails closed on stale proof, provider failure, and truncated subscription lists', async () => {
    link()
    await syncBilling(user.id, f.stripe)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300001)
    expect(growthEntitlement(user.id).active).toBe(false)
    vi.restoreAllMocks()
    f.api.subscriptions.list.mockRejectedValueOnce(new Error('offline'))
    await expect(syncBilling(user.id, f.stripe)).rejects.toThrow('offline')
    expect(growthEntitlement(user.id).active).toBe(false)
    f.api.subscriptions.list.mockResolvedValueOnce({
      has_more: true,
      data: [f.sub],
    })
    await expect(syncBilling(user.id, f.stripe)).rejects.toMatchObject({
      code: 'BILLING_REVIEW_REQUIRED',
    })
  })
  it('keeps legacy snapshots unchanged, surfaces migration, supports portal despite closed sales, and guards account deletion', async () => {
    link()
    f.sub.metadata = { ...metadata, nexora_catalog: 'legacy' }
    const legacy = {
      id: f.sub.id,
      plan: 'growth',
      status: 'active',
      paid: true,
      amount: 29900,
    }
    saveRecord(user.id, 'billing', 'current', legacy)
    vi.stubEnv('GROWTH_CHECKOUT_ENABLED', 'false')
    await syncBilling(user.id, f.stripe)
    expect(getRecord(user.id, 'billing', 'current')).toEqual(legacy)
    expect(billingSummary(user.id)).toMatchObject({
      active: false,
      legacySubscription: true,
      portalAvailable: true,
    })
    expect(billingSummary(user.id).migrationMessage).toContain(
      'not been converted',
    )
    expect(await createPortal(user.id, f.stripe)).toContain(
      'billing.stripe.com',
    )
    expect(canDeleteBillingAccount(user.id)).toBe(false)
    f.sub.status = 'canceled'
    await syncBilling(user.id, f.stripe)
    expect(canDeleteBillingAccount(user.id)).toBe(true)
    database()
      .prepare(
        'UPDATE billing_customers SET checkout_key=?,checkout_expires=? WHERE owner_id=?',
      )
      .run('pending', Date.now() + 60000, user.id)
    expect(canDeleteBillingAccount(user.id)).toBe(false)
  })
  it('fences a slower sync so it cannot overwrite a newer cancellation', async () => {
    link()
    let resolveFirst!: (value: {
      data: (typeof f.sub)[]
      has_more: boolean
    }) => void
    f.api.subscriptions.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve
        }),
    )
    const first = syncBilling(user.id, f.stripe)
    f.api.subscriptions.list.mockResolvedValueOnce({
      has_more: false,
      data: [{ ...f.sub, status: 'canceled' }],
    })
    await syncBilling(user.id, f.stripe)
    resolveFirst({ has_more: false, data: [f.sub] })
    await first
    expect(growthEntitlement(user.id).active).toBe(false)
    expect(canDeleteBillingAccount(user.id)).toBe(true)
  })
})

describe('signed webhook trust boundary', () => {
  function sign(event: unknown, timestamp?: number) {
    const body = JSON.stringify(event),
      signature = f.api.webhooks.generateTestHeaderString({
        payload: body,
        secret: 'whsec_fixture',
        timestamp,
      })
    return { body, signature }
  }
  it('rejects forged, expired, modified and wrong-mode events', async () => {
    const event = {
        id: 'evt_one',
        type: 'ping',
        livemode: true,
        data: { object: {} },
      },
      signed = sign(event)
    await expect(
      handleBillingWebhook(signed.body, 'forged', f.stripe),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' })
    await expect(
      handleBillingWebhook(signed.body + ' ', signed.signature, f.stripe),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' })
    const old = sign(event, Math.floor(Date.now() / 1000) - 600)
    await expect(
      handleBillingWebhook(old.body, old.signature, f.stripe),
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' })
    const wrong = sign({ ...event, livemode: false })
    await expect(
      handleBillingWebhook(wrong.body, wrong.signature, f.stripe),
    ).rejects.toMatchObject({ code: 'BILLING_MODE_MISMATCH' })
  })
  it('reconciles current provider state once per event, revokes partial refund, and cannot restore from out-of-order events', async () => {
    link()
    await syncBilling(user.id, f.stripe)
    expect(growthEntitlement(user.id).active).toBe(true)
    const refund = sign({
      id: 'evt_refund',
      livemode: true,
      type: 'charge.refunded',
      data: {
        object: { id: 'ch_paid', customer: 'cus_owner', amount_refunded: 1 },
      },
    })
    await handleBillingWebhook(refund.body, refund.signature, f.stripe)
    const calls = f.api.subscriptions.list.mock.calls.length
    await handleBillingWebhook(refund.body, refund.signature, f.stripe)
    expect(f.api.subscriptions.list).toHaveBeenCalledTimes(calls)
    expect(growthEntitlement(user.id).active).toBe(false)
    const stale = sign({
      id: 'evt_stale',
      livemode: true,
      type: 'invoice.paid',
      data: { object: { id: 'in_paid', customer: 'cus_owner' } },
    })
    await handleBillingWebhook(stale.body, stale.signature, f.stripe)
    expect(growthEntitlement(user.id).active).toBe(false)
  })
})
