import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { closeDatabases, database, saveRecord } from './database'
import {
  downloadLegacyAsset,
  hasUnresolvedLegacyObligations,
  legacyArchive,
} from './legacy-obligations'
import { legacySourceHash } from '../../../scripts/legacy-inventory.mjs'
import { GET as listing } from '@/app/api/account/archive/route'
import { GET as textDownload } from '@/app/api/account/archive/assets/[id]/route'
import { GET as mediaDownload } from '@/app/api/account/archive/media/[id]/route'
import { saveMediaFile } from './media-files'

let folder: string
const token = 'ab'.repeat(32)
const a = 'owner-a',
  b = 'owner-b'
const request = (url: string, authenticated = true) =>
  new Request(`http://localhost${url}`, {
    headers: authenticated ? { cookie: `nexora_session=${token}` } : {},
  })
function seedAsset(owner = a, id = 'asset-a') {
  const value = {
    id,
    kind: 'ad_copy',
    language: 'ko-KR',
    channel: 'original channel',
    measurementMetric: 'revenue',
    claimsToVerify: ['Original claim ₩'],
    currentVersion: 2,
    versions: [
      {
        version: 1,
        title: '원문 title',
        body: 'Exact body\n₩50,000\n<script>not executable</script>',
        createdAt: '2026-01-01T00:00:00Z',
        reviewStatus: 'approved',
        approvedAt: '2026-01-02T00:00:00Z',
      },
      {
        version: 2,
        title: 'Later draft',
        body: 'Do not substitute',
        createdAt: '2026-01-03T00:00:00Z',
        reviewStatus: 'draft',
        approvedAt: null,
      },
    ],
  }
  saveRecord(owner, 'asset', id, value)
  return value
}
function jobsSchema() {
  database().exec(
    `CREATE TABLE media_jobs (id TEXT PRIMARY KEY, owner_id TEXT, project_id TEXT, version INTEGER, ratio TEXT, format TEXT, snapshot TEXT, request_key TEXT, status TEXT, output_file TEXT, error_code TEXT, created_at TEXT, updated_at TEXT, lease_until INTEGER)`,
  )
}
function job(
  id: string,
  owner: string,
  status: string,
  output: string | null = null,
) {
  database()
    .prepare(
      'INSERT INTO media_jobs(id,owner_id,project_id,version,status,output_file,created_at,snapshot,request_key) VALUES(?,?,?,?,?,?,?,?,?)',
    )
    .run(
      id,
      owner,
      'design',
      1,
      status,
      output,
      '2026-01-01',
      'PRIVATE_WORKER_SNAPSHOT',
      'PRIVATE_IDEMPOTENCY_KEY',
    )
}
function reconcile(owner: string, kind: string, id: string) {
  const row = database()
    .prepare('SELECT payload FROM records WHERE owner_id=? AND kind=? AND id=?')
    .get(owner, kind, id) as { payload: string }
  saveRecord(owner, 'legacy_reconciliation', `${kind}:${id}`, {
    sourceKind: kind,
    sourceId: id,
    sourceHash: legacySourceHash(kind, id, row.payload),
    outcome: 'customer_agreed_transfer',
    evidenceRef: 'restricted-case-reference',
    reviewedBy: 'operator',
    resolvedAt: '2026-01-01T00:00:00Z',
  })
}
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'legacy-archive-'))
  vi.stubEnv('NEXORA_DB_PATH', join(folder, 'fixture.sqlite'))
  vi.stubEnv('NEXORA_MEDIA_PATH', join(folder, 'media'))
  const db = database()
  for (const owner of [a, b])
    db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(
      owner,
      `${owner}@example.test`,
      'NEVER_EXPORT_PASSWORD_HASH',
      'en-US',
      '2026-01-01',
    )
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
    createHash('sha256').update(token).digest('hex'),
    a,
    '2099-01-01T00:00:00Z',
  )
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})

