import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeDatabases,
  database,
  getRecord,
  listRecords,
  saveRecord,
  transaction,
} from '@/lib/server/database'
import { HttpError } from '@/lib/server/errors'
import { type Brief, type Choice, type Profile } from './domain'
import {
  growthCommand,
  growthExport,
  growthWorkspace,
  type GrowthCampaign,
} from './service'

const mocks = vi.hoisted(() => ({ generate: vi.fn(), photo: vi.fn() }))
vi.mock('@/lib/server/provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/provider')>()),
  generateFromProvider: mocks.generate,
}))
vi.mock('./photo', () => ({ resolveCampaignPhoto: mocks.photo }))
vi.mock('@/lib/server/billing', async () => {
  const records = await import('@/lib/server/database')
  return {
    growthEntitlement: (owner: string) =>
      records.getRecord(owner, 'history_test_entitlement', 'current') ?? {
        active: false,
        periodStart: '',
        periodEnd: '',
      },
    paidCheckoutAvailable: () => false,
  }
})
const owner = 'history-owner'
const profile: Profile = {
  businessName: 'Test Store',
  offerName: 'Coffee',
  audience: 'Local customers',
  brandVoice: 'Calm',
  confirmedFacts: ['Roasted locally', 'Whole beans'],
  priceCents: 6000,
  unitCostCents: 2600,
  shippingCents: null,
  feesCents: 0,
  adCostCents: 1200,
}
const brief: Brief = {
  goal: 'Test an offer',
  channels: ['ad', 'social'],
  discountPercent: 10,
  designCount: 3,
}
const outcome = {
  used: true,
  measurementStart: '2026-11-01',
  measurementEnd: '2026-11-03',
  source: 'manual',
  orders: 3,
  revenueCents: 16200,
  spendCents: null,
  notes: 'PRIVATE NOTE MUST NOT REACH PROVIDER',
  decisions: ['reduce_discount'],
}
let dir: string
function seed(who = owner, shift = 0) {
  database()
    .prepare(
      'INSERT OR IGNORE INTO users(id,email,password_hash,locale,created_at) VALUES(?,?,?,?,?)',
    )
    .run(
      who,
      `${who}@example.test`,
      'unused',
      'en-US',
      new Date().toISOString(),
    )
  saveRecord(who, 'history_test_entitlement', 'current', {
    active: true,
    periodStart: new Date(Date.now() - 86400000 - shift).toISOString(),
    periodEnd: new Date(Date.now() + 86400000 + shift).toISOString(),
  })
}
async function setup() {
  seed()
  await growthCommand(owner, { action: 'profile', profile, version: 0 })
}
async function create(idempotencyKey = 'history_create_001') {
  return (
    await growthCommand(owner, {
      action: 'create',
      brief,
      profileVersion: 1,
      idempotencyKey,
    })
  ).campaign!
}
async function approve(campaign: GrowthCampaign) {
  return (
    await growthCommand(owner, {
      action: 'approve',
      id: campaign.id,
      version: campaign.version,
    })
  ).campaign!
}
function edit(
  campaign: GrowthCampaign,
  choices: unknown = campaign.draft!.choices,
) {
  return growthCommand(owner, {
    action: 'edit',
    id: campaign.id,
    version: campaign.version,
    choices,
  })
}
function revision(campaign: GrowthCampaign) {
  return getRecord<GrowthCampaign>(
    owner,
    'growth_revision',
    `${campaign.id}:${campaign.version}`,
  )
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'growth-history-'))
  vi.stubEnv('NEXORA_DB_PATH', join(dir, 'runtime.sqlite'))
  vi.stubEnv('AI_PROVIDER', 'openai')
  vi.stubEnv('AI_API_KEY', 'offline-unit-test-key')
  vi.stubEnv('AI_MODEL', 'offline-test-model')
  vi.stubEnv('GROWTH_INPUT_KRW_PER_MILLION_TOKENS', '1000')
  vi.stubEnv('GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS', '2000')
  vi.stubEnv('GROWTH_MAX_CALL_KRW', '100')
  vi.stubEnv('GROWTH_PERIOD_BUDGET_KRW', '1000')
  vi.stubEnv('GROWTH_GENERATION_PAUSED', 'false')
  vi.stubEnv('AI_BASE_URL', '')
  vi.stubEnv('AI_MAX_OUTPUT_TOKENS', '4000')
  mocks.generate.mockReset()
  mocks.photo.mockReset()
  mocks.generate.mockImplementation(
    async (payload: Record<string, unknown>) => {
      // A nested transaction would throw: the service must not hold a lock over I/O.
      transaction(() =>
        saveRecord(owner, 'history_test_probe', 'current', true),
      )
      const input = JSON.parse(payload.input as string)
      return {
        value: {
          choices: input.brief.channels.map((channel: string) => ({
            channel,
            factIndices: [0],
            headlineStyle: 'offer',
            cta: 'learn',
          })),
        },
        usage: { inputTokens: 100, outputTokens: 50, estimated: false },
      }
    },
  )
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

