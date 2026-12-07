import type { TokenUsage } from '../server/provider'

export type Channel = 'ad' | 'social' | 'email'
export interface Profile {
  businessName: string
  offerName: string
  audience: string
  brandVoice: string
  confirmedFacts: string[]
  priceCents: number
  unitCostCents: number | null
  shippingCents: number | null
  feesCents: number | null
  adCostCents: number | null
}
export interface Brief {
  goal: string
  channels: Channel[]
  discountPercent: number
  designCount: number
}
export class DomainError extends Error {
  readonly status = 400
  usage?: TokenUsage
  constructor(
    public code: string,
    message: string,
  ) {
    super(message)
    this.name = 'DomainError'
  }
}
export function fail(message: string, code = 'INVALID_INPUT'): never {
  throw new DomainError(code, message)
}
export function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    fail('Expected an object.')
  const obj = raw as Record<string, unknown>
  if (Object.keys(obj).some((key) => !keys.includes(key)))
    fail('Unexpected fields are not allowed.')
  return obj
}
export function text(raw: unknown, label: string, max: number): string {
  if (
    typeof raw !== 'string' ||
    !raw.trim() ||
    raw.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)
  )
    fail(`Enter a valid ${label} (up to ${max} characters).`)
  return raw.trim()
}
function cents(raw: unknown, label: string, nullable: boolean): number | null {
  if (nullable && raw === null) return null
  if (
    typeof raw !== 'number' ||
    !Number.isSafeInteger(raw) ||
    raw < (nullable ? 0 : 1) ||
    raw > 100_000_000
  )
    fail(
      `Enter ${label} as whole nonnegative cents, or null for unknown costs.`,
    )
  return raw
}
const profileKeys = [
  'businessName',
  'offerName',
  'audience',
  'brandVoice',
  'confirmedFacts',
  'priceCents',
  'unitCostCents',
  'shippingCents',
  'feesCents',
  'adCostCents',
]
export function parseProfile(raw: unknown): Profile {
  const r = object(raw, profileKeys)
  if (!Array.isArray(r.confirmedFacts) || r.confirmedFacts.length > 20)
    fail('Provide up to 20 confirmed facts.')
  return {
    businessName: text(r.businessName, 'business name', 120),
    offerName: text(r.offerName, 'offer name', 120),
    audience: text(r.audience, 'audience', 500),
    brandVoice: text(r.brandVoice, 'brand voice', 500),
    confirmedFacts: r.confirmedFacts.map((f) => text(f, 'confirmed fact', 500)),
    priceCents: cents(r.priceCents, 'price', false) as number,
    unitCostCents: cents(r.unitCostCents, 'unit cost', true),
    shippingCents: cents(r.shippingCents, 'shipping', true),
    feesCents: cents(r.feesCents, 'fees', true),
    adCostCents: cents(r.adCostCents, 'ad cost per order', true),
  }
}
const channels: Channel[] = ['ad', 'social', 'email']
export function parseBrief(raw: unknown): Brief {
  const r = object(raw, ['goal', 'channels', 'discountPercent', 'designCount'])
  if (
    !Array.isArray(r.channels) ||
    !r.channels.length ||
    r.channels.length > 3 ||
    r.channels.some((c) => !channels.includes(c)) ||
    new Set(r.channels).size !== r.channels.length
  )
    fail('Select one to three unique supported channels.')
  if (
    typeof r.discountPercent !== 'number' ||
    !Number.isFinite(r.discountPercent) ||
    r.discountPercent < 0 ||
    r.discountPercent > 100
  )
    fail('Discount must be between 0 and 100 percent.')
  if (
    typeof r.designCount !== 'number' ||
    !Number.isInteger(r.designCount) ||
    r.designCount < 1 ||
    r.designCount > 6
  )
    fail('Design count must be 1 to 6.')
  return {
    goal: text(r.goal, 'goal', 500),
    channels: [...r.channels] as Channel[],
    discountPercent: r.discountPercent,
    designCount: r.designCount,
  }
}
