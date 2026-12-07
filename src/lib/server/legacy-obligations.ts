import { database } from './database'
import { HttpError } from './errors'
import { inspectLegacyObligations } from '../../../scripts/legacy-inventory.mjs'

/** Historical source contracts: baseline business/types.ts Asset/AssetVersion,
 * image-studio.ts ImageProject/JobRow/Reservation and creative-billing.ts TopUp/VideoTopUp.
 * Intentionally local read DTOs: do not restore retired workflows or import new pricing types.
 * Operator reconciliation instructions and shared SELECT-only checks: scripts/legacy-inventory.mjs.
 */
export interface LegacyAssetVersion {
  version: number
  title: string
  body: string
  createdAt: string
  reviewStatus: 'draft' | 'approved'
  approvedAt: string | null
}
export interface LegacyAsset {
  id: string
  kind: string
  language: string
  channel: string
  measurementMetric: string
  claimsToVerify: string[]
  currentVersion: number
  versions: LegacyAssetVersion[]
}
export interface LegacyCreativeTopUp {
  id: string
  scenes: number
  consumed: number
  expiresAt: string
  paymentIntent: string | null
  refunded: boolean
}
export interface LegacyCreativeVideoTopUp {
  id: string
  packId: string
  seconds: number
  paymentIntent: string | null
  refunded: boolean
  expiresAt: string
}
export interface LegacyArchiveEntry {
  kind: string
  id: string
  recordedAt: string
  data: Record<string, unknown>
}
export interface LegacyArchive {
  schema: 'nexora.legacy-archive.v1'
  unresolvedObligations: boolean
  reviewReasons: string[]
  records: LegacyArchiveEntry[]
  assets: LegacyAsset[]
  files: Array<{
    id: string
    name: string
    type: string
    bytes: number
    role: string
    download: string
  }>
  mediaJobs: Array<{
    id: string
    projectId: string
    version: number
    status: string
    outputFileId: string | null
    createdAt: string
  }>
  unavailableRecords: number
  note: string
}

/** Must remain synchronous for checkout/deletion guards; uncertainty always blocks. */
export function hasUnresolvedLegacyObligations(owner: string): boolean {
  try {
    return inspectLegacyObligations(database(), owner).length > 0
  } catch {
    return true
  }
}

type Shape = { [field: string]: true | Shape | [Shape] }
const fields = (names: string): Shape =>
  Object.fromEntries(
    names
      .split(' ')
      .filter(Boolean)
      .map((key) => [key, true]),
  )
