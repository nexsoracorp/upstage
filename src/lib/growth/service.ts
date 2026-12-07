import { runtimeConfig as config, type RuntimeConfig as Config } from './config'
import { randomUUID, createHash } from 'node:crypto'
import {
  getRecord,
  listRecords,
  saveRecord,
  transaction,
} from '@/lib/server/database'
import { growthEntitlement, paidCheckoutAvailable } from '@/lib/server/billing'
import { resolveCampaignPhoto, type SafePhoto } from './photo'
import { HttpError, objectInput } from '@/lib/server/errors'
import {
  buildDraft,
  economics,
  exportData,
  hashPackage,
  parseBrief,
  parseProfile,
  reviseDraft,
  validateDraft,
  type Choice,
  type Profile,
  type Brief,
  type Draft,
  type PriorOutcome,
  type TokenUsage,
} from './domain'

export type GrowthDecision = PriorOutcome['decisions'][number]
export interface GrowthOutcome extends PriorOutcome {
  notes: string
}
export interface GrowthProfile {
  version: number
  data: Profile
  photoId: string | null
  recordedAt?: string
  source?: 'owner-confirmed'
}
export interface GrowthCampaign {
  id: string
  version: number
  profileVersion: number
  profile: Profile
  brief: Brief
  draft: Draft | null
  status: 'running' | 'draft' | 'approved' | 'failed' | 'cancelled'
  approvedBy?: string | null
  approvedAt?: string | null
  profileRevision?: GrowthProfile
  approvedVersion: number | null
  approvedHash: string | null
  outcome: GrowthOutcome | null
  outcomeVersion: number | null
  createdAt: string
  updatedAt: string
  errorCode: string | null
  periodStart: string
  periodEnd: string
  attemptId: string
  photoId: string | null
  photoChecksum: string | null
  priorOutcome: GrowthOutcome | null
}
export type GrowthRequest =
  | {
      action: 'profile'
      profile: Profile
      version: number
      photoId?: string | null
    }
  | {
      action: 'create'
      brief: Brief
      idempotencyKey: string
      profileVersion: number
    }
  | {
      action: 'revise'
      id: string
      version: number
      profileVersion: number
      brief: Brief
      idempotencyKey: string
    }
  | { action: 'edit'; id: string; version: number; choices: Choice[] }
  | { action: 'approve' | 'cancel'; id: string; version: number }
  | { action: 'outcome'; id: string; version: number; outcome: GrowthOutcome }
interface Attempt {
  provider: string
  modelId: string
  skillVersion: string
  profileRecordedAt: string | null
  profileSource: 'owner-confirmed'
  id: string
  campaignId: string
  fingerprint: string
  periodStart: string
  periodEnd: string
  creates: number
  designs: number
  estimateKrw: number
  billedKrw: null
  tokenEstimatedCostKrw: number | null
  inputRate: number
  outputRate: number
  usage: TokenUsage | null
  status: 'running' | 'succeeded' | 'failed'
  createdAt: string
  completedAt: string | null
}
export interface GrowthWorkspace {
  profile: GrowthProfile | null
  campaigns: GrowthCampaign[]
  billing: ReturnType<typeof growthEntitlement> & { checkoutAvailable: boolean }
  audit: GrowthAudit[]
  quota: {
    campaignsUsed: number
    campaignsLimit: 2
    designsUsed: number
    designsLimit: 12
    maxDesignsPerCampaign: 6
  }
  runtime: {
    paused: boolean
    lastErrorCode: string | null
    tokenEstimatedCostKrw: number | null
    mode: 'provider'
    available: boolean
    estimateKrw: number | null
    maxEstimateKrw: number
    periodBudgetKrw: number
    reservedKrw: number
    billedKrw: number | null
    unknownBills: number
    attemptsUsed: number
    attemptsLimit: number
    lifetimeFailures: number
    failureLimit: number
  }
}
export interface GrowthAudit {
  id: string
  action: string
  campaignId: string | null
  version: number | null
  recordedAt: string
  code: string | null
}
function audit(
  owner: string,
  action: string,
  campaignId: string | null = null,
  version: number | null = null,
  code: string | null = null,
) {
  const record: GrowthAudit = {
    id: randomUUID(),
    action,
    campaignId,
    version,
    recordedAt: now(),
    code,
  }
  saveRecord(owner, 'growth_audit', record.id, record)
}
export interface GrowthResponse {
  workspace: GrowthWorkspace
  campaign: GrowthCampaign | null
}
const PROFILE = 'growth_profile',
  CAMPAIGN = 'growth_campaign',
  ATTEMPT = 'growth_attempt'
