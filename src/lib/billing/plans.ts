/** Only the isolated Growth Operator offer is available for new checkout. */
export const GROWTH_PLAN = {
  id: 'growth-operator',
  name: 'Growth Operator',
  monthlyUsd: 79,
  amountCents: 7900,
  currency: 'usd',
  packages: 2,
  assetsPerPackage: 6,
  designsLimit: 12,
} as const
export type PaidPlanId = 'growth-operator'

/** Historical data shape only; not a purchasable catalog or Growth entitlement. */
export interface CreativeBillingSummary {
  plan: 'focus' | 'growth' | 'pro'
  status: string
  paid: boolean
  monthlyScenes: number
  monthlyUsd: number
  periodStart: string
  periodEnd: string
  cancelAtPeriodEnd: boolean
  canChange: boolean
  canCancel: boolean
  pending: { scenes: number; monthlyUsd: number; effectiveAt: string } | null
  oneTimeScenes: number
  longVideoSeconds: number
}
export interface GrowthEntitlement {
  active: boolean
  periodStart: string
  periodEnd: string
  packagesLimit: number
  assetsPerPackage: number
  designsLimit: number
  cancelAtPeriodEnd: boolean
  status: string
  reconciliationRequired: boolean
  portalAvailable: boolean
  legacySubscription: boolean
  migrationMessage: string | null
}
export interface BillingSummary extends GrowthEntitlement {
  plan: PaidPlanId | 'free'
  packagesUsed: number
  checkoutAvailable: boolean
  emailVerified: boolean
  creative?: CreativeBillingSummary | null
  creativeCheckoutAvailable?: false
}