describe('historical archive', () => {
  it('returns only authenticated owner data, including retired weekly/diagnostic/design records, and allowlists nested fields', async () => {
    seedAsset()
    seedAsset(b, 'foreign-asset')
    saveRecord(b, 'profile', 'current', { name: 'FOREIGN_PROFILE' })
    saveRecord(a, 'profile', 'current', {
      name: 'Original business',
      currency: 'KRW',
      timeZone: 'Asia/Seoul',
      password_hash: 'INJECTED_SECRET',
    })
    saveRecord(a, 'assessment', 'check', {
      id: 'check',
      profileSnapshot: { name: 'Old business', token: 'NESTED_SECRET' },
      facts: [
        { description: 'Historical finding', secret: 'NESTED_FACT_SECRET' },
      ],
    })
    saveRecord(a, 'weekly_plan', 'week', {
      title: 'Original week',
      status: 'completed',
      assetLinks: [{ assetId: 'asset-a', version: 1, secret: 'LINK_SECRET' }],
    })
    saveRecord(a, 'image_project', 'design', {
      name: 'Saved design',
      versions: [
        {
          version: 1,
          headline: 'Approved headline',
          approvedAt: '2026-01-01',
          workerToken: 'WORKER_SECRET',
        },
      ],
    })
    saveRecord(a, 'legacy', 'current', {
      importedAt: '2025-01-01',
      locale: 'ko-KR',
      currency: 'KRW',
      data: {
        executionRecords: [
          {
            id: 'old-record',
            result_memo: 'Original imported result',
            time_zone: 'Asia/Seoul',
          },
        ],
        weeklyGoal: {
          title: 'Original imported goal',
          targetActions: ['original-action'],
        },
        scoreHistory: [
          {
            date: '2025-01-01',
            scores: { main_customer: 35, password: 'IMPORT_SCORE_SECRET' },
          },
        ],
        originalImport: { token: 'ARBITRARY_IMPORT_SECRET' },
      },
    })
    saveRecord(a, 'creative_topup', 'purchase', {
      scenes: 5,
      consumed: 0,
      expiresAt: '2020-01-01',
      refunded: false,
      paymentIntent: 'PRIVATE_PAYMENT_INTENT',
    })
    saveRecord(a, 'billing_lock', 'current', { token: 'PRIVATE_LOCK' })
    const before = database().prepare('SELECT total_changes() AS n').get()
    const response = await listing(
      request('/api/account/archive?owner=owner-b'),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    const output = await response.text()
    for (const visible of [
      'Original business',
      'KRW',
      'Asia/Seoul',
      'Historical finding',
      'Original week',
      'Approved headline',
      'creative_topup',
      'Original imported result',
      'Original imported goal',
      'main_customer',
    ])
      expect(output).toContain(visible)
    for (const secret of [
      'FOREIGN_PROFILE',
      'foreign-asset',
      'INJECTED_SECRET',
      'NESTED_SECRET',
      'NESTED_FACT_SECRET',
      'LINK_SECRET',
      'WORKER_SECRET',
      'PRIVATE_PAYMENT_INTENT',
      'PRIVATE_LOCK',
      'NEVER_EXPORT_PASSWORD_HASH',
      'IMPORT_SCORE_SECRET',
      'ARBITRARY_IMPORT_SECRET',
    ])
      expect(output).not.toContain(secret)
    expect(database().prepare('SELECT total_changes() AS n').get()).toEqual(
      before,
    )
    expect((await listing(request('/api/account/archive', false))).status).toBe(
      401,
    )
  })
  it('downloads the exact approved old version as inert text, never the newer draft or a foreign asset', async () => {
    seedAsset()
    seedAsset(b, 'foreign-asset')
    const response = await textDownload(
      request('/api/account/archive/assets/asset-a?version=1'),
      { params: Promise.resolve({ id: 'asset-a' }) },
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe(
      'text/plain; charset=utf-8',
    )
    expect(response.headers.get('content-security-policy')).toContain('sandbox')
    expect(await response.text()).toBe(
      '원문 title\n\nExact body\n₩50,000\n<script>not executable</script>\n\nLanguage: ko-KR\nChannel: original channel\nMeasurement metric: revenue\n\nClaims to verify:\n- Original claim ₩',
    )
    const attachment = await textDownload(
      request('/api/account/archive/assets/asset-a?version=1&download=1'),
      { params: Promise.resolve({ id: 'asset-a' }) },
    )
    expect(attachment.headers.get('content-disposition')).toContain(
      'attachment',
    )
    expect(() => downloadLegacyAsset(a, 'asset-a', 2)).toThrow(
      /previously approved/,
    )
    expect(() => downloadLegacyAsset(a, 'foreign-asset', 1)).toThrow(
      /not found/,
    )
    expect(() => downloadLegacyAsset(a, 'asset-a', NaN)).toThrow(
      /exact version/,
    )
    expect(
      (
        await textDownload(
          request('/api/account/archive/assets/asset-a?version=1e0'),
          { params: Promise.resolve({ id: 'asset-a' }) },
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await textDownload(
          request('/api/account/archive/assets/asset-a?version=1', false),
          { params: Promise.resolve({ id: 'asset-a' }) },
        )
      ).status,
    ).toBe(401)
  })
  it('serves original media bytes only to their owner and does not expose worker job secrets', async () => {
    const file = await saveMediaFile(a, Buffer.from('original-fixture-bytes'), {
      name: 'Original image',
      role: 'export',
      type: 'image/png',
      width: 1,
      height: 1,
    })
    const foreign = await saveMediaFile(b, Buffer.from('foreign'), {
      name: 'Private foreign image',
      role: 'photo',
      type: 'image/png',
      width: 1,
      height: 1,
    })
    jobsSchema()
    job('saved-job', a, 'succeeded', file.id)
    job('foreign-job', b, 'running')
    job('corrupt-cross-owner-output', a, 'succeeded', foreign.id)
    const archive = legacyArchive(a)
    expect(archive.files).toHaveLength(1)
    expect(archive.mediaJobs).toHaveLength(2)
    expect(
      archive.mediaJobs.find((item) => item.id === 'corrupt-cross-owner-output')
        ?.outputFileId,
    ).toBeNull()
    expect(JSON.stringify(archive)).not.toContain('PRIVATE_WORKER_SNAPSHOT')
    expect(JSON.stringify(archive)).not.toContain('PRIVATE_IDEMPOTENCY_KEY')
    const response = await mediaDownload(
      request(`/api/account/archive/media/${file.id}`),
      { params: Promise.resolve({ id: file.id }) },
    )
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('original-fixture-bytes')
    expect(
      (
        await mediaDownload(
          request(`/api/account/archive/media/${foreign.id}`),
          { params: Promise.resolve({ id: foreign.id }) },
        )
      ).status,
    ).toBe(404)
  })
})

describe('legacy rights guard', () => {
  it.each(['creative_topup', 'creative_video_topup'])(
    'blocks expired, consumed, claimed, and ambiguous %s rights without verified reconciliation',
    (kind) => {
      expect(hasUnresolvedLegacyObligations(a)).toBe(false)
      saveRecord(b, kind, 'other', { refunded: false })
      expect(hasUnresolvedLegacyObligations(a)).toBe(false)
      saveRecord(a, kind, 'grant', {
        id: 'grant',
        scenes: 5,
        consumed: 5,
        seconds: 30,
        claimed: true,
        delivered: true,
        expiresAt: '2020-01-01',
        refunded: false,
      })
      expect(hasUnresolvedLegacyObligations(a)).toBe(true)
      reconcile(a, kind, 'grant')
      expect(hasUnresolvedLegacyObligations(a)).toBe(false)
      saveRecord(a, kind, 'grant', { refunded: false, scenes: 10 })
      expect(hasUnresolvedLegacyObligations(a)).toBe(true)
      saveRecord(a, kind, 'grant', { refunded: true })
      expect(hasUnresolvedLegacyObligations(a)).toBe(true)
      saveRecord(a, kind, 'grant', {
        id: 'grant',
        scenes: 5,
        consumed: 0,
        packId: 'video-30',
        seconds: 30,
        expiresAt: '2020-01-01',
        paymentIntent: 'pi_historical',
        refunded: true,
      })
      expect(hasUnresolvedLegacyObligations(a)).toBe(false)
      saveRecord(a, kind, 'grant', { refunded: 'true' })
      expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    },
  )
  it('does not accept another owner’s reconciliation and fails closed on malformed records', () => {
    saveRecord(a, 'creative_topup', 'grant', { refunded: false })
    saveRecord(b, 'creative_topup', 'grant', { refunded: false })
    reconcile(b, 'creative_topup', 'grant')
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    database()
      .prepare(
        "UPDATE records SET payload='not-json' WHERE owner_id=? AND kind='creative_topup'",
      )
      .run(a)
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    expect(legacyArchive(a).unavailableRecords).toBe(1)
  })
  it('blocks active media work, failed undelivered work and unknown states without creating worker schema', () => {
    expect(hasUnresolvedLegacyObligations(a)).toBe(false)
    expect(
      database()
        .prepare("SELECT 1 FROM sqlite_master WHERE name='media_jobs'")
        .get(),
    ).toBeUndefined()
    jobsSchema()
    job('foreign', b, 'running')
    expect(hasUnresolvedLegacyObligations(a)).toBe(false)
    job('queued', a, 'queued')
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    database()
      .prepare("UPDATE media_jobs SET status='running' WHERE id='queued'")
      .run()
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    database()
      .prepare("UPDATE media_jobs SET status='failed' WHERE id='queued'")
      .run()
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    database()
      .prepare("UPDATE media_jobs SET status='unexpected' WHERE id='queued'")
      .run()
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
  })
  it('blocks reserved allowances, legacy schedules, pending commands and retired active records, but not closed historical plans', () => {
    saveRecord(a, 'weekly_plan', 'week', { status: 'completed' })
    expect(hasUnresolvedLegacyObligations(a)).toBe(false)
    saveRecord(a, 'weekly_plan', 'week', { status: 'in_progress' })
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    reconcile(a, 'weekly_plan', 'week')
    expect(hasUnresolvedLegacyObligations(a)).toBe(false)
    for (const [kind, value] of [
      ['image_allowance', { status: 'reserved' }],
      ['creative_schedule', { id: 'schedule' }],
      ['creative_billing_command', { state: 'pending' }],
      ['billing', { status: 'active' }],
      ['job', { status: 'running' }],
    ] as const) {
      saveRecord(a, kind, 'test', value)
      expect(hasUnresolvedLegacyObligations(a)).toBe(true)
      reconcile(a, kind, 'test')
      if (kind === 'job') expect(hasUnresolvedLegacyObligations(a)).toBe(true)
      database()
        .prepare('DELETE FROM records WHERE owner_id=? AND kind=?')
        .run(a, kind)
    }
    expect(hasUnresolvedLegacyObligations(a)).toBe(false)
  })
  it('fails closed for incompatible stored media schema and invalid owner', () => {
    database().exec('CREATE TABLE media_jobs (id TEXT)')
    expect(hasUnresolvedLegacyObligations(a)).toBe(true)
    expect(hasUnresolvedLegacyObligations('')).toBe(true)
    expect(() => downloadLegacyAsset(a, randomUUID(), 1)).toThrow(/not found/)
  })
})
