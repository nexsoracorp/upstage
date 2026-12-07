import type Stripe from 'stripe'
import type { SessionUser } from '@/lib/server/account-types'
import type { CreativeBillingSummary } from '@/lib/billing/plans'
import { getRecord } from './database'
import { HttpError } from './errors'

/** Compatibility tombstone. Historical records are read-only, never repriced or converted. */
export function creativeCheckoutAvailable(): false {
  return false
}
function retired(...historicalRequest: unknown[]): never {
  void historicalRequest
  throw new HttpError(
    410,
    'LEGACY_BILLING_RETIRED',
    'This legacy billing action is retired. Existing subscriptions and records have not been canceled or converted. Open Manage billing or contact support for reconciliation and migration review.',
  )
}
export async function createCreativeCheckout(
  user: SessionUser,
  raw: unknown,
): Promise<string> {
  return retired(user, raw)
}
export async function createMotionTopUp(
  user: SessionUser,
  raw: unknown,
): Promise<string> {
  return retired(user, raw)
}
export async function createLongVideoTopUp(
  user: SessionUser,
  raw: unknown,
): Promise<string> {
  return retired(user, raw)
}
export async function changeMonthlyScenes(
  owner: string,
  raw: unknown,
): Promise<{ effectiveAt: string }> {
  return retired(owner, raw)
}
export async function cancelCreativeRenewal(
  owner: string,
  raw: unknown,
): Promise<{ effectiveAt: string }> {
  return retired(owner, raw)
}
/** Data access only: this snapshot is not a Growth entitlement or proof of current payment. */
export async function readCreativeSubscription(
  owner: string,
  subscription: Stripe.Subscription,
  stripe: Stripe,
): Promise<CreativeBillingSummary | null> {
  void subscription
  void stripe
  const historical = getRecord<{ creative?: CreativeBillingSummary }>(
    owner,
    'billing',
    'current',
  )?.creative
  return historical
    ? { ...historical, canChange: false, canCancel: false }
    : null
}
