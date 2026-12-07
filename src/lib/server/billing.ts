import Stripe from 'stripe'
import { hasUnresolvedLegacyObligations } from './legacy-obligations'
import type { SessionUser } from '@/lib/server/account-types'
import {
  GROWTH_PLAN,
  type BillingSummary,
  type CreativeBillingSummary,
  type GrowthEntitlement,
} from '@/lib/billing/plans'
import {
  database,
  getRecord,
  listRecords,
  saveRecord,
  transaction,
} from './database'
import { runtimeConfig } from '../growth/config'
import { HttpError, objectInput } from './errors'
import {
  billingOrigin,
  checkoutIntent,
  customerFor,
  stripeClient,
  withBillingLock,
} from './billing-shared'
export { stripeClient } from './billing-shared'

const CATALOG = 'growth-operator-v1'
const FRESH_MS = 5 * 60_000
const terminal = (status: string) =>
  ['canceled', 'incomplete_expired'].includes(status)
const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : (value?.id ?? null)
interface GrowthState {
  active: boolean
  status: string
  subscriptionId: string
  invoiceId: string
  chargeId: string
  periodStart: string
  periodEnd: string
  cancelAtPeriodEnd: boolean
  checkedAt: number
}
interface Reconciliation {
  checkedAt: number
  resolved: boolean
  legacy: boolean
  subscriptions: Array<{ id: string; status: string; legacy: boolean }>
}
interface CheckoutProof {
  sessionId: string
  owner: string
  verified: boolean
  catalog: string
}
const priceId = () => process.env.STRIPE_PRICE_GROWTH_OPERATOR?.trim() || ''
function isolatedPrice(): boolean {
  const price = priceId()
  return (
    Boolean(price) &&
    !Object.entries(process.env).some(
      ([key, value]) =>
        key.startsWith('STRIPE_PRICE_') &&
        key !== 'STRIPE_PRICE_GROWTH_OPERATOR' &&
        value?.trim() === price,
    )
  )
}

