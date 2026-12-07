#!/usr/bin/env node
/**
 * Read-only pre-deploy gate. node scripts/legacy-inventory.mjs --database /absolute/path
 * Exit 0: no locally observed migration blockers; 2: human review; 1: unreadable/ambiguous DB.
 * This is NOT provider reconciliation, fulfillment, refund, or permission to cut over storage.
 *
 * Historical contracts: baseline creative-billing.ts TopUp/VideoTopUp, image-studio.ts
 * JobRow/Reservation, business/types.ts ExecutionJob/WeeklyPlan, billing.ts SubscriptionState.
 * Baseline only writes consumed:0 and has NO video delivered/claimed completion contract.
 * Expiry, consumed counts, or a later ad-hoc claimed flag never prove delivery.
 *
 * OPERATOR PROCESS (no mutation command is provided here): freeze new legacy requests; back up
 * matching SQLite+private media; reconcile provider payments/subscriptions and actual delivered
 * files with the owner. Finish/stop jobs explicitly under the old matching worker revision, never
 * blindly replay paid work. Record actual delivery, confirmed refund, or customer-agreed transfer
 * with restricted evidence. Do not change billing merely to clear this gate.
 * For each reviewed source, an authorized operator may use the existing restricted maintenance
 * process to append a records row kind=legacy_reconciliation, id=`${kind}:${id}`, payload:
 * {sourceKind,sourceId,sourceHash,outcome:'delivered'|'refunded'|'customer_agreed_transfer',
 *  evidenceRef,reviewedBy,resolvedAt:<ISO timestamp>}.
 * sourceHash=legacySourceHash(kind,id,EXACT stored payload string); evidenceRef must point to
 * independently verified restricted evidence, not contain credentials. A changed source invalidates
 * the note. A note CANNOT override queued/running jobs. No public reconciliation write API exists.
 * Retain source and audit evidence; review retention/deletion separately. Never fabricate a refund
 * or completion flag, erase entitlements, or assume expiry/repricing extinguishes old rights.
 * Even after local rights are reconciled, historical billing/mapped customers keep this inventory
 * nonzero: perform a documented human provider/storage migration review before deployment.
 */
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function legacySourceHash(kind, id, payload) {
  return createHash('sha256')
    .update(JSON.stringify([kind, id, payload]))
    .digest('hex')
}
const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const parse = (payload) => {
  try {
    const value = JSON.parse(payload)
    return object(value) ? value : null
  } catch {
    return null
  }
}
const text = (value) => typeof value === 'string' && value.trim().length > 0
const terminalBilling = new Set(['free', 'canceled', 'incomplete_expired'])
function validGrant(row, value) {
  if (
    value.id !== row.id ||
    typeof value.refunded !== 'boolean' ||
    !text(value.expiresAt) ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    !(value.paymentIntent === null || text(value.paymentIntent))
  )
    return false
  if (row.kind === 'creative_topup')
    return (
      Number.isSafeInteger(value.scenes) &&
      value.scenes > 0 &&
      Number.isSafeInteger(value.consumed) &&
      value.consumed >= 0 &&
      value.consumed <= value.scenes
    )
  return (
    [
      'video-30',
      'video-30-plus',
      'video-45',
      'video-45-plus',
      'video-60',
      'video-60-plus',
      'video-90',
      'video-90-plus',
    ].includes(value.packId) &&
    [30, 45, 60, 90].includes(value.seconds) &&
    Number(value.packId.split('-')[1]) === value.seconds
  )
}
export const legacyKinds = new Set([
  'profile',
  'profile_version',
  'evidence',
  'assessment',
  'job',
  'asset',
  'execution',
  'result',
  'usage',
  'legacy',
  'weekly_plan',
  'goal',
  'image_project',
  'media_file',
  'billing',
  'creative_topup',
  'creative_video_topup',
  'creative_refund',
  'creative_schedule',
  'creative_billing_command',
  'image_allowance',
])