const profile: Shape = {
  ...fields(
    'id version name industry entityType teamSize offering customerType targetMarket goal salesChannels brandTone website uiLocale contentLocale currency timeZone updatedAt businessType stage',
  ),
  questionAnswers: fields(
    'general_population general_costs restaurant_orders restaurant_margin restaurant_capacity cafe_mix cafe_peak cafe_costs stay_channels stay_inventory stay_costs retail_visits retail_returns retail_stock commerce_funnel commerce_net commerce_margin service_pipeline service_capacity service_costs creator_model creator_path creator_costs',
  ),
}
const assetVersion = fields(
  'version title body createdAt reviewStatus approvedAt',
)
const imageVersion = fields(
  'version createdAt approvedAt photoId logoId headline description price cta color',
)
const creative = {
  ...fields(
    'plan status paid monthlyScenes monthlyUsd periodStart periodEnd cancelAtPeriodEnd oneTimeScenes longVideoSeconds',
  ),
  pending: fields('scenes monthlyUsd effectiveAt'),
}
// Earlier browser-state imports: baseline store-persistence.ts / data/types.ts. Never expose
// arbitrary originalImport objects; retain safe history in original KRW and original time zones.
const indicatorScores = fields(
  'main_customer commercial_traffic sales_time_diff menu_competitiveness menu_cost_rate avg_spending_per_customer table_turnover delivery_app_exposure review_rating naver_place_status revisit_rate lodging_positioning occupancy_rate adr_revpar direct_booking_share ota_dependency weekday_weekend_gap visual_content_ctr conversion_rate reply_speed review_reputation naver_trust_layer amenity_transparency ugc_sns housekeeping_efficiency cancellation_rate cafe_positioning signature_menu menu_cost_rate_cafe avg_basket_size peak_wait_time digital_ordering wallet_loyalty local_seo review_response sns_shortform_ugc local_partnership retention_winback space_productivity sourcing_story',
)
const importedState: Shape = {
  ...fields(
    'industry stage operationType diagnosisCompleted streak lastActionDate persistenceVersion',
  ),
  scores: indicatorScores,
  financialSnapshot: fields(
    'monthlyRevenueText monthlyNetProfitText evidenceFileNames capturedAt timeZone locale',
  ),
  executionRecords: [
    fields(
      'id action_id execution_date recorded_at time_zone locale time_spent difficulty_note result_memo evidence next_recommended_action',
    ),
  ],
  scoreHistory: [
    {
      ...fields('date recordedAt timeZone locale totalScore'),
      scores: indicatorScores,
    },
  ],
  weeklyGoal: fields(
    'id title targetIndicator startDate endDate createdAt timeZone locale targetActions completedActions',
  ),
  businessMetrics: [
    fields(
      'date recordedAt timeZone locale revenue customers visitors reservations reviews returnVisitors inquiries conversionRate',
    ),
  ],
}
// Positive per-contract allowlists, never raw payloads or recursively blacklist-filtered objects.
// Unknown properties (including nested secrets, checkout keys and worker snapshots) never leave server.
const shapes: Record<string, Shape> = {
  profile,
  profile_version: profile,
  evidence: fields(
    'id profileId metric value unit currency periodStart periodEnd source sourceNote recordedAt',
  ),
  assessment: {
    ...fields(
      'id profileId profileVersion createdAt evidenceIds possibleCauses alternativeExplanations missingInformation previousAssessmentId',
    ),
    profileSnapshot: profile,
    facts: [fields('area description evidenceIds')],
    opportunities: [fields('area description evidenceIds')],
    recommendedActions: [
      fields('id area title reason kind metric priority guideIds'),
    ],
    industryContext: {
      ...fields('businessType label stage interpretations'),
      questions: [fields('id question answer evidenceHint')],
    },
  },
  asset: {
    ...fields(
      'id jobId assessmentId actionId profileId kind language linkedProblem target keyMessage channel expectedAction measurementMetric claimsToVerify currentVersion',
    ),
    versions: [assetVersion],
  },
  job: {
    ...fields(
      'id assessmentId actionId status createdAt completedAt errorCode referenceAnalysis referenceSource replacesJobId',
    ),
    approvedWordingReferences: [
      fields('assetId version title body channel approvedAt'),
    ],
  },
  execution: fields(
    'id assetId assetVersion assessmentId actionId channel usedAt recordedAt notes status',
  ),
  result: fields(
    'id executionId metric value unit currency periodStart periodEnd adSpendMinor adSpendCurrency priceChangeNote source sourceNote notes recordedAt',
  ),
  usage: fields(
    'id jobId operation status inputTokens outputTokens estimated recordedAt',
  ),
  weekly_plan: {
    ...fields(
      'id profileId assessmentId actionId title weekStart dueDate timeZone status evaluationMetric notes createdAt updatedAt',
    ),
    assetLinks: [fields('assetId version')],
  },
  goal: fields(
    'id title description status metric targetValue currentValue unit currency dueDate createdAt updatedAt',
  ),
  image_project: {
    ...fields('id name createdAt profileId'),
    versions: [imageVersion],
  },
  billing: {
    ...fields('plan status paid periodStart periodEnd cancelAtPeriodEnd'),
    creative,
  },
  creative_topup: fields('id scenes consumed expiresAt refunded'),
  creative_video_topup: fields('id packId seconds expiresAt refunded'),
  image_allowance: fields('status periodStart periodEnd'),
  // These are history only, not reusable billing commands or provider IDs.
  creative_schedule: {},
  creative_billing_command: fields('state effectiveAt periodEnd'),
  creative_refund: fields('refunded'),
  first_check: fields('id assessmentId recordedAt'),
  legacy: { ...fields('importedAt locale currency'), data: importedState },
}
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function project(
  value: Record<string, unknown>,
  shape: Shape,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, rule] of Object.entries(shape)) {
    const item = value[key]
    if (rule === true) {
      if (
        item === null ||
        ['string', 'number', 'boolean'].includes(typeof item)
      )
        result[key] = item
      else if (Array.isArray(item))
        result[key] = item.filter(
          (child) =>
            child === null ||
            ['string', 'number', 'boolean'].includes(typeof child),
        )
    } else if (Array.isArray(rule)) {
      if (Array.isArray(item))
        result[key] = item
          .filter(isObject)
          .map((child) => project(child, rule[0]))
    } else if (isObject(item)) result[key] = project(item, rule)
    else if (item === null) result[key] = null
  }
  return result
}
function decode(payload: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(payload)
    return isObject(value) ? value : null
  } catch {
    return null
  }
}
function validAsset(
  value: Record<string, unknown>,
): value is Record<string, unknown> & LegacyAsset {
  return (
    ['id', 'kind', 'language', 'channel', 'measurementMetric'].every(
      (key) => typeof value[key] === 'string',
    ) &&
    Number.isSafeInteger(value.currentVersion) &&
    Array.isArray(value.claimsToVerify) &&
    value.claimsToVerify.every((item) => typeof item === 'string') &&
    Array.isArray(value.versions) &&
    value.versions.every(
      (item) =>
        isObject(item) &&
        Number.isSafeInteger(item.version) &&
        Number(item.version) >= 1 &&
        typeof item.title === 'string' &&
        typeof item.body === 'string' &&
        typeof item.createdAt === 'string' &&
        ['draft', 'approved'].includes(String(item.reviewStatus)) &&
        (item.approvedAt === null || typeof item.approvedAt === 'string'),
    ) &&
    new Set(value.versions.map((item) => (item as LegacyAssetVersion).version))
      .size === value.versions.length
  )
}