/** Configuration/attestation gate only. Provider catalog and payment are verified separately. */
export function paidCheckoutAvailable(): boolean {
  let originReady = false
  try {
    billingOrigin()
    originReady = true
  } catch {}
  return (
    process.env.GROWTH_CHECKOUT_ENABLED === 'true' &&
    [
      'GROWTH_LEGAL_APPROVED',
      'GROWTH_LIVE_TESTS_APPROVED',
      'GROWTH_OPERATIONS_APPROVED',
    ].every((key) => process.env[key] === 'true') &&
    /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY?.trim() || '') &&
    isolatedPrice() &&
    originReady &&
    Boolean(runtimeConfig()) &&
    process.env.GROWTH_GENERATION_PAUSED !== 'true' &&
    [
      'STRIPE_WEBHOOK_SECRET',
      'STRIPE_PORTAL_CONFIGURATION',
      'GROWTH_LIVE_PROOF_REFERENCE',
      'NEXORA_LEGAL_NAME',
      'NEXORA_LEGAL_ADDRESS',
      'NEXT_PUBLIC_SUPPORT_EMAIL',
      'RESEND_API_KEY',
      'NEXORA_EMAIL_FROM',
    ].every((key) => Boolean(process.env[key]?.trim()))
  )
}
function portalAvailable(owner: string): boolean {
  try {
    billingOrigin()
  } catch {
    return false
  }
  return Boolean(
    customerFor(owner) &&
    process.env.STRIPE_SECRET_KEY?.trim() &&
    process.env.STRIPE_PORTAL_CONFIGURATION?.trim(),
  )
}
export function growthEntitlement(owner: string): GrowthEntitlement {
  const state = getRecord<GrowthState>(owner, 'growth_billing', 'current')
  const review = getRecord<Reconciliation>(
    owner,
    'billing_reconciliation',
    'current',
  )
  const fresh = Boolean(
    review?.resolved &&
    Date.now() - review.checkedAt >= 0 &&
    Date.now() - review.checkedAt < FRESH_MS,
  )
  const active = Boolean(
    fresh &&
    state?.active &&
    state.status === 'active' &&
    state.invoiceId &&
    state.chargeId &&
    !getRecord(owner, 'growth_refund', state.chargeId) &&
    Date.parse(state.periodStart) <= Date.now() &&
    Date.parse(state.periodEnd) > Date.now(),
  )
  const historical = getRecord<{ id?: string }>(owner, 'billing', 'current')
  const legacy = review?.legacy ?? Boolean(historical?.id)
  const reconciliationRequired = Boolean(
    customerFor(owner) && (!fresh || (!active && state?.status !== 'free')),
  )
  return {
    active,
    periodStart: state?.periodStart || '',
    periodEnd: state?.periodEnd || '',
    packagesLimit: active ? GROWTH_PLAN.packages : 0,
    assetsPerPackage: active ? GROWTH_PLAN.assetsPerPackage : 0,
    designsLimit: active ? GROWTH_PLAN.designsLimit : 0,
    cancelAtPeriodEnd: state?.cancelAtPeriodEnd ?? false,
    status:
      state?.status ||
      (customerFor(owner) ? 'reconciliation_required' : 'free'),
    reconciliationRequired,
    portalAvailable: portalAvailable(owner),
    legacySubscription: legacy,
    migrationMessage: legacy
      ? 'Your historical subscription and saved records are preserved. It has not been converted to Growth Operator. Open Manage billing or contact support for a reconciliation and migration review.'
      : reconciliationRequired
        ? 'Refresh billing or contact support to verify the current paid period. Saved work remains available.'
        : null,
  }
}
export function billingSummary(owner: string): BillingSummary {
  const entitlement = growthEntitlement(owner)
  const historical = getRecord<{
    id?: string
    status?: string
    creative?: CreativeBillingSummary
  }>(owner, 'billing', 'current')
  const current = listRecords<{
    periodStart: string
    periodEnd: string
    creates: number
    designs: number
  }>(owner, 'growth_attempt').filter(
    (attempt) =>
      attempt.periodStart === entitlement.periodStart &&
      attempt.periodEnd === entitlement.periodEnd,
  )
  const used = current.reduce((sum, attempt) => sum + attempt.creates, 0)
  return {
    ...entitlement,
    plan: entitlement.active ? GROWTH_PLAN.id : 'free',
    packagesUsed: used,
    checkoutAvailable: paidCheckoutAvailable(),
    emailVerified: Boolean(getRecord(owner, 'email_verified', 'current')),
    creative: historical?.creative
      ? { ...historical.creative, canChange: false, canCancel: false }
      : null,
    creativeCheckoutAvailable: false,
  }
}
/** Never silently erase a current, pending, unknown or unreconciled legacy billing obligation. */
export function canDeleteBillingAccount(owner: string): boolean {
  const row = customerFor(owner)
  const historical = getRecord<{ id?: string; status?: string }>(
    owner,
    'billing',
    'current',
  )
  if (!row)
    return !historical?.id && !getRecord(owner, 'growth_billing', 'current')
  if (
    row.checkout_key &&
    (!row.checkout_expires || row.checkout_expires > Date.now())
  )
    return false
  if (
    (getRecord<{ expires: number }>(owner, 'billing_lock', 'current')
      ?.expires ?? 0) > Date.now()
  )
    return false
  const review = getRecord<Reconciliation>(
    owner,
    'billing_reconciliation',
    'current',
  )
  return Boolean(
    review?.resolved &&
    Date.now() - review.checkedAt >= 0 &&
    Date.now() - review.checkedAt < FRESH_MS &&
    review.subscriptions.every((sub) => terminal(sub.status)),
  )
}
export function requireEmptyBillingInput(raw: unknown): void {
  if (Object.keys(objectInput(raw)).length)
    throw new HttpError(
      400,
      'INVALID_BILLING_INPUT',
      'Send an empty JSON object. Billing selection and amounts are controlled by the server.',
    )
}
function matchesPrice(price: Stripe.Price): boolean {
  return (
    isolatedPrice() &&
    price.id === priceId() &&
    price.active &&
    price.livemode &&
    price.currency === 'usd' &&
    price.unit_amount === 7900 &&
    price.type === 'recurring' &&
    price.billing_scheme === 'per_unit' &&
    price.recurring?.interval === 'month' &&
    price.recurring.interval_count === 1 &&
    price.recurring.usage_type === 'licensed' &&
    price.tax_behavior === 'exclusive'
  )
}
function ownedGrowth(
  subscription: Stripe.Subscription,
  owner: string,
  customer: string,
): boolean {
  return (
    subscription.metadata?.nexora_catalog === CATALOG &&
    subscription.metadata.nexora_owner === owner &&
    idOf(subscription.customer) === customer
  )
}
async function paidProof(
  owner: string,
  sub: Stripe.Subscription,
  stripe: Stripe,
): Promise<{ invoiceId: string; chargeId: string } | null> {
  const customer = customerFor(owner)!.customer_id
  const item = sub.items.data[0]
  if (
    !ownedGrowth(sub, owner, customer) ||
    !sub.livemode ||
    sub.collection_method !== 'charge_automatically' ||
    sub.status !== 'active' ||
    sub.items.has_more ||
    sub.items.data.length !== 1 ||
    item.quantity !== 1 ||
    !matchesPrice(item.price) ||
    sub.discounts?.length ||
    sub.trial_end ||
    sub.schedule ||
    !item.current_period_start ||
    !item.current_period_end ||
    item.current_period_end <= item.current_period_start
  )
    return null
  const checkout = getRecord<CheckoutProof>(
    owner,
    'growth_checkout',
    sub.metadata.nexora_intent || '',
  )
  if (
    !checkout?.verified ||
    checkout.owner !== owner ||
    checkout.catalog !== CATALOG
  )
    return null
  const session = await stripe.checkout.sessions.retrieve(checkout.sessionId)
  if (
    !session.livemode ||
    session.mode !== 'subscription' ||
    session.status !== 'complete' ||
    session.payment_status !== 'paid' ||
    session.consent?.terms_of_service !== 'accepted' ||
    session.client_reference_id !== owner ||
    idOf(session.customer) !== customer ||
    idOf(session.subscription) !== sub.id ||
    session.metadata?.nexora_catalog !== CATALOG ||
    session.metadata.nexora_owner !== owner ||
    session.metadata.nexora_intent !== sub.metadata.nexora_intent
  )
    return null
  const invoiceId = idOf(sub.latest_invoice)
  if (!invoiceId) return null
  const invoice = await stripe.invoices.retrieve(invoiceId)
  const line = invoice.lines.data[0]
  if (
    !invoice.livemode ||
    invoice.status !== 'paid' ||
    invoice.currency !== 'usd' ||
    invoice.amount_paid < 7900 ||
    invoice.amount_remaining !== 0 ||
    invoice.amount_due < 7900 ||
    invoice.discounts.length ||
    invoice.pre_payment_credit_notes_amount ||
    invoice.post_payment_credit_notes_amount ||
    idOf(invoice.customer) !== customer ||
    idOf(invoice.parent?.subscription_details?.subscription) !== sub.id ||
    !['subscription_create', 'subscription_cycle'].includes(
      invoice.billing_reason || '',
    ) ||
    invoice.lines.has_more ||
    invoice.lines.data.length !== 1 ||
    !line ||
    line.amount !== 7900 ||
    line.quantity !== 1 ||
    idOf(line.pricing?.price_details?.price) !== item.price.id ||
    line.parent?.subscription_item_details?.subscription_item !== item.id ||
    line.parent.subscription_item_details.proration ||
    line.period.start !== item.current_period_start ||
    line.period.end !== item.current_period_end
  )
    return null
  const payments = await stripe.invoicePayments.list({
    invoice: invoice.id,
    status: 'paid',
    limit: 100,
  })
  if (payments.has_more || payments.data.length !== 1) return null
  const payment = payments.data[0]
  if (
    !payment.livemode ||
    payment.status !== 'paid' ||
    payment.currency !== 'usd' ||
    (payment.amount_paid ?? 0) < 7900 ||
    idOf(payment.invoice) !== invoice.id ||
    payment.payment.type !== 'payment_intent'
  )
    return null
  const intentId = idOf(payment.payment.payment_intent)
  if (!intentId) return null
  const intent = await stripe.paymentIntents.retrieve(intentId)
  if (
    !intent.livemode ||
    intent.status !== 'succeeded' ||
    intent.currency !== 'usd' ||
    intent.amount_received < invoice.amount_paid ||
    idOf(intent.customer) !== customer
  )
    return null
  const chargeId = idOf(intent.latest_charge)
  if (!chargeId) return null
  const charge = await stripe.charges.retrieve(chargeId)
  if (
    !charge.livemode ||
    !charge.paid ||
    !charge.captured ||
    charge.status !== 'succeeded' ||
    charge.currency !== 'usd' ||
    charge.amount < invoice.amount_paid ||
    charge.refunded ||
    charge.amount_refunded > 0 ||
    charge.disputed ||
    idOf(charge.customer) !== customer ||
    idOf(charge.payment_intent) !== intent.id ||
    getRecord(owner, 'growth_refund', charge.id)
  )
    return null
  return { invoiceId: invoice.id, chargeId: charge.id }
}

