import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  closeDatabases,
  database,
  getRecord,
  saveRecord,
  transaction,
} from '@/lib/server/database'
import { HttpError } from '@/lib/server/errors'
import sharp from 'sharp'
import { type Brief, type Profile } from './domain'
import { growthCommand, growthExport, growthWorkspace } from './service'
import { GET, POST } from '@/app/api/growth/route'
import { GET as EXPORT } from '@/app/api/growth/[id]/export/route'

const mocks = vi.hoisted(() => ({ generate: vi.fn(), photo: vi.fn() }))
vi.mock('@/lib/server/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/server/provider')>()
  return { ...actual, generateFromProvider: mocks.generate }
})
vi.mock('./photo', () => ({ resolveCampaignPhoto: mocks.photo }))
vi.mock('@/lib/server/billing', async () => {
  const records = await import('@/lib/server/database')
  return {
    growthEntitlement: (owner: string) =>
      records.getRecord(owner, 'runtime_test_entitlement', 'current') ?? {
        active: false,
        periodStart: '',
        periodEnd: '',
      },
    paidCheckoutAvailable: () => false,
  }
})
const profile: Profile = {
  businessName: 'Test Store',
  offerName: 'Coffee',
  audience: 'Local customers',
  brandVoice: 'Calm',
  confirmedFacts: ['Roasted locally'],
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
  designCount: 6,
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
function seed(owner = 'owner-one', period = 0) {
  database()
    .prepare(
      'INSERT OR IGNORE INTO users(id,email,password_hash,locale,created_at) VALUES(?,?,?,?,?)',
    )
    .run(
      owner,
      `${owner}@example.test`,
      'unused',
      'en-US',
      new Date().toISOString(),
    )
  saveRecord(owner, 'runtime_test_entitlement', 'current', {
    active: true,
    periodStart: new Date(Date.now() - 86400000 - period).toISOString(),
    periodEnd: new Date(Date.now() + 86400000 + period).toISOString(),
    packagesLimit: 2,
    designsLimit: 12,
    assetsPerPackage: 6,
  })
}
function create(key = 'request_0001', designCount = 6, owner = 'owner-one') {
  return growthCommand(owner, {
    action: 'create',
    brief: { ...brief, designCount },
    profileVersion: 1,
    idempotencyKey: key,
  })
}
async function setup(owner = 'owner-one') {
  seed(owner)
  await growthCommand(owner, { action: 'profile', profile, version: 0 })
}
function request(
  method = 'GET',
  body?: unknown,
  owner = 'owner-one',
  origin = 'https://app.example.test',
) {
  const token = 'a'.repeat(64)
  database()
    .prepare(
      'INSERT OR REPLACE INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',
    )
    .run(
      createHash('sha256').update(token).digest('hex'),
      owner,
      new Date(Date.now() + 60000).toISOString(),
    )
  return new Request('https://app.example.test/api/growth', {
    method,
    headers: {
      cookie: `nexora_session=${token}`,
      origin,
      'content-type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'growth-runtime-'))
  vi.stubEnv('NEXORA_DB_PATH', join(dir, 'runtime.sqlite'))
  vi.stubEnv('APP_ORIGIN', 'https://app.example.test')
  vi.stubEnv('AI_PROVIDER', 'openai')
  vi.stubEnv('AI_API_KEY', 'offline-unit-test-key')
  vi.stubEnv('AI_MODEL', 'offline-test-model')
  vi.stubEnv('GROWTH_INPUT_KRW_PER_MILLION_TOKENS', '1000')
  vi.stubEnv('GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS', '2000')
  vi.stubEnv('GROWTH_MAX_CALL_KRW', '100')
  vi.stubEnv('GROWTH_PERIOD_BUDGET_KRW', '1000')
  vi.stubEnv('GROWTH_GENERATION_PAUSED', 'false')
  vi.stubEnv('AI_BASE_URL', '')
  mocks.generate.mockReset()
  mocks.photo.mockReset()
  mocks.generate.mockImplementation(
    async (payload: Record<string, unknown>) => {
      // A fresh write transaction proves no SQLite transaction surrounds provider I/O.
      transaction(() =>
        saveRecord('owner-one', 'runtime_test_probe', 'current', true),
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

describe('Growth runtime integration', () => {
  it('reserves 2 campaigns and 12 total designs per paid period with no invented costs or invoiced charges', async () => {
    await setup()
    const first = await create()
    await create('request_0002')
    expect(first.campaign?.draft?.warnings.join(' ')).toContain('shippingCents')
    const workspace = growthWorkspace('owner-one')
    expect(workspace.quota).toMatchObject({ campaignsUsed: 2, designsUsed: 12 })
    expect(workspace.runtime).toMatchObject({
      billedKrw: null,
      tokenEstimatedCostKrw: 2,
      unknownBills: 0,
    })
    expect(workspace.runtime.reservedKrw).toBeGreaterThan(2)
    await expect(create('request_0003')).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    })
    expect(mocks.generate).toHaveBeenCalledTimes(2)
  })
  it('deduplicates concurrent identical requests and does not replay after completion or outage', async () => {
    await setup()
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    const implementation = mocks.generate.getMockImplementation()!
    mocks.generate.mockImplementation(async (...args) => {
      await wait
      return implementation(...args)
    })
    const pending = create()
    const duplicate = await create()
    expect(duplicate.campaign?.status).toBe('running')
    await expect(create('request_0002')).rejects.toMatchObject({
      code: 'GENERATION_RUNNING',
    })
    release()
    const complete = await pending
    vi.stubEnv('GROWTH_GENERATION_PAUSED', 'true')
    expect((await create()).campaign?.id).toBe(complete.campaign?.id)
    expect(mocks.generate).toHaveBeenCalledTimes(1)
    await expect(create('request_0001', 5)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
    })
  })
  it('keeps failed reservations, unknown costs, and safely resumes after process/database reopen', async () => {
    await setup()
    mocks.generate.mockRejectedValue(
      new HttpError(502, 'PROVIDER_FAILED', 'private raw error'),
    )
    const failed = await create()
    expect(failed.campaign?.status).toBe('failed')
    expect(failed.workspace.runtime).toMatchObject({
      unknownBills: 1,
      billedKrw: null,
      lifetimeFailures: 1,
    })
    closeDatabases()
    expect((await create()).campaign?.status).toBe('failed')
    expect(mocks.generate).toHaveBeenCalledTimes(1)
    expect(growthWorkspace('owner-one').quota.campaignsUsed).toBe(1)
    expect(growthWorkspace('owner-one').runtime.reservedKrw).toBeGreaterThan(0)
  })
  it('recovers crashed attempts without replay and rejects late worker resurrection', async () => {
    await setup()
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
        release = resolve
      }),
      implementation = mocks.generate.getMockImplementation()!
    mocks.generate.mockImplementation(async (...args) => {
      await wait
      return implementation(...args)
    })
    const pending = create()
    const attempt = getRecord<Record<string, unknown>>(
      'owner-one',
      'growth_attempt',
      'request_0001',
    )!
    saveRecord('owner-one', 'growth_attempt', 'request_0001', {
      ...attempt,
      createdAt: new Date(Date.now() - 6 * 60000).toISOString(),
    })
    expect(growthWorkspace('owner-one').campaigns[0].errorCode).toBe(
      'GENERATION_INTERRUPTED',
    )
    release()
    expect((await pending).campaign?.status).toBe('failed')
    expect((await create()).campaign?.status).toBe('failed')
    expect(mocks.generate).toHaveBeenCalledTimes(1)
  })
  it('isolates owners, keys, approvals, outcomes, and exports', async () => {
    await setup()
    await setup('owner-two')
    const first = (await create()).campaign!
    await expect(
      growthCommand('owner-two', {
        action: 'approve',
        id: first.id,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_NOT_FOUND' })
    expect(() => growthExport('owner-two', first.id, 1)).toThrow()
    expect(growthWorkspace('owner-two').campaigns).toHaveLength(0)
    await create('request_0001', 6, 'owner-two')
    expect(mocks.generate).toHaveBeenCalledTimes(2)
    expect(growthWorkspace('owner-two').quota.campaignsUsed).toBe(1)
  })
  it('enforces exact approval, stale versions, profile changes, and revision reapproval', async () => {
    await setup()
    const first = (await create('request_0001', 3)).campaign!
    expect(() => growthExport('owner-one', first.id, 1)).toThrow()
    await growthCommand('owner-one', {
      action: 'approve',
      id: first.id,
      version: 1,
    })
    expect(growthExport('owner-one', first.id, 1).filename).toMatch(/\.html$/)
    await growthCommand('owner-one', {
      action: 'outcome',
      id: first.id,
      version: 1,
      outcome,
    })
    const revised = await growthCommand('owner-one', {
      action: 'revise',
      id: first.id,
      version: 1,
      profileVersion: 1,
      brief: { ...brief, designCount: 3, discountPercent: 5 },
      idempotencyKey: 'revision_0001',
    })
    expect(revised.campaign).toMatchObject({
      version: 2,
      approvedVersion: null,
      outcome: null,
    })
    await expect(
      growthCommand('owner-one', {
        action: 'approve',
        id: first.id,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' })
    expect(() => growthExport('owner-one', first.id, 2)).toThrow()
    await growthCommand('owner-one', {
      action: 'profile',
      profile: { ...profile, offerName: 'New coffee' },
      version: 1,
    })
    await expect(
      growthCommand('owner-one', {
        action: 'approve',
        id: first.id,
        version: 2,
      }),
    ).rejects.toMatchObject({ code: 'PROFILE_CHANGED' })
  })
  it('carries safe confirmed outcome and decisions forward but not private arbitrary notes', async () => {
    await setup()
    const first = (await create()).campaign!
    await growthCommand('owner-one', {
      action: 'approve',
      id: first.id,
      version: 1,
    })
    const command = {
      action: 'outcome',
      id: first.id,
      version: 1,
    }
    await expect(
      growthCommand('owner-one', {
        ...command,
        outcome: { ...outcome, used: null, source: ['store'] },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    const saved = await growthCommand('owner-one', {
      ...command,
      outcome: { ...outcome, used: null, source: 'store' },
    })
    expect(saved.campaign?.outcome).toMatchObject({ used: null, source: 'store' })
    const second = (await create('request_0002')).campaign!
    expect(second.priorOutcome).toMatchObject({ orders: 3, used: null, source: 'store' })
    const payload = mocks.generate.mock.calls.at(-1)![0]
    expect(JSON.stringify(payload)).not.toContain(outcome.notes)
    expect(JSON.parse(payload.input).priorOutcome).toMatchObject({
      used: null,
      source: 'store',
      decisions: ['reduce_discount'],
    })
  })
  it('fails closed before calls for inactive access, missing config, hard call/period cap, and test bypass', async () => {
    await setup()
    saveRecord('owner-one', 'runtime_test_entitlement', 'current', {
      active: false,
      periodStart: '',
      periodEnd: '',
    })
    vi.stubEnv('NEXORA_TEST_MODE', 'true')
    await expect(create()).rejects.toMatchObject({
      code: 'PAID_PERIOD_REQUIRED',
    })
    seed()
    vi.stubEnv('GROWTH_MAX_CALL_KRW', '1')
    await expect(create()).rejects.toMatchObject({
      code: 'COST_BUDGET_EXCEEDED',
    })
    vi.stubEnv('GROWTH_MAX_CALL_KRW', '100')
    vi.stubEnv('GROWTH_PERIOD_BUDGET_KRW', '1')
    await expect(create()).rejects.toMatchObject({
      code: 'COST_BUDGET_EXCEEDED',
    })
    vi.stubEnv('GROWTH_PERIOD_BUDGET_KRW', '1000')
    vi.stubEnv('AI_API_KEY', '')
    await expect(create()).rejects.toMatchObject({
      code: 'RUNTIME_CONFIGURATION',
    })
    expect(mocks.generate).not.toHaveBeenCalled()
    expect(growthWorkspace('owner-one').quota.campaignsUsed).toBe(0)
  })
  it('never resets old reservations on refresh and scopes new allowance to exact paid period', async () => {
    await setup()
    await create()
    await create('request_0002')
    expect(growthWorkspace('owner-one').quota.designsUsed).toBe(12)
    seed('owner-one', 60000)
    expect(growthWorkspace('owner-one').quota.designsUsed).toBe(0)
    await create('request_0003')
    expect(growthWorkspace('owner-one').quota.designsUsed).toBe(6)
    expect((await create()).campaign?.id).toBe(
      growthWorkspace('owner-one').campaigns[0].id,
    )
  })
  it('rejects unknown client fields and invalid outcome dates/decisions', async () => {
    await setup()
    await expect(
      growthCommand('owner-one', {
        action: 'create',
        brief,
        profileVersion: 1,
        idempotencyKey: 'request_0001',
        paid: true,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    const campaign = (await create()).campaign!
    await growthCommand('owner-one', {
      action: 'approve',
      id: campaign.id,
      version: 1,
    })
    await expect(
      growthCommand('owner-one', {
        action: 'outcome',
        id: campaign.id,
        version: 1,
        outcome: { ...outcome, measurementEnd: '2026-02-31' },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(
      growthCommand('owner-one', {
        action: 'outcome',
        id: campaign.id,
        version: 1,
        outcome: { ...outcome, decisions: ['send secrets'] },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
  it('protects routes with auth/origin checks and serves exact approved UTF-8 bytes no-store', async () => {
    await setup()
    expect(
      (await GET(new Request('https://app.example.test/api/growth'))).status,
    ).toBe(401)
    expect(
      (
        await POST(
          request(
            'POST',
            { action: 'profile', profile, version: 1 },
            'owner-one',
            'https://evil.test',
          ),
        )
      ).status,
    ).toBe(403)
    const response = await POST(
      request('POST', {
        action: 'create',
        brief,
        profileVersion: 1,
        idempotencyKey: 'request_0001',
      }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const campaign = (await response.json()).campaign
    await growthCommand('owner-one', {
      action: 'approve',
      id: campaign.id,
      version: 1,
    })
    const authenticated = request()
    const download = await EXPORT(
      new Request(
        `https://app.example.test/api/growth/${campaign.id}/export?version=1`,
        { headers: authenticated.headers },
      ),
      { params: Promise.resolve({ id: campaign.id }) },
    )
    const bytes = Buffer.from(await download.arrayBuffer())
    expect(download.status).toBe(200)
    expect(download.headers.get('x-package-sha256')).toBe(
      createHash('sha256').update(bytes).digest('hex'),
    )
    expect(download.headers.get('cache-control')).toContain('no-store')
    expect(download.headers.get('content-disposition')).toContain('attachment')
    expect(download.headers.get('content-security-policy')).toContain(
      "connect-src 'none'",
    )
  })
  it('caps failed attempts across renewed paid periods without deleting historical debt', async () => {
    await setup()
    for (let i = 0; i < 20; i++)
      saveRecord('owner-one', 'growth_attempt', `old_failure_${i}`, {
        id: `old_failure_${i}`,
        campaignId: 'old_campaign',
        status: 'failed',
        periodStart: '2020-01-01',
        periodEnd: '2020-02-01',
        creates: 1,
        designs: 6,
        estimateKrw: 50,
        billedKrw: null,
        tokenEstimatedCostKrw: null,
        usage: null,
        createdAt: '2020-01-01',
        completedAt: '2020-01-01',
      })
    await expect(create()).rejects.toMatchObject({ code: 'FAILURE_LIMIT' })
    expect(growthWorkspace('owner-one').runtime.lifetimeFailures).toBe(20)
    expect(mocks.generate).not.toHaveBeenCalled()
  })
  it('validates photo ownership outside transactions and keeps provider prompts free of photo bytes', async () => {
    seed()
    const jpeg = await sharp({
      create: { width: 2, height: 2, channels: 3, background: '#336699' },
    })
      .jpeg()
      .toBuffer()
    const photo = {
      id: 'photo_000001',
      dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      checksum: createHash('sha256').update(jpeg).digest('hex'),
      width: 2,
      height: 2,
      mimeType: 'image/jpeg',
      bytes: jpeg.length,
    }
    mocks.photo.mockImplementation(async () => {
      transaction(() =>
        saveRecord('owner-one', 'runtime_test_probe', 'photo', true),
      )
      return photo
    })
    await growthCommand('owner-one', {
      action: 'profile',
      profile,
      version: 0,
      photoId: photo.id,
    })
    const campaign = (await create()).campaign!
    expect(campaign.photoChecksum).toBe(photo.checksum)
    expect(JSON.stringify(mocks.generate.mock.calls[0][0])).not.toContain(
      'base64',
    )
    await growthCommand('owner-one', {
      action: 'profile',
      profile,
      version: 1,
      photoId: null,
    })
    const revision = await growthCommand('owner-one', {
      action: 'revise',
      id: campaign.id,
      version: 1,
      profileVersion: 2,
      brief,
      idempotencyKey: 'remove_photo_001',
    })
    expect(revision.campaign).toMatchObject({
      status: 'draft',
      photoChecksum: null,
    })
    expect(revision.campaign?.draft?.photo).toBeUndefined()
    mocks.photo.mockRejectedValue(
      new HttpError(404, 'PHOTO_NOT_FOUND', 'Unavailable'),
    )
    await expect(
      growthCommand('owner-one', {
        action: 'profile',
        profile,
        version: 2,
        photoId: 'foreign_photo',
      }),
    ).rejects.toMatchObject({ code: 'PHOTO_NOT_FOUND' })
    expect(growthWorkspace('owner-one').profile?.version).toBe(2)
  })
})