/** SELECT only; caller supplies the existing connection. Any schema/JSON ambiguity fails closed. */
export function inspectLegacyObligations(db, owner) {
  try {
    if (!text(owner)) return ['AMBIGUOUS_OWNER']
    const rows = db
      .prepare('SELECT kind,id,payload FROM records WHERE owner_id=?')
      .all(owner)
    const reasons = new Set()
    const reconciled = (row) => {
      const note = rows.find(
        (item) =>
          item.kind === 'legacy_reconciliation' &&
          item.id === `${row.kind}:${row.id}`,
      )
      const value = note && parse(note.payload)
      return Boolean(
        value &&
        value.sourceKind === row.kind &&
        value.sourceId === row.id &&
        value.sourceHash === legacySourceHash(row.kind, row.id, row.payload) &&
        ['delivered', 'refunded', 'customer_agreed_transfer'].includes(
          value.outcome,
        ) &&
        text(value.evidenceRef) &&
        text(value.reviewedBy) &&
        text(value.resolvedAt) &&
        Number.isFinite(Date.parse(value.resolvedAt)) &&
        Date.parse(value.resolvedAt) <= Date.now(),
      )
    }
    for (const row of rows) {
      if (
        row.kind.startsWith('growth_') ||
        row.kind === 'legacy_reconciliation'
      )
        continue
      const value = parse(row.payload)
      if (!value) {
        reasons.add('AMBIGUOUS_LEGACY_RECORD')
        continue
      }
      let reason = ''
      if (
        row.kind === 'creative_topup' ||
        row.kind === 'creative_video_topup'
      ) {
        // Only the historical boolean full-refund contract is terminal without an audit note.
        if (value.refunded !== true || !validGrant(row, value))
          reason = 'UNRECONCILED_CREATIVE_ENTITLEMENT'
      } else if (row.kind === 'billing') {
        if (!terminalBilling.has(value.status))
          reason = 'HISTORICAL_BILLING_REVIEW'
      } else if (row.kind === 'job') {
        if (!['succeeded', 'failed'].includes(value.status))
          reason = 'LEGACY_JOB_OPEN_OR_UNKNOWN'
      } else if (row.kind === 'image_allowance') {
        if (value.status !== 'succeeded')
          reason = 'UNRECONCILED_IMAGE_ALLOWANCE'
      } else if (row.kind === 'creative_billing_command') {
        if (value.state !== 'complete')
          reason = 'LEGACY_BILLING_COMMAND_PENDING'
      } else if (row.kind === 'creative_schedule') {
        reason = 'LEGACY_SCHEDULE_REVIEW'
      } else if (row.kind === 'weekly_plan' || row.kind === 'goal') {
        if (!['completed', 'cancelled', 'canceled'].includes(value.status))
          reason = 'LEGACY_ACTIVITY_REVIEW'
      } else if (
        row.kind.startsWith('creative_') ||
        [
          'queued',
          'running',
          'reserved',
          'pending',
          'active',
          'in_progress',
          'unresolved',
          'claimed',
        ].includes(value.status)
      ) {
        if (row.kind !== 'creative_refund') reason = 'LEGACY_ACTIVITY_REVIEW'
      }
      // Actual running generation work must stop before destructive operations, note or not.
      if (row.kind === 'job' && ['queued', 'running'].includes(value.status))
        reasons.add('LEGACY_JOB_OPEN_OR_UNKNOWN')
      else if (reason && !reconciled(row)) reasons.add(reason)
    }
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_jobs'",
        )
        .get()
    ) {
      const jobs = db
        .prepare(
          'SELECT id,status,output_file FROM media_jobs WHERE owner_id=?',
        )
        .all(owner)
      for (const job of jobs) {
        if (['queued', 'running'].includes(job.status)) {
          reasons.add('MEDIA_JOB_OPEN')
          continue
        }
        if (!['succeeded', 'failed'].includes(job.status)) {
          reasons.add('AMBIGUOUS_MEDIA_JOB')
          continue
        }
        const delivered =
          job.status === 'succeeded' &&
          text(job.output_file) &&
          rows.some(
            (row) => row.kind === 'media_file' && row.id === job.output_file,
          )
        if (!delivered) {
          // Bind evidence to the entire stored job, not merely the public status projection.
          const full = db
            .prepare('SELECT * FROM media_jobs WHERE owner_id=? AND id=?')
            .get(owner, job.id)
          if (
            !reconciled({
              kind: 'media_job',
              id: job.id,
              payload: JSON.stringify(full),
            })
          )
            reasons.add('UNRECONCILED_MEDIA_JOB')
        }
      }
    }
    return [...reasons].sort()
  } catch {
    return ['LEGACY_STORAGE_REVIEW_REQUIRED']
  }
}