/** Always retrieve current provider state; never apply stale webhook subscription payloads. */
export async function syncBilling(
  owner: string,
  providedStripe?: Stripe,
): Promise<void> {
  const row = customerFor(owner)
  if (!row) return
  const revision = transaction(() => {
    database()
      .prepare(
        'UPDATE billing_customers SET revision=revision+1 WHERE owner_id=?',
      )
      .run(owner)
    const previous = getRecord<Reconciliation>(
      owner,
      'billing_reconciliation',
      'current',
    )
    saveRecord(owner, 'billing_reconciliation', 'current', {
      ...previous,
      resolved: false,
    })
    return customerFor(owner)!.revision
  })
  const stripe = providedStripe ?? stripeClient()
  const subscriptions = await stripe.subscriptions.list({
    customer: row.customer_id,
    status: 'all',
    limit: 100,
  })
  if (
    subscriptions.has_more ||
    subscriptions.data.some((sub) => idOf(sub.customer) !== row.customer_id)
  )
    throw new HttpError(
      503,
      'BILLING_REVIEW_REQUIRED',
      'Billing requires an operator reconciliation. Existing subscriptions have not been changed.',
    )
  const unresolved = subscriptions.data.filter((sub) => !terminal(sub.status))
  const growth = unresolved.filter((sub) =>
    ownedGrowth(sub, owner, row.customer_id),
  )
  const sub =
    growth.length === 1 && unresolved.length === 1
      ? await stripe.subscriptions.retrieve(growth[0].id)
      : null
  const proof = sub ? await paidProof(owner, sub, stripe) : null
  const item = sub?.items.data[0]
  const state: GrowthState = {
    active: Boolean(proof),
    status:
      sub?.status || (unresolved.length ? 'migration_review_required' : 'free'),
    subscriptionId: sub?.id || '',
    invoiceId: proof?.invoiceId || '',
    chargeId: proof?.chargeId || '',
    periodStart: item?.current_period_start
      ? new Date(item.current_period_start * 1000).toISOString()
      : '',
    periodEnd: item?.current_period_end
      ? new Date(item.current_period_end * 1000).toISOString()
      : '',
    cancelAtPeriodEnd: sub?.cancel_at_period_end ?? false,
    checkedAt: Date.now(),
  }
  transaction(() => {
    if (
      customerFor(owner)!.revision !== revision ||
      customerFor(owner)!.applied_revision > revision
    )
      return
    saveRecord(owner, 'growth_billing', 'current', state)
    if (state.invoiceId)
      saveRecord(owner, 'growth_billing_history', state.invoiceId, state)
    saveRecord(owner, 'billing_reconciliation', 'current', {
      checkedAt: Date.now(),
      resolved: true,
      legacy: unresolved.some(
        (sub) => !ownedGrowth(sub, owner, row.customer_id),
      ),
      subscriptions: subscriptions.data.map((sub) => ({
        id: sub.id,
        status: sub.status,
        legacy: !ownedGrowth(sub, owner, row.customer_id),
      })),
    } satisfies Reconciliation)
    database()
      .prepare(
        'UPDATE billing_customers SET applied_revision=? WHERE owner_id=?',
      )
      .run(revision, owner)
  })
}

