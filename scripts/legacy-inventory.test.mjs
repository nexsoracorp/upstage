import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  inspectLegacyObligations,
  inventory,
  legacySourceHash,
} from './legacy-inventory.mjs'
const script = resolve('scripts/legacy-inventory.mjs')
function fixture() {
  const folder = mkdtempSync(join(tmpdir(), 'legacy-inventory-')),
    path = join(folder, 'fixture.sqlite')
  const db = new DatabaseSync(path)
  db.exec(
    `CREATE TABLE users(id TEXT); CREATE TABLE billing_customers(owner_id TEXT,customer_id TEXT); CREATE TABLE records(owner_id TEXT,kind TEXT,id TEXT,payload TEXT,created_at TEXT);`,
  )
  db.prepare('INSERT INTO users VALUES(?)').run('PRIVATE_OWNER_ID')
  const put = (kind, id, value, owner = 'PRIVATE_OWNER_ID') =>
    db
      .prepare('INSERT INTO records VALUES(?,?,?,?,?)')
      .run(owner, kind, id, JSON.stringify(value), '2026-01-01')
  return { folder, path, db, put }
}
const invoke = (path) =>
  spawnSync(process.execPath, [script, '--database', path], {
    encoding: 'utf8',
  })
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex')

test('clean fixture passes without DB mutation; absent DB is never created', () => {
  const { folder, path, db } = fixture()
  try {
    db.close()
    const before = hash(path),
      files = readdirSync(folder)
    const result = invoke(path)
    assert.equal(result.status, 0)
    assert.equal(JSON.parse(result.stdout).requiresHumanMigration, false)
    assert.equal(hash(path), before)
    assert.deepEqual(readdirSync(folder), files)
    const absent = invoke(join(folder, 'absent.sqlite'))
    assert.equal(absent.status, 1)
    assert.deepEqual(readdirSync(folder), files)
    assert.doesNotMatch(absent.stderr, /absent\.sqlite/)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
test('historical billing, mapped users, open jobs and entitlements all require human migration with no PII', () => {
  const { folder, path, db, put } = fixture()
  try {
    db.prepare('INSERT INTO billing_customers VALUES(?,?)').run(
      'PRIVATE_OWNER_ID',
      'PRIVATE_CUSTOMER_ID',
    )
    put('billing', 'current', {
      status: 'canceled',
      paymentIntent: 'PRIVATE_PAYMENT',
      email: 'private@example.test',
    })
    put('creative_topup', 'PRIVATE_CHECKOUT_ID', {
      scenes: 5,
      consumed: 5,
      expiresAt: '2020-01-01',
      refunded: false,
    })
    db.exec(
      'CREATE TABLE media_jobs(id TEXT,owner_id TEXT,status TEXT,output_file TEXT)',
    )
    db.prepare('INSERT INTO media_jobs VALUES(?,?,?,?)').run(
      'PRIVATE_JOB_ID',
      'PRIVATE_OWNER_ID',
      'running',
      null,
    )
    db.close()
    const before = hash(path)
    const result = invoke(path),
      output = JSON.parse(result.stdout)
    assert.equal(result.status, 2)
    assert.equal(output.readOnly, true)
    assert.equal(output.counts.mappedBillingUsers, 1)
    assert.equal(output.counts.historicalBillingRecords, 1)
    assert.equal(output.counts.creativeEntitlements, 1)
    assert.equal(output.counts.openMediaJobs, 1)
    for (const reason of [
      'MAPPED_BILLING_USERS_REQUIRE_PROVIDER_REVIEW',
      'HISTORICAL_BILLING_REQUIRES_MIGRATION_REVIEW',
      'UNRECONCILED_CREATIVE_ENTITLEMENT',
      'MEDIA_JOB_OPEN',
    ])
      assert.equal(output.reasonCounts[reason], 1)
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /PRIVATE_|private@example|fixture\.sqlite/,
    )
    assert.equal(hash(path), before)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
test('source-bound reconciliation is owner-scoped and invalidated by changed stored payload', () => {
  const { folder, db, put } = fixture()
  try {
    const kind = 'creative_video_topup',
      id = 'video'
    const value = {
      seconds: 30,
      claimed: true,
      expiresAt: '2020-01-01',
      refunded: false,
    }
    put(kind, id, value)
    const note = {
      sourceKind: kind,
      sourceId: id,
      sourceHash: legacySourceHash(kind, id, JSON.stringify(value)),
      outcome: 'delivered',
      evidenceRef: 'restricted-case',
      reviewedBy: 'operator',
      resolvedAt: '2026-01-01T00:00:00Z',
    }
    put('legacy_reconciliation', `${kind}:${id}`, note, 'OTHER_OWNER')
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [
      'UNRECONCILED_CREATIVE_ENTITLEMENT',
    ])
    put('legacy_reconciliation', `${kind}:${id}`, note)
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [])
    db.prepare('UPDATE records SET payload=? WHERE kind=?').run(
      JSON.stringify({ ...value, seconds: 60 }),
      kind,
    )
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [
      'UNRECONCILED_CREATIVE_ENTITLEMENT',
    ])
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
test('ambiguous source schemas and malformed payloads fail closed without exposing source values', () => {
  const { folder, db, put } = fixture()
  try {
    put('creative_topup', 'bad', null)
    assert.equal(inventory(db).requiresHumanMigration, true)
    db.exec('CREATE TABLE media_jobs(id TEXT)')
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [
      'LEGACY_STORAGE_REVIEW_REQUIRED',
    ])
    assert.throws(() => inventory(db))
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
test('active work cannot be erased by an operator note and succeeded media must be owned', () => {
  const { folder, db, put } = fixture()
  try {
    db.exec(
      'CREATE TABLE media_jobs(id TEXT,owner_id TEXT,status TEXT,output_file TEXT)',
    )
    const job = {
      id: 'job',
      owner_id: 'PRIVATE_OWNER_ID',
      status: 'running',
      output_file: null,
    }
    db.prepare('INSERT INTO media_jobs VALUES(?,?,?,?)').run(
      job.id,
      job.owner_id,
      job.status,
      job.output_file,
    )
    put('legacy_reconciliation', 'media_job:job', {
      sourceKind: 'media_job',
      sourceId: 'job',
      sourceHash: legacySourceHash('media_job', 'job', JSON.stringify(job)),
      outcome: 'delivered',
      evidenceRef: 'case',
      reviewedBy: 'operator',
      resolvedAt: '2026-01-01',
    })
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [
      'MEDIA_JOB_OPEN',
    ])
    db.exec("UPDATE media_jobs SET status='succeeded',output_file='file'")
    put('media_file', 'file', { id: 'file' }, 'OTHER_OWNER')
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [
      'UNRECONCILED_MEDIA_JOB',
    ])
    put('media_file', 'file', { id: 'file' })
    assert.deepEqual(inspectLegacyObligations(db, 'PRIVATE_OWNER_ID'), [])
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