/** Owner comes ONLY from requireUser/currentUser, never query params or a request body. */
export function legacyArchive(owner: string): LegacyArchive {
  const db = database()
  const rows = db
    .prepare(
      'SELECT kind,id,payload,created_at FROM records WHERE owner_id=? ORDER BY created_at,kind,id',
    )
    .all(owner) as unknown as Array<{
    kind: string
    id: string
    payload: string
    created_at: string
  }>
  const records: LegacyArchiveEntry[] = [],
    assets: LegacyAsset[] = [],
    files: LegacyArchive['files'] = []
  let unavailableRecords = 0
  for (const row of rows) {
    if (!Object.hasOwn(shapes, row.kind) && row.kind !== 'media_file') continue
    const value = decode(row.payload)
    if (!value) {
      unavailableRecords++
      continue
    }
    if (row.kind === 'media_file') {
      // No storage paths, object names or hashes are exposed. Existing private download checks bytes.
      if (
        typeof value.name === 'string' &&
        typeof value.type === 'string' &&
        typeof value.bytes === 'number' &&
        typeof value.role === 'string'
      ) {
        files.push({
          id: row.id,
          name: value.name,
          type: value.type,
          bytes: value.bytes,
          role: value.role,
          download: `/api/account/archive/media/${encodeURIComponent(row.id)}`,
        })
      } else unavailableRecords++
      continue
    }
    const data = project(value, shapes[row.kind])
    records.push({
      kind: row.kind,
      id: row.id,
      recordedAt: row.created_at,
      data,
    })
    if (row.kind === 'asset') {
      if (validAsset(data) && data.id === row.id) assets.push(data)
      else unavailableRecords++
    }
  }
  let mediaJobs: LegacyArchive['mediaJobs'] = []
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_jobs'",
      )
      .get()
  ) {
    mediaJobs = (
      db
        .prepare(
          'SELECT id,project_id,version,status,output_file,created_at FROM media_jobs WHERE owner_id=? ORDER BY created_at,id',
        )
        .all(owner) as unknown as Array<{
        id: string
        project_id: string
        version: number
        status: string
        output_file: string | null
        created_at: string
      }>
    ).map((row) => ({
      id: row.id,
      projectId: row.project_id,
      version: row.version,
      status: row.status,
      outputFileId: row.output_file,
      createdAt: row.created_at,
    }))
    // Do not make another owner's media ID a link even if an old job row is corrupt.
    mediaJobs = mediaJobs.map((job) => ({
      ...job,
      outputFileId: files.some((file) => file.id === job.outputFileId)
        ? job.outputFileId
        : null,
    }))
  }
  const reviewReasons = inspectLegacyObligations(db, owner)
  return {
    schema: 'nexora.legacy-archive.v1',
    records,
    assets,
    files,
    mediaJobs,
    unavailableRecords,
    reviewReasons,
    unresolvedObligations: reviewReasons.length > 0,
    note: 'Read-only historical records, in their original wording, currencies and time zones. No new generation, edits, approval, fulfillment, refund or subscription conversion is performed. Expiry/consumption is not proof of delivery. Contact support to reconcile outstanding rights and jobs; download files while signed in before deleting the account. Unknown or malformed fields require operator review and remain stored, not silently migrated.',
  }
}

/** Exact historical downloadAsset byte contract; no regeneration or reapproval. */
export function downloadLegacyAsset(
  owner: string,
  id: string,
  version: number,
): { filename: string; body: string } {
  if (!Number.isSafeInteger(version) || version < 1)
    throw new HttpError(
      400,
      'INVALID_VERSION',
      'Choose an existing exact version.',
    )
  const row = database()
    .prepare(
      "SELECT payload FROM records WHERE owner_id=? AND kind='asset' AND id=?",
    )
    .get(owner, id) as { payload: string } | undefined
  const data = row && decode(row.payload)
  if (!data || !validAsset(data) || data.id !== id)
    throw new HttpError(
      404,
      'NOT_FOUND',
      'This saved asset was not found in your account.',
    )
  const revision = data.versions.find((item) => item.version === version)
  if (!revision)
    throw new HttpError(
      404,
      'NOT_FOUND',
      'This saved version was not found in your account.',
    )
  if (revision.reviewStatus !== 'approved' || !revision.approvedAt)
    throw new HttpError(
      409,
      'APPROVAL_REQUIRED',
      'Only previously approved exact versions can be downloaded. The archive cannot approve drafts.',
    )
  // Filename is fixed/ASCII even for malformed historical identifiers; contents remain unchanged.
  return {
    filename: `nexora-archive-v${version}.txt`,
    body: `${revision.title}\n\n${revision.body}\n\nLanguage: ${data.language}\nChannel: ${data.channel}\nMeasurement metric: ${data.measurementMetric}\n${data.claimsToVerify.length ? `\nClaims to verify:\n${data.claimsToVerify.map((item) => `- ${item}`).join('\n')}` : ''}`,
  }
}
