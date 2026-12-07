import { parseProfile, parseBrief, type Profile, type Brief } from './inputs'

export interface Economics {
  originalPriceCents: number
  discountedPriceCents: number
  discountCents: number
  knownCostCents: number
  missingCosts: string[]
  complete: boolean
  beforeDiscountContributionCents: number | null
  afterDiscountContributionCents: number | null
  beforeDiscountAfterAdCents: number | null
  afterDiscountAfterAdCents: number | null
  requiredVolumeLiftPercent: number | null
  breakEvenAdCostCents: number | null
  recommendation: string
  warnings: string[]
}
export function economics(profile: Profile, brief: Brief): Economics {
  const p = parseProfile(profile),
    b = parseBrief(brief)
  const costKeys = [
    'unitCostCents',
    'shippingCents',
    'feesCents',
    'adCostCents',
  ] as const
  const missingCosts = costKeys.filter((key) => p[key] === null)
  const knownCostCents =
    (p.unitCostCents ?? 0) + (p.shippingCents ?? 0) + (p.feesCents ?? 0)
  const productKnown = costKeys.slice(0, 3).every((key) => p[key] !== null)
  const discountedPriceCents = Math.round(
    (p.priceCents * (100 - b.discountPercent)) / 100,
  )
  const before = productKnown ? p.priceCents - knownCostCents : null
  const after = productKnown ? discountedPriceCents - knownCostCents : null
  const beforeAd =
    before !== null && p.adCostCents !== null ? before - p.adCostCents : null
  const afterAd =
    after !== null && p.adCostCents !== null ? after - p.adCostCents : null
  const lift =
    beforeAd !== null && beforeAd > 0 && afterAd !== null && afterAd > 0
      ? Math.round((beforeAd / afterAd - 1) * 10000) / 100
      : null
  const warnings = [
    'Estimates per order from your inputs; not actual provider charges or a sales guarantee.',
  ]
  if (missingCosts.length)
    warnings.push(
      `Unknown costs: ${missingCosts.join(', ')}. Profitability cannot be confirmed.`,
    )
  if (after !== null && after <= 0)
    warnings.push(
      'The discounted offer has no positive contribution before advertising.',
    )
  if (afterAd !== null && afterAd <= 0)
    warnings.push(
      'The discounted offer has no positive contribution after advertising; no finite sales lift repairs a nonpositive contribution.',
    )
  if (beforeAd !== null && beforeAd <= 0)
    warnings.push(
      'Baseline contribution after advertising is nonpositive; required volume lift is not meaningful.',
    )
  return {
    originalPriceCents: p.priceCents,
    discountedPriceCents,
    discountCents: p.priceCents - discountedPriceCents,
    knownCostCents,
    missingCosts,
    complete: !missingCosts.length,
    beforeDiscountContributionCents: before,
    afterDiscountContributionCents: after,
    beforeDiscountAfterAdCents: beforeAd,
    afterDiscountAfterAdCents: afterAd,
    requiredVolumeLiftPercent: lift,
    breakEvenAdCostCents: after === null ? null : Math.max(0, after),
    recommendation: missingCosts.length
      ? 'Complete missing costs before deciding.'
      : afterAd !== null && afterAd > 0
        ? 'Test a small campaign and measure actual results before scaling.'
        : 'Reduce the discount or costs before advertising.',
    warnings,
  }
}