export async function createCheckout(
  user: SessionUser,
  raw: unknown,
  providedStripe?: Stripe,
): Promise<string> {
  requireEmptyBillingInput(raw)
  if (!paidCheckoutAvailable())
    throw new HttpError(
      503,
      'BILLING_UNAVAILABLE',
      'Growth checkout is not available. You have not been charged.',
    )
  if (!getRecord(user.id, 'email_verified', 'current'))
    throw new HttpError(
      403,
      'EMAIL_VERIFICATION_REQUIRED',
      'Verify your email before subscribing.',
    )
  return withBillingLock(user.id, async () => {
    if (hasUnresolvedLegacyObligations(user.id))
      throw new HttpError(
        409,
        'BILLING_REVIEW_REQUIRED',
        'A historical entitlement or job must be reconciled before new purchases. Nothing was charged.',
      )
    const stripe = providedStripe ?? stripeClient()
    const price = await stripe.prices.retrieve(priceId())
    if (!matchesPrice(price))
      throw new HttpError(
        503,
        'BILLING_CATALOG_MISMATCH',
        'The provider price does not match USD 79 monthly. You have not been charged.',
      )
    let row = customerFor(user.id)
    if (!row) {
      if (getRecord<{ id?: string }>(user.id, 'billing', 'current')?.id)
        throw new HttpError(
          409,
          'BILLING_REVIEW_REQUIRED',
          'Your historical subscription needs reconciliation before a new checkout.',
        )
      const customer = await stripe.customers.create(
        { email: user.email, metadata: { nexora_owner: user.id } },
        { idempotencyKey: `nexora-customer-${user.id}` },
      )
      transaction(() =>
        database()
          .prepare(
            'INSERT OR IGNORE INTO billing_customers(owner_id,customer_id) VALUES(?,?)',
          )
          .run(user.id, customer.id),
      )
      row = customerFor(user.id)!
    }
    const existing = await stripe.subscriptions.list({
      customer: row.customer_id,
      status: 'all',
      limit: 100,
    })
    if (
      existing.has_more ||
      existing.data.some(
        (sub) =>
          !terminal(sub.status) || idOf(sub.customer) !== row!.customer_id,
      )
    )
      throw new HttpError(
        409,
        'SUBSCRIPTION_EXISTS',
        'An existing subscription or payment requires reconciliation. Open Manage billing; no subscription was converted or canceled.',
      )
    const intent = checkoutIntent(user.id, CATALOG)
    const metadata = {
      nexora_owner: user.id,
      nexora_catalog: CATALOG,
      nexora_intent: intent.key,
    }
    const session = await stripe.checkout.sessions.create(
      {
        customer: row.customer_id,
        mode: 'subscription',
        client_reference_id: user.id,
        line_items: [{ price: price.id, quantity: 1 }],
        automatic_tax: { enabled: true },
        billing_address_collection: 'required',
        customer_update: { address: 'auto', name: 'auto' },
        tax_id_collection: { enabled: true },
        consent_collection: { terms_of_service: 'required' },
        payment_method_collection: 'always',
        allow_promotion_codes: false,
        metadata,
        subscription_data: { metadata },
        success_url: `${billingOrigin()}/workspace?billing=return#billing`,
        cancel_url: `${billingOrigin()}/workspace?billing=canceled#billing`,
        expires_at: intent.expires / 1000,
        custom_text: {
          submit: {
            message:
              'Growth Operator renews at USD $79/month before applicable tax until canceled. Includes 2 packages with up to 6 designs each, 12 designs total per monthly paid period. No trial or overage charges. Cancel renewal through Manage billing.',
          },
        },
      },
      { idempotencyKey: `nexora-growth-checkout-${intent.key}` },
    )
    if (!session.url || !session.id)
      throw new HttpError(
        502,
        'BILLING_UNAVAILABLE',
        'Checkout could not be opened. Refresh billing before retrying.',
      )
    saveRecord(user.id, 'growth_checkout', intent.key, {
      sessionId: session.id,
      owner: user.id,
      verified: true,
      catalog: CATALOG,
    } satisfies CheckoutProof)
    return session.url
  })
}
/** Legacy portal access is intentionally independent of new-sales/AI readiness. */
export async function createPortal(
  owner: string,
  providedStripe?: Stripe,
): Promise<string> {
  if (!portalAvailable(owner))
    throw new HttpError(
      503,
      'BILLING_PORTAL_UNAVAILABLE',
      'Manage billing is not configured for this account. Contact support for reconciliation; your subscription has not been changed.',
    )
  const session = await (
    providedStripe ?? stripeClient()
  ).billingPortal.sessions.create({
    customer: customerFor(owner)!.customer_id,
    configuration: process.env.STRIPE_PORTAL_CONFIGURATION!.trim(),
    return_url: `${billingOrigin()}/workspace?billing=return#billing`,
  })
  if (!session.url)
    throw new HttpError(
      502,
      'BILLING_PORTAL_UNAVAILABLE',
      'Manage billing could not be opened. Contact support.',
    )
  return session.url
}
export async function handleBillingWebhook(
  body: string,
  signature: string,
  providedStripe?: Stripe,
): Promise<void> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!secret)
    throw new HttpError(
      503,
      'BILLING_UNAVAILABLE',
      'Billing webhook is not configured.',
    )
  const stripe = providedStripe ?? stripeClient()
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret, 300)
  } catch {
    throw new HttpError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature.')
  }
  if (
    event.livemode !==
    /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY?.trim() || '')
  )
    throw new HttpError(
      400,
      'BILLING_MODE_MISMATCH',
      'Webhook mode does not match the configured account.',
    )
  if (
    database().prepare('SELECT 1 FROM billing_events WHERE id=?').get(event.id)
  )
    return
  const relevant =
    event.type.startsWith('customer.subscription.') ||
    event.type.startsWith('invoice.') ||
    event.type.startsWith('checkout.session.') ||
    event.type.startsWith('charge.') ||
    event.type.startsWith('refund.') ||
    event.type.startsWith('credit_note.')
  if (relevant) {
    const object = event.data.object as unknown as {
      customer?: string | { id: string } | null
      charge?: string | { id: string }
      id: string
      amount_refunded?: number
      refunded?: boolean
      disputed?: boolean
    }
    let customer = idOf(object.customer)
    let charge: Stripe.Charge | null = null
    if (!customer && object.charge) {
      charge = await stripe.charges.retrieve(idOf(object.charge)!)
      customer = idOf(charge.customer)
    }
    const row = customer
      ? (database()
          .prepare('SELECT owner_id FROM billing_customers WHERE customer_id=?')
          .get(customer) as { owner_id: string } | undefined)
      : undefined
    if (row) {
      if (
        event.type === 'charge.refunded' ||
        event.type.startsWith('charge.dispute.') ||
        event.type.startsWith('refund.')
      ) {
        const chargeId = charge?.id || idOf(object.charge) || object.id
        saveRecord(row.owner_id, 'growth_refund', chargeId, {
          eventId: event.id,
          reason: event.type,
          recordedAt: new Date().toISOString(),
        })
      }
      await syncBilling(row.owner_id, stripe)
      if (
        event.type === 'checkout.session.completed' ||
        event.type === 'checkout.session.expired' ||
        event.type === 'checkout.session.async_payment_succeeded'
      ) {
        const session = await stripe.checkout.sessions.retrieve(object.id)
        if (
          idOf(session.customer) === customer &&
          session.metadata?.nexora_owner === row.owner_id &&
          session.metadata.nexora_catalog === CATALOG &&
          session.metadata.nexora_intent &&
          ['complete', 'expired'].includes(session.status || '')
        ) {
          database()
            .prepare(
              'UPDATE billing_customers SET checkout_key=NULL,checkout_plan=NULL,checkout_expires=NULL WHERE owner_id=? AND checkout_key=?',
            )
            .run(row.owner_id, session.metadata.nexora_intent)
        }
      }
    }
  }
  database()
    .prepare(
      'INSERT OR IGNORE INTO billing_events(id,processed_at) VALUES(?,?)',
    )
    .run(event.id, new Date().toISOString())
}
