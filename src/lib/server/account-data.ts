import { join } from 'node:path'
import { unlinkSync } from 'node:fs'
import { authenticate } from './auth'
import {
  hasUnresolvedLegacyObligations,
  legacyArchive,
} from './legacy-obligations'
import { canDeleteBillingAccount } from './billing'
import { database, transaction } from './database'
import { HttpError, objectInput } from './errors'
import { mediaFile, mediaRoot, listMediaFiles } from './media-files'
import type { SessionUser } from './account-types'

// Billing sessions, service locks, session cookies and password hashes must never be exported.
const businessKinds = new Set([
  'growth_profile',
  'growth_profile_revision',
  'growth_campaign',
  'growth_revision',
  'growth_attempt',
  'growth_audit',
  'growth_export_receipt',
])
interface Entry {
  kind: string
  id: string
  payload: string
  created_at: string
}
export function personalData(user: SessionUser) {
  const historical = legacyArchive(user.id)
  const records = (
    database()
      .prepare(
        'SELECT kind,id,payload,created_at FROM records WHERE owner_id=? ORDER BY created_at,kind,id',
      )
      .all(user.id) as unknown as Entry[]
  )
    .filter((row) => businessKinds.has(row.kind))
    .map((row) => ({
      kind: row.kind,
      id: row.id,
      recordedAt: row.created_at,
      data: JSON.parse(row.payload) as unknown,
    }))
  return {
    schema: 'nexora.account-export.v1',
    exportedAt: new Date().toISOString(),
    account: { id: user.id, email: user.email, locale: user.locale },
    records: [...historical.records, ...records],
    historicalMediaJobs: historical.mediaJobs,
    unavailableHistoricalRecords: historical.unavailableRecords,
    files: listMediaFiles(user.id).map((file) => ({
      id: file.id,
      name: file.name,
      sha256: file.sha256,
      download: `/api/media/files/${encodeURIComponent(file.id)}`,
    })),
    note: 'Download private media separately while signed in, before deleting your account. This JSON is not proof of posting, payment or sales.',
  }
}

/** Filesystem work is durable across interruptions. The queue contains only opaque filenames, never credentials. */
function deletionSchema() {
  database().exec(
    'CREATE TABLE IF NOT EXISTS pending_media_deletions(object_name TEXT PRIMARY KEY)',
  )
}
export function drainDeletedFiles() {
  deletionSchema()
  const db = database()
  const rows = db
    .prepare('SELECT object_name FROM pending_media_deletions LIMIT 250')
    .all() as { object_name: string }[]
  for (const { object_name: name } of rows) {
    if (
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:png|jpg)$/i.test(name)
    )
      continue
    try {
      unlinkSync(join(mediaRoot(), name))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue
    }
    db.prepare('DELETE FROM pending_media_deletions WHERE object_name=?').run(
      name,
    )
  }
}
export async function deletePersonalData(user: SessionUser, raw: unknown) {
  const input = objectInput(raw)
  if (input.confirm !== 'DELETE')
    throw new HttpError(
      400,
      'CONFIRM_REQUIRED',
      'Type DELETE to confirm permanent deletion.',
    )
  const verified = await authenticate(
    { email: user.email, password: input.password },
    false,
  )
  if (verified.id !== user.id)
    throw new HttpError(403, 'REAUTH_REQUIRED', 'Sign in again.')
  const db = database()
  deletionSchema()
  const names = transaction(() => {
    if (
      !canDeleteBillingAccount(user.id) ||
      hasUnresolvedLegacyObligations(user.id)
    )
      throw new HttpError(
        409,
        'BILLING_REVIEW_REQUIRED',
        'Cancel any open subscriptions in the billing portal and refresh billing, or contact support before deleting this account. Nothing was deleted.',
      )
    if (
      db
        .prepare(
          "SELECT 1 FROM records WHERE owner_id=? AND kind='growth_attempt' AND json_extract(payload,'$.status')='running' LIMIT 1",
        )
        .get(user.id)
    )
      throw new HttpError(
        409,
        'GENERATION_RUNNING',
        'Wait for, or recover, the in-progress generation before deleting your account.',
      )
    const files = listMediaFiles(user.id).map(
      (file) => mediaFile(user.id, file.id).objectName,
    )
    for (const name of files)
      db.prepare(
        'INSERT OR IGNORE INTO pending_media_deletions(object_name) VALUES(?)',
      ).run(name)
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_jobs'",
        )
        .get()
    )
      db.prepare('DELETE FROM media_jobs WHERE owner_id=?').run(user.id)
    for (const table of [
      'account_tokens',
      'generation_keys',
      'records',
      'billing_customers',
    ])
      db.prepare(`DELETE FROM ${table} WHERE owner_id=?`).run(user.id)
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id)
    db.prepare('DELETE FROM users WHERE id=?').run(user.id)
    return files
  })
  drainDeletedFiles()
  const cleanupPending = names.some((name) =>
    db
      .prepare('SELECT 1 FROM pending_media_deletions WHERE object_name=?')
      .get(name),
  )
  return { deleted: true, cleanupPending }
}