describe('Growth immutable history and local edits', () => {
  it('retains exact draft, profile, approval and private outcome when a paid revision fails', async () => {
    await setup()
    let first = await approve(await create())
    first = (
      await growthCommand(owner, {
        action: 'outcome',
        id: first.id,
        version: 1,
        outcome,
      })
    ).campaign!
    mocks.generate.mockRejectedValueOnce(
      new HttpError(502, 'PROVIDER_FAILED', 'private error'),
    )
    const failed = (
      await growthCommand(owner, {
        action: 'revise',
        id: first.id,
        version: 1,
        profileVersion: 1,
        brief,
        idempotencyKey: 'history_revise_001',
      })
    ).campaign!
    expect(failed).toMatchObject({
      version: 2,
      status: 'failed',
      approvedHash: null,
    })
    expect(revision(first)).toMatchObject(first)
    expect(revision(first)?.outcome?.notes).toBe(outcome.notes)
    closeDatabases()
    expect(revision(first)?.draft).toEqual(first.draft)
    expect(() => growthExport(owner, first.id, 1)).toThrow()
    expect(() => growthExport(owner, first.id, 2)).toThrow()
    seed('other-owner')
    expect(
      getRecord('other-owner', 'growth_revision', `${first.id}:1`),
    ).toBeNull()
    const next = await create('history_create_002')
    expect(next.priorOutcome).toEqual(outcome)
    const input = JSON.parse(mocks.generate.mock.calls.at(-1)![0].input)
    expect(input.priorOutcome).toMatchObject({ orders: outcome.orders })
    expect(input.priorOutcome).not.toHaveProperty('notes')
  })
  it('snapshots owner-confirmed profiles and invalidates old approvals without rewriting history', async () => {
    await setup()
    const first = await approve(await create())
    const oldProfile = getRecord(owner, 'growth_profile_revision', '1')
    expect(oldProfile).toMatchObject({
      version: 1,
      data: profile,
      source: 'owner-confirmed',
      recordedAt: expect.any(String),
    })
    await growthCommand(owner, {
      action: 'profile',
      profile: { ...profile, offerName: 'New coffee' },
      version: 1,
    })
    const archived = revision(first)
    expect(archived).toMatchObject(first)
    expect(getRecord(owner, 'growth_profile_revision', '1')).toEqual(oldProfile)
    expect(growthWorkspace(owner).campaigns[0]).toMatchObject({
      approvedHash: null,
      approvedBy: null,
      approvedAt: null,
    })
    await growthCommand(owner, { action: 'cancel', id: first.id, version: 1 })
    expect(revision(first)).toEqual(archived)
    expect(listRecords(owner, 'growth_revision').length).toBeGreaterThan(1)
    expect(() => growthExport(owner, first.id, 1)).toThrow()
  })
  it('writes only the first export receipt and preserves approval owner/time without assuming use', async () => {
    await setup()
    const first = await approve(await create())
    expect(first).toMatchObject({
      approvedBy: owner,
      approvedAt: expect.any(String),
    })
    const exported = growthExport(owner, first.id, 1)
    const receipt = getRecord(owner, 'growth_export_receipt', `${first.id}:1`)
    expect(receipt).toMatchObject({
      campaignId: first.id,
      version: 1,
      hash: exported.hash,
      approvedBy: owner,
      approvedAt: first.approvedAt,
      exportedAt: expect.any(String),
    })
    expect(receipt).not.toHaveProperty('used')
    expect(growthWorkspace(owner).campaigns[0].outcome).toBeNull()
    await approve(first)
    growthExport(owner, first.id, 1)
    expect(getRecord(owner, 'growth_export_receipt', `${first.id}:1`)).toEqual(
      receipt,
    )
    expect(growthWorkspace(owner).campaigns[0].approvedAt).toBe(
      first.approvedAt,
    )
    const edited = (await edit(first)).campaign!
    expect(() => growthExport(owner, first.id, 1)).toThrow()
    expect(() => growthExport(owner, first.id, edited.version)).toThrow()
  })
  it('edits locally with unavailable provider, unchanged quota, canonical choices and exact reapproval', async () => {
    await setup()
    const first = await approve(await create()),
      before = growthWorkspace(owner)
    vi.stubEnv('AI_API_KEY', '')
    vi.stubEnv('GROWTH_GENERATION_PAUSED', 'true')
    const choices: Choice[] = first.draft!.choices.map((choice) => ({
      ...choice,
      factIndices: [1],
      cta: 'shop',
      headlineStyle: 'brand',
    }))
    const next = (await edit(first, choices)).campaign!
    expect(next).toMatchObject({
      version: 2,
      status: 'draft',
      approvedHash: null,
      approvedBy: null,
      approvedAt: null,
      outcome: null,
    })
    expect(next.draft?.copy[0]).toMatchObject({
      headline: 'Test Store — Coffee',
      cta: 'Shop the offer',
      factIndices: [1],
    })
    expect(next.draft?.assets.length).toBe(first.draft?.assets.length)
    expect(revision(first)).toMatchObject(first)
    expect(growthWorkspace(owner).quota).toEqual(before.quota)
    expect(listRecords(owner, 'growth_attempt')).toHaveLength(1)
    expect(mocks.generate).toHaveBeenCalledTimes(1)
    await expect(edit(first)).rejects.toMatchObject({ code: 'STALE_VERSION' })
    await approve(next)
    expect(growthExport(owner, next.id, 2).hash).toBeTruthy()
  })
  it('rejects unknown fields, unsourced text, new channels, fact overflow and cross-owner edits', async () => {
    await setup()
    const first = await create(),
      choice = first.draft!.choices[0]
    for (const choices of [
      [],
      [{ ...choice, headline: 'unsourced' }, first.draft!.choices[1]],
      [{ ...choice, channel: 'email' }, first.draft!.choices[1]],
      [{ ...choice, factIndices: [99] }, first.draft!.choices[1]],
      [{ ...choice, factIndices: [0, 0] }, first.draft!.choices[1]],
    ]) {
      await expect(edit(first, choices)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
      })
    }
    await expect(
      growthCommand(owner, {
        action: 'edit',
        id: first.id,
        version: 1,
        choices: first.draft!.choices,
        brief: { ...brief, designCount: 6 },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    seed('other-owner')
    await expect(
      growthCommand('other-owner', {
        action: 'edit',
        id: first.id,
        version: 1,
        choices: first.draft!.choices,
      }),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_FOUND' })
    expect(growthWorkspace(owner).campaigns[0].version).toBe(1)
    expect(listRecords(owner, 'growth_revision')).toHaveLength(0)
  })
  it('requires active matching paid period, current profile and a completed draft for free edits', async () => {
    await setup()
    const first = await create()
    saveRecord(owner, 'history_test_entitlement', 'current', {
      active: false,
      periodStart: '',
      periodEnd: '',
    })
    await expect(edit(first)).rejects.toMatchObject({
      code: 'PAID_PERIOD_REQUIRED',
    })
    seed(owner, 60000)
    await expect(edit(first)).rejects.toMatchObject({
      code: 'PAID_PERIOD_REQUIRED',
    })
    saveRecord(owner, 'history_test_entitlement', 'current', {
      active: true,
      periodStart: first.periodStart,
      periodEnd: first.periodEnd,
    })
    await growthCommand(owner, { action: 'profile', profile, version: 1 })
    await expect(edit(first)).rejects.toMatchObject({ code: 'PROFILE_CHANGED' })
    expect(mocks.generate).toHaveBeenCalledTimes(1)
  })
  it('keeps overwritten manual measurements as immutable same-version history', async () => {
    await setup()
    const first = await approve(await create())
    await growthCommand(owner, {
      action: 'outcome',
      id: first.id,
      version: 1,
      outcome,
    })
    await growthCommand(owner, {
      action: 'outcome',
      id: first.id,
      version: 1,
      outcome: { ...outcome, orders: 7 },
    })
    expect(revision(first)?.outcome?.orders).toBe(3)
    await edit(first)
    expect(revision(first)?.outcome?.orders).toBe(3)
    expect(
      listRecords<GrowthCampaign>(owner, 'growth_revision').some(
        (record) => record.outcome?.orders === 7,
      ),
    ).toBe(true)
  })
  it('uses the latest observation across archived versions after later campaign changes', async () => {
    await setup()
    const first = await approve(await create())
    await growthCommand(owner, {
      action: 'outcome',
      id: first.id,
      version: first.version,
      outcome,
    })
    const second = await approve(await create('history_create_002'))
    for (const orders of [7, 9]) {
      await growthCommand(owner, {
        action: 'outcome',
        id: second.id,
        version: second.version,
        outcome: { ...outcome, orders },
      })
    }
    await edit(second)
    await growthCommand(owner, {
      action: 'cancel',
      id: first.id,
      version: first.version,
    })
    seed(owner, 60000)
    const third = await create('history_create_003')
    expect(third.priorOutcome?.orders).toBe(9)
    const input = JSON.parse(mocks.generate.mock.calls.at(-1)![0].input)
    expect(input.priorOutcome).toMatchObject({ orders: 9 })
    expect(input.priorOutcome).not.toHaveProperty('notes')
  })
  it('estimates exactly sanitized model-bound context, never long rendered content or private notes', async () => {
    await setup()
    const first = await approve(await create())
    await growthCommand(owner, {
      action: 'outcome',
      id: first.id,
      version: 1,
      outcome,
    })
    const nextProfile = {
      ...profile,
      confirmedFacts: ['Whole beans', 'Roasted locally'],
    }
    await growthCommand(owner, {
      action: 'profile',
      profile: nextProfile,
      version: 1,
    })
    vi.stubEnv('GROWTH_INPUT_KRW_PER_MILLION_TOKENS', '1000000')
    vi.stubEnv('GROWTH_MAX_CALL_KRW', '1000000')
    vi.stubEnv('GROWTH_PERIOD_BUDGET_KRW', '1000000')
    await growthCommand(owner, {
      action: 'revise',
      id: first.id,
      version: 1,
      profileVersion: 2,
      brief: { ...brief, channels: ['ad'] },
      idempotencyKey: 'history_estimate_001',
    })
    const payload = mocks.generate.mock.calls.at(-1)![0],
      input = JSON.parse(payload.input)
    expect(input.priorChoices).toEqual([
      { channel: 'ad', factIndices: [1], headlineStyle: 'offer', cta: 'learn' },
    ])
    expect(payload.input).not.toContain(outcome.notes)
    expect(payload.input).not.toContain('<svg')
    expect(payload.input).not.toContain('base64')
    const attempt = getRecord<Record<string, unknown>>(
      owner,
      'growth_attempt',
      'history_estimate_001',
    )!
    expect(attempt.estimateKrw).toBe(
      Buffer.byteLength(payload.input, 'utf8') + 16384 + 8,
    )
    expect(attempt).toMatchObject({
      provider: 'openai',
      modelId: 'offline-test-model',
      skillVersion: 'growth.campaign.v1/choices.v1',
      profileRecordedAt: expect.any(String),
      profileSource: 'owner-confirmed',
    })
    expect(JSON.stringify(attempt)).not.toContain('offline-unit-test-key')
  })
  it('retains history across profile changes during provider I/O and never exports stale approvals', async () => {
    await setup()
    const first = await approve(await create())
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
        release = resolve
      }),
      implementation = mocks.generate.getMockImplementation()!
    mocks.generate.mockImplementation(async (...args) => {
      await wait
      return implementation(...args)
    })
    const pending = growthCommand(owner, {
      action: 'revise',
      id: first.id,
      version: 1,
      profileVersion: 1,
      brief,
      idempotencyKey: 'history_concurrent_001',
    })
    await growthCommand(owner, {
      action: 'profile',
      profile: { ...profile, offerName: 'Different offer' },
      version: 1,
    })
    release()
    const next = (await pending).campaign!
    expect(revision(first)).toMatchObject(first)
    expect(next.profile.offerName).toBe(profile.offerName)
    await expect(approve(next)).rejects.toMatchObject({
      code: 'PROFILE_CHANGED',
    })
    expect(() => growthExport(owner, first.id, 1)).toThrow()
    expect(() => growthExport(owner, first.id, 2)).toThrow()
  })
})