export function inventory(db) {
  const counts = {
    users: 0,
    mappedBillingUsers: 0,
    historicalBillingRecords: 0,
    creativeEntitlements: 0,
    mediaJobs: 0,
    openMediaJobs: 0,
    ownersRequiringReview: 0,
    malformedRecords: 0,
    legacyRecords: 0,
  }
  counts.users = Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n)
  counts.mappedBillingUsers = Number(
    db.prepare('SELECT COUNT(*) AS n FROM billing_customers').get().n,
  )
  const rows = db.prepare('SELECT owner_id,kind,payload FROM records').all()
  const owners = new Set(rows.map((row) => row.owner_id))
  for (const row of rows) {
    if (row.kind === 'billing') counts.historicalBillingRecords++
    if (['creative_topup', 'creative_video_topup'].includes(row.kind))
      counts.creativeEntitlements++
    if (legacyKinds.has(row.kind)) counts.legacyRecords++
    if (!parse(row.payload)) counts.malformedRecords++
  }
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_jobs'",
      )
      .get()
  ) {
    const jobs = db.prepare('SELECT owner_id,status FROM media_jobs').all()
    counts.mediaJobs = jobs.length
    counts.openMediaJobs = jobs.filter((job) =>
      ['queued', 'running'].includes(job.status),
    ).length
    for (const job of jobs) owners.add(job.owner_id)
  }
  const reasonCounts = {}
  for (const owner of owners) {
    const reasons = inspectLegacyObligations(db, owner)
    if (reasons.length) counts.ownersRequiringReview++
    for (const reason of reasons)
      reasonCounts[reason] = (reasonCounts[reason] || 0) + 1
  }
  if (counts.mappedBillingUsers)
    reasonCounts.MAPPED_BILLING_USERS_REQUIRE_PROVIDER_REVIEW =
      counts.mappedBillingUsers
  if (counts.historicalBillingRecords)
    reasonCounts.HISTORICAL_BILLING_REQUIRES_MIGRATION_REVIEW =
      counts.historicalBillingRecords
  if (counts.malformedRecords)
    reasonCounts.MALFORMED_RECORDS_REQUIRE_REVIEW = counts.malformedRecords
  return {
    schema: 'nexora.legacy-inventory.v1',
    readOnly: true,
    requiresHumanMigration: Object.keys(reasonCounts).length > 0,
    counts,
    reasonCounts,
    note: 'Aggregate local observations only; no provider access, fulfillment, refund, billing change, or migration performed. See operator process in scripts/legacy-inventory.mjs.',
  }
}

function main() {
  let db
  try {
    const args = process.argv.slice(2)
    if (
      args.length !== 2 ||
      args[0] !== '--database' ||
      !args[1] ||
      args[1] === ':memory:'
    )
      throw new Error('usage')
    db = new DatabaseSync(resolve(args[1]), { readOnly: true })
    db.exec('PRAGMA query_only=ON; BEGIN')
    const result = inventory(db)
    db.exec('ROLLBACK')
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = result.requiresHumanMigration ? 2 : 0
  } catch {
    // Never print input paths, raw errors, owner IDs, payloads, customer IDs, or credentials.
    console.error(
      JSON.stringify({
        readOnly: true,
        requiresHumanMigration: true,
        reason: 'INVENTORY_UNAVAILABLE_OR_AMBIGUOUS_SCHEMA',
        usage: 'node scripts/legacy-inventory.mjs --database PATH',
      }),
    )
    process.exitCode = 1
  } finally {
    db?.close()
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main()