const SKILL_VERSION = 'growth.campaign.v1/choices.v1'
const ATTEMPTS_LIMIT = 12,
  FAILURE_LIMIT = 20,
  INTERRUPTED_MS = 5 * 60_000
const now = () => new Date().toISOString()
// Records are owner-scoped by the storage layer. Never replace an archived value.
// A content-addressed companion preserves later same-version state (e.g. outcomes)
// without mutating the original campaign/version snapshot.
function immutable(owner: string, kind: string, key: string, value: unknown) {
  if (!getRecord(owner, kind, key)) saveRecord(owner, kind, key, value)
}
function archive(owner: string, campaign: GrowthCampaign) {
  const key = `${campaign.id}:${campaign.version}`
  const revision = { ...campaign, ownerId: owner }
  const existing = getRecord(owner, 'growth_revision', key)
  if (!existing) immutable(owner, 'growth_revision', key, revision)
  else if (JSON.stringify(existing) !== JSON.stringify(revision))
    immutable(
      owner,
      'growth_revision',
      `${key}:${hashPackage(JSON.stringify(revision))}`,
      revision,
    )
}
function latestOutcomeCampaign(owner: string): GrowthCampaign | undefined {
  const campaigns = listRecords<GrowthCampaign>(owner, CAMPAIGN)
  // Later profile edits or cancellation can change updatedAt without a new observation.
  const latest = listRecords<GrowthAudit>(owner, 'growth_audit').findLast(
    (event) =>
      event.action === 'outcome' &&
      event.campaignId !== null &&
      event.version !== null,
  )
  if (latest) {
    const matches = (campaign: GrowthCampaign) =>
      campaign.id === latest.campaignId &&
      campaign.version === latest.version &&
      campaign.outcomeVersion === latest.version &&
      campaign.outcome !== null
    const observed =
      campaigns.find(matches) ??
      listRecords<GrowthCampaign>(owner, 'growth_revision').findLast(matches)
    if (observed) return observed
  }
  return campaigns
    .filter((campaign) => campaign.outcome && campaign.outcomeVersion !== null)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .at(-1)
}
function snapshotProfile(owner: string, profile: GrowthProfile) {
  immutable(owner, 'growth_profile_revision', String(profile.version), {
    ...profile,
    ownerId: owner,
  })
}
function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message)
}
function integer(raw: unknown, minimum = 1): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < minimum)
    fail(400, 'INVALID_INPUT', 'Enter a valid integer version.')
  return raw as number
}
function id(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(raw))
    fail(400, 'INVALID_INPUT', 'Enter a valid request identifier.')
  return raw as string
}
function exact(input: Record<string, unknown>, keys: string[]) {
  if (Object.keys(input).some((key) => !keys.includes(key)))
    fail(400, 'INVALID_INPUT', 'This request contains unsupported fields.')
}
function parse<T>(operation: () => T): T {
  try {
    return operation()
  } catch (error) {
    if (error instanceof HttpError) throw error
    if (error instanceof Error && 'status' in error && error.status === 400)
      fail(400, 'INVALID_INPUT', error.message)
    throw error
  }
}
// UTF-8 byte count is deliberately pessimistic (one token per byte), plus a fixed
// schema/system envelope. Photo bytes and private notes are never provider inputs.
function estimate(
  cfg: Config,
  profile: Profile,
  brief: Brief,
  prior?: Draft,
  outcome?: GrowthOutcome | null,
): number {
  const checked = prior
    ? validateDraft(prior.profile, prior.brief, prior)
    : undefined
  // Mirror buildDraft's exact model-bound channel filtering and fact remapping.
  const priorChoices = checked?.choices
    .filter((choice) => brief.channels.includes(choice.channel))
    .map((choice) => ({
      ...choice,
      factIndices: choice.factIndices
        .map((index) =>
          profile.confirmedFacts.indexOf(checked.profile.confirmedFacts[index]),
        )
        .filter((index) => index >= 0),
    }))
  const bytes =
    Buffer.byteLength(
      JSON.stringify({
        profile,
        brief,
        priorChoices,
        priorOutcome: safeOutcome(outcome ?? null),
      }),
      'utf8',
    ) + 16384
  return Math.ceil(
    (bytes * cfg.inputRate + cfg.provider.maxOutputTokens! * cfg.outputRate) /
      1_000_000,
  )
}
function billed(usage: TokenUsage | null, attempt: Attempt): number | null {
  if (
    !usage ||
    usage.estimated ||
    usage.inputTokens === null ||
    usage.outputTokens === null
  )
    return null
  if (
    ![usage.inputTokens, usage.outputTokens].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return null
  return Math.ceil(
    (usage.inputTokens * attempt.inputRate +
      usage.outputTokens * attempt.outputRate) /
      1_000_000,
  )
}
function recover(owner: string): void {
  transaction(() => {
    for (const attempt of listRecords<Attempt>(owner, ATTEMPT)) {
      if (
        attempt.status !== 'running' ||
        Date.now() - Date.parse(attempt.createdAt) < INTERRUPTED_MS
      )
        continue
      saveRecord(owner, ATTEMPT, attempt.id, {
        ...attempt,
        status: 'failed',
        completedAt: now(),
        billedKrw: null,
      })
      audit(
        owner,
        'interrupted',
        attempt.campaignId,
        null,
        'GENERATION_INTERRUPTED',
      )
      const campaign = getRecord<GrowthCampaign>(
        owner,
        CAMPAIGN,
        attempt.campaignId,
      )
      if (campaign?.status === 'running' && campaign.attemptId === attempt.id)
        saveRecord(owner, CAMPAIGN, campaign.id, {
          ...campaign,
          status: 'failed',
          errorCode: 'GENERATION_INTERRUPTED',
          updatedAt: now(),
        })
    }
  })
}
function activePeriod(owner: string) {
  const entitlement = growthEntitlement(owner)
  if (
    !entitlement.active ||
    !Number.isFinite(Date.parse(entitlement.periodStart)) ||
    Date.parse(entitlement.periodStart) > Date.now() ||
    Date.parse(entitlement.periodEnd) <= Date.now()
  )
    fail(
      403,
      'PAID_PERIOD_REQUIRED',
      'An active confirmed paid period is required.',
    )
  return entitlement
}
function profileFor(owner: string, version: number): GrowthProfile {
  const profile = getRecord<GrowthProfile>(owner, PROFILE, 'current')
  if (!profile)
    fail(422, 'PROFILE_REQUIRED', 'Save your business profile first.')
  if (profile.version !== version)
    fail(
      409,
      'PROFILE_CHANGED',
      'Your profile changed. Refresh before continuing.',
    )
  return profile
}
function campaignFor(
  owner: string,
  campaignId: string,
  version: number,
): GrowthCampaign {
  const campaign = getRecord<GrowthCampaign>(owner, CAMPAIGN, campaignId)
  if (!campaign) fail(404, 'CAMPAIGN_NOT_FOUND', 'Campaign not found.')
  if (campaign.version !== version)
    fail(
      409,
      'STALE_VERSION',
      'This campaign changed. Refresh before continuing.',
    )
  return campaign
}
export function growthWorkspace(owner: string): GrowthWorkspace {
  recover(owner)
  const entitlement = growthEntitlement(owner),
    cfg = config()
  const attempts = listRecords<Attempt>(owner, ATTEMPT)
  const current = attempts.filter(
    (a) =>
      a.periodStart === entitlement.periodStart &&
      a.periodEnd === entitlement.periodEnd,
  )
  const unknownBills = current.filter(
    (a) => a.tokenEstimatedCostKrw === null,
  ).length
  const profile = getRecord<GrowthProfile>(owner, PROFILE, 'current')
  return {
    profile,
    campaigns: listRecords<GrowthCampaign>(owner, CAMPAIGN),
    billing: { ...entitlement, checkoutAvailable: paidCheckoutAvailable() },
    audit: listRecords<GrowthAudit>(owner, 'growth_audit').slice(-50),
    quota: {
      campaignsUsed: current.reduce((n, a) => n + a.creates, 0),
      campaignsLimit: 2,
      designsUsed: current.reduce((n, a) => n + a.designs, 0),
      designsLimit: 12,
      maxDesignsPerCampaign: 6,
    },
    runtime: {
      paused: process.env.GROWTH_GENERATION_PAUSED === 'true',
      lastErrorCode:
        listRecords<GrowthCampaign>(owner, CAMPAIGN)
          .filter((c) => c.errorCode)
          .at(-1)?.errorCode ?? null,
      tokenEstimatedCostKrw: unknownBills
        ? null
        : current.reduce((n, a) => n + a.tokenEstimatedCostKrw!, 0),
      mode: 'provider',
      available: !!cfg && process.env.GROWTH_GENERATION_PAUSED !== 'true',
      estimateKrw:
        cfg && profile
          ? estimate(cfg, profile.data, {
              goal: 'Campaign',
              channels: ['ad', 'social', 'email'],
              discountPercent: 0,
              designCount: 6,
            })
          : null,
      maxEstimateKrw: cfg?.maxCall ?? 0,
      periodBudgetKrw: cfg?.budget ?? 0,
      reservedKrw: current.reduce(
        (n, a) => n + Math.max(a.estimateKrw, a.tokenEstimatedCostKrw ?? 0),
        0,
      ),
      billedKrw: null,
      unknownBills,
      attemptsUsed: current.length,
      attemptsLimit: ATTEMPTS_LIMIT,
      lifetimeFailures: attempts.filter((a) => a.status === 'failed').length,
      failureLimit: FAILURE_LIMIT,
    },
  }
}
function outcomeInput(raw: unknown): GrowthOutcome {
  const value = objectInput(raw)
  exact(value, [
    'used',
    'measurementStart',
    'measurementEnd',
    'source',
    'orders',
    'revenueCents',
    'spendCents',
    'notes',
    'decisions',
  ])
  if (
    (value.used !== null && typeof value.used !== 'boolean') ||
    typeof value.source !== 'string' ||
    !['manual', 'store', 'ads', 'analytics'].includes(value.source)
  )
    fail(
      400,
      'INVALID_INPUT',
      'Enter a valid campaign use status and measurement source.',
    )
  const date = (raw: unknown): string => {
    if (
      typeof raw !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(raw) ||
      !Number.isFinite(Date.parse(raw)) ||
      new Date(raw).toISOString().slice(0, 10) !== raw
    )
      fail(400, 'INVALID_INPUT', 'Enter valid measurement dates.')
    return raw as string
  }
  const measurementStart = date(value.measurementStart),
    measurementEnd = date(value.measurementEnd)
  if (measurementStart > measurementEnd || measurementEnd > now().slice(0, 10))
    fail(
      400,
      'INVALID_INPUT',
      'Measurement dates must be ordered and not in the future.',
    )
  const metric = (raw: unknown): number | null => {
    if (raw === null) return null
    const n = integer(raw, 0)
    if (n > 1_000_000_000_000)
      fail(400, 'INVALID_INPUT', 'Outcome values exceed the measurement limit.')
    return n
  }
  if (
    typeof value.notes !== 'string' ||
    value.notes.length > 2000 ||
    !Array.isArray(value.decisions) ||
    value.decisions.length > 6 ||
    new Set(value.decisions).size !== value.decisions.length ||
    value.decisions.some(
      (x) =>
        ![
          'repeat',
          'reduce_discount',
          'increase_discount',
          'change_channel',
          'pause',
          'review_costs',
        ].includes(x),
    )
  )
    fail(400, 'INVALID_INPUT', 'Enter concise outcome notes and decisions.')
  return {
    used: value.used,
    measurementStart,
    measurementEnd,
    source: value.source as GrowthOutcome['source'],
    orders: metric(value.orders),
    revenueCents: metric(value.revenueCents),
    spendCents: metric(value.spendCents),
    notes: (value.notes as string).trim(),
    decisions: value.decisions as GrowthDecision[],
  }
}
export async function growthCommand(
  owner: string,
  raw: unknown,
): Promise<GrowthResponse> {
  const input = objectInput(raw)
  recover(owner)
  if (input.action === 'profile') {
    exact(input, ['action', 'profile', 'version', 'photoId'])
    const data = parse(() => parseProfile(input.profile)),
      version = integer(input.version, 0)
    const photoId = input.photoId == null ? null : id(input.photoId)
    if (photoId) await resolveCampaignPhoto(owner, photoId)
    transaction(() => {
      const current = getRecord<GrowthProfile>(owner, PROFILE, 'current')
      if ((current?.version ?? 0) !== version)
        fail(
          409,
          'STALE_VERSION',
          'Your profile changed. Refresh before saving.',
        )
      if (current) snapshotProfile(owner, current)
      const nextProfile: GrowthProfile = {
        version: version + 1,
        data,
        photoId,
        recordedAt: now(),
        source: 'owner-confirmed',
      }
      snapshotProfile(owner, nextProfile)
      saveRecord(owner, PROFILE, 'current', nextProfile)
      audit(owner, 'profile', null, version + 1)
      for (const campaign of listRecords<GrowthCampaign>(owner, CAMPAIGN)) {
        archive(owner, campaign)
        if (campaign.approvedVersion !== null)
          saveRecord(owner, CAMPAIGN, campaign.id, {
            ...campaign,
            status: 'draft',
            approvedVersion: null,
            approvedHash: null,
            approvedBy: null,
            approvedAt: null,
            updatedAt: now(),
          })
      }
    })
    return { workspace: growthWorkspace(owner), campaign: null }
  }
  if (input.action === 'edit') return edit(owner, input)
  if (input.action === 'create' || input.action === 'revise')
    return generate(owner, input)
  if (!['approve', 'outcome', 'cancel'].includes(String(input.action)))
    fail(400, 'INVALID_INPUT', 'Choose a supported action.')
  exact(
    input,
    input.action === 'outcome'
      ? ['action', 'id', 'version', 'outcome']
      : ['action', 'id', 'version'],
  )
  const campaignId = id(input.id),
    version = integer(input.version)
  const outcome =
    input.action === 'outcome' ? outcomeInput(input.outcome) : null
  const campaign = transaction(() => {
    const current = campaignFor(owner, campaignId, version)
    if (current.status === 'running')
      fail(
        409,
        'GENERATION_RUNNING',
        'Wait for generation to finish before changing this campaign.',
      )
    if (input.action === 'cancel') {
      archive(owner, current)
      const next: GrowthCampaign = {
        ...current,
        status: 'cancelled',
        approvedVersion: null,
        approvedHash: null,
        approvedBy: null,
        approvedAt: null,
        updatedAt: now(),
      }
      saveRecord(owner, CAMPAIGN, campaignId, next)
      audit(owner, String(input.action), campaignId, version)
      return next
    }
    profileFor(owner, current.profileVersion)
    if (!current.draft || !['draft', 'approved'].includes(current.status))
      fail(409, 'APPROVAL_REQUIRED', 'A completed draft is required.')
    if (input.action === 'outcome' && current.approvedVersion !== version)
      fail(
        409,
        'APPROVAL_REQUIRED',
        'Approve this version before recording its outcome.',
      )
    if (input.action === 'outcome' && current.outcome) archive(owner, current)
    const next: GrowthCampaign =
      input.action === 'approve'
        ? {
            ...current,
            status: 'approved',
            approvedVersion: version,
            approvedHash: hashPackage(
              exportData(current.profile, current.brief, current.draft).body,
            ),
            approvedBy:
              current.approvedVersion === version
                ? (current.approvedBy ?? owner)
                : owner,
            approvedAt:
              current.approvedVersion === version
                ? (current.approvedAt ?? now())
                : now(),
            updatedAt: now(),
          }
        : { ...current, outcome, outcomeVersion: version, updatedAt: now() }
    saveRecord(owner, CAMPAIGN, campaignId, next)
    audit(owner, String(input.action), campaignId, version)
    return next
  })
  return { workspace: growthWorkspace(owner), campaign }
}
function edit(owner: string, input: Record<string, unknown>): GrowthResponse {
  exact(input, ['action', 'id', 'version', 'choices'])
  const campaignId = id(input.id),
    version = integer(input.version)
  const campaign = transaction(() => {
    const period = activePeriod(owner),
      current = campaignFor(owner, campaignId, version)
    if (
      current.periodStart !== period.periodStart ||
      current.periodEnd !== period.periodEnd
    )
      fail(
        403,
        'PAID_PERIOD_REQUIRED',
        'Local edits require this campaign’s current paid period.',
      )
    profileFor(owner, current.profileVersion)
    if (!current.draft || !['draft', 'approved'].includes(current.status))
      fail(
        409,
        'APPROVAL_REQUIRED',
        'A completed current draft is required for local edits.',
      )
    // Canonical renderer accepts only existing channels and owner-confirmed fact
    // indices. Neither free text, asset counts nor a new brief can enter this path.
    const draft = parse(() =>
      reviseDraft(
        current.profile,
        current.brief,
        input.choices as Choice[],
        current.draft!.photo,
      ),
    )
    if (draft.assets.length !== current.draft.assets.length)
      fail(
        400,
        'INVALID_INPUT',
        'Local edits cannot change the asset allowance.',
      )
    archive(owner, current)
    const next: GrowthCampaign = {
      ...current,
      version: version + 1,
      draft,
      status: 'draft',
      approvedVersion: null,
      approvedHash: null,
      approvedBy: null,
      approvedAt: null,
      priorOutcome: current.outcome ?? current.priorOutcome,
      outcome: null,
      outcomeVersion: null,
      errorCode: null,
      updatedAt: now(),
    }
    saveRecord(owner, CAMPAIGN, campaignId, next)
    audit(owner, 'edit', campaignId, next.version)
    return next
  })
  return { workspace: growthWorkspace(owner), campaign }
}
async function generate(
  owner: string,
  input: Record<string, unknown>,
): Promise<GrowthResponse> {
  const creating = input.action === 'create'
  exact(
    input,
    creating
      ? ['action', 'brief', 'idempotencyKey', 'profileVersion']
      : [
          'action',
          'id',
          'version',
          'brief',
          'idempotencyKey',
          'profileVersion',
        ],
  )
  const key = id(input.idempotencyKey),
    brief = parse(() => parseBrief(input.brief)),
    profileVersion = integer(input.profileVersion)
  const campaignId = creating ? randomUUID() : id(input.id),
    version = creating ? 1 : integer(input.version)
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        action: input.action,
        brief,
        profileVersion,
        ...(creating ? {} : { campaignId, version }),
      }),
    )
    .digest('hex')
  const existing = getRecord<Attempt>(owner, ATTEMPT, key)
  if (existing) {
    if (existing.fingerprint !== fingerprint)
      fail(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request identifier belongs to a different change.',
      )
    return {
      workspace: growthWorkspace(owner),
      campaign: getRecord<GrowthCampaign>(owner, CAMPAIGN, existing.campaignId),
    }
  }
  const cfg = config()
  if (process.env.GROWTH_GENERATION_PAUSED === 'true')
    fail(
      503,
      'GENERATION_PAUSED',
      'Generation is paused by the operator. Saved drafts remain available.',
    )
  if (!cfg)
    fail(
      503,
      'RUNTIME_CONFIGURATION',
      'Provider and KRW budget configuration is required before generation.',
    )
  const profileSnapshot = profileFor(owner, profileVersion)
  const photo: SafePhoto | undefined = profileSnapshot.photoId
    ? await resolveCampaignPhoto(owner, profileSnapshot.photoId)
    : undefined
  const reserved = transaction(() => {
    // Recheck under the write lock for multiple processes using the same SQLite database.
    const duplicate = getRecord<Attempt>(owner, ATTEMPT, key)
    if (duplicate) {
      if (duplicate.fingerprint !== fingerprint)
        fail(
          409,
          'IDEMPOTENCY_CONFLICT',
          'This request identifier belongs to a different change.',
        )
      return {
        duplicate: true as const,
        campaign: getRecord<GrowthCampaign>(
          owner,
          CAMPAIGN,
          duplicate.campaignId,
        )!,
      }
    }
    const period = activePeriod(owner),
      profile = profileFor(owner, profileVersion)
    const all = listRecords<Attempt>(owner, ATTEMPT),
      current = all.filter(
        (a) =>
          a.periodStart === period.periodStart &&
          a.periodEnd === period.periodEnd,
      )
    if (all.filter((a) => a.status === 'failed').length >= FAILURE_LIMIT)
      fail(
        429,
        'FAILURE_LIMIT',
        'Repeated failures require operator review before more generation.',
      )
    if (all.some((a) => a.status === 'running'))
      fail(
        409,
        'GENERATION_RUNNING',
        'Another generation is still running. Refresh its saved state.',
      )
    if (
      current.length >= ATTEMPTS_LIMIT ||
      current.reduce((n, a) => n + a.creates, 0) + Number(creating) > 2 ||
      current.reduce((n, a) => n + a.designs, 0) + brief.designCount > 12 ||
      brief.designCount > 6
    )
      fail(
        429,
        'QUOTA_EXCEEDED',
        'This paid period’s campaign or design allowance is exhausted.',
      )
    const previous = creating
      ? latestOutcomeCampaign(owner)
      : campaignFor(owner, campaignId, version)
    let priorDraft = previous?.draft ?? undefined
    // Domain defaults to retaining prior photos; explicit user removal must override that.
    if (!photo && priorDraft?.photo)
      priorDraft = reviseDraft(
        priorDraft.profile,
        priorDraft.brief,
        priorDraft.choices,
      )
    const priorOutcome = previous?.outcome ?? previous?.priorOutcome ?? null
    const estimateKrw = estimate(
      cfg,
      profile.data,
      brief,
      priorDraft,
      priorOutcome,
    )
    if (
      estimateKrw > cfg.maxCall ||
      current.reduce(
        (n, a) => n + Math.max(a.estimateKrw, a.tokenEstimatedCostKrw ?? 0),
        0,
      ) +
        estimateKrw >
        cfg.budget
    )
      fail(
        429,
        'COST_BUDGET_EXCEEDED',
        'The conservative runtime cost estimate exceeds the configured budget.',
      )
    const timestamp = now()
    if (!creating && previous) archive(owner, previous)
    snapshotProfile(owner, profile)
    const campaign: GrowthCampaign = {
      id: campaignId,
      version: creating ? 1 : version + 1,
      profileRevision: profile,
      approvedBy: null,
      approvedAt: null,
      profileVersion,
      profile: profile.data,
      brief,
      draft: null,
      status: 'running',
      approvedVersion: null,
      approvedHash: null,
      outcome: null,
      outcomeVersion: null,
      priorOutcome,
      createdAt: creating ? timestamp : previous!.createdAt,
      updatedAt: timestamp,
      errorCode: null,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      attemptId: key,
      photoId: profile.photoId ?? null,
      photoChecksum: photo?.checksum ?? null,
    }
    const attempt: Attempt = {
      provider: cfg.provider.provider,
      modelId: cfg.provider.model,
      skillVersion: SKILL_VERSION,
      profileRecordedAt: profile.recordedAt ?? null,
      profileSource: 'owner-confirmed',
      id: key,
      campaignId,
      fingerprint,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      creates: Number(creating),
      designs: brief.designCount,
      estimateKrw,
      billedKrw: null,
      tokenEstimatedCostKrw: null,
      inputRate: cfg.inputRate,
      outputRate: cfg.outputRate,
      usage: null,
      status: 'running',
      createdAt: timestamp,
      completedAt: null,
    }
    saveRecord(owner, ATTEMPT, key, attempt)
    saveRecord(owner, CAMPAIGN, campaignId, campaign)
    audit(owner, String(input.action), campaignId, campaign.version)
    return { duplicate: false as const, campaign, priorDraft, priorOutcome }
  })
  if (reserved.duplicate)
    return { workspace: growthWorkspace(owner), campaign: reserved.campaign }
  let result: { draft: Draft; usage: TokenUsage } | null = null,
    errorCode: string | null = null,
    failureUsage: TokenUsage | null = null
  try {
    // No transaction is open while the provider runs. Credentials are never persisted.
    result = await buildDraft(
      reserved.campaign.profile,
      brief,
      reserved.priorDraft,
      {
        provider: cfg.provider,
        photo,
        priorOutcome: safeOutcome(reserved.priorOutcome),
      } as Parameters<typeof buildDraft>[3],
    )
  } catch (error) {
    errorCode = error instanceof HttpError ? error.code : 'GENERATION_FAILED'
    if (error && typeof error === 'object' && 'usage' in error)
      failureUsage = error.usage as TokenUsage
  }
  if (
    result &&
    (result.draft.photo?.checksum ?? null) !== reserved.campaign.photoChecksum
  ) {
    failureUsage = result.usage
    result = null
    errorCode = 'PHOTO_SNAPSHOT_MISMATCH'
  }
  const campaign = transaction(() => {
    const attempt = getRecord<Attempt>(owner, ATTEMPT, key)!,
      current = getRecord<GrowthCampaign>(owner, CAMPAIGN, campaignId)!
    // A stale worker must never resurrect a recovered job or overwrite a newer version.
    if (
      attempt.status !== 'running' ||
      current.attemptId !== key ||
      current.status !== 'running'
    )
      return current
    const usage = result?.usage ?? failureUsage,
      timestamp = now()
    saveRecord(owner, ATTEMPT, key, {
      ...attempt,
      status: result ? 'succeeded' : 'failed',
      usage,
      billedKrw: null,
      tokenEstimatedCostKrw: billed(usage, attempt),
      completedAt: timestamp,
    })
    const next: GrowthCampaign = {
      ...current,
      status: result ? 'draft' : 'failed',
      draft: result?.draft ?? null,
      errorCode,
      updatedAt: timestamp,
    }
    saveRecord(owner, CAMPAIGN, campaignId, next)
    audit(
      owner,
      result ? 'generation_complete' : 'generation_failed',
      campaignId,
      next.version,
      errorCode,
    )
    return next
  })
  return { workspace: growthWorkspace(owner), campaign }
}
function safeOutcome(outcome: GrowthOutcome | null) {
  if (!outcome) return undefined
  const { notes: _notes, ...safe } = outcome
  void _notes
  return safe
}
export function growthExport(
  owner: string,
  campaignId: string,
  version: number,
): { body: string; filename: string; hash: string } {
  return transaction(() => {
    const campaign = campaignFor(owner, id(campaignId), integer(version))
    profileFor(owner, campaign.profileVersion)
    if (
      !campaign.draft ||
      campaign.status !== 'approved' ||
      campaign.approvedVersion !== version ||
      !campaign.approvedHash
    )
      fail(
        409,
        'APPROVAL_REQUIRED',
        'Approve this exact campaign version before export.',
      )
    const exported = exportData(
        campaign.profile,
        campaign.brief,
        campaign.draft,
      ),
      hash = hashPackage(exported.body)
    if (hash !== campaign.approvedHash)
      fail(
        409,
        'STALE_VERSION',
        'The package changed and requires approval again.',
      )
    // Receipt is evidence of a download request, never evidence of publication/use.
    immutable(owner, 'growth_export_receipt', `${campaign.id}:${version}`, {
      campaignId: campaign.id,
      version,
      hash,
      ownerId: owner,
      approvedBy: campaign.approvedBy ?? null,
      approvedAt: campaign.approvedAt ?? null,
      exportedAt: now(),
    })
    return { ...exported, hash }
  })
}
// Domain economics remains the sole authority; runtime never fills in missing costs.
export { economics }
