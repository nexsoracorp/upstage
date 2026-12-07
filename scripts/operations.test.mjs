import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  rmSync,
  appendFileSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createLocalBackup } from './backup-local.mjs'
import { verifyBackup, restoreBackupCopy } from './verify-backup.mjs'
import { migrationConnection } from './migration-connection.mjs'

test('SQLite WAL backup restores a committed campaign into a NEW private directory; detects corruption', async () => {
  const root = mkdtempSync(join(tmpdir(), 'growth-restore-')),
    dbPath = join(root, 'live.sqlite'),
    target = join(root, 'backup'),
    dest = join(root, 'restored')
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(
      `PRAGMA journal_mode=WAL; CREATE TABLE records(owner_id TEXT,kind TEXT,payload TEXT); INSERT INTO records VALUES('synthetic-owner','growth_campaign','{"version":2}');`,
    )
    await createLocalBackup({ dbPath, destination: target })
    await verifyBackup(target)
    await restoreBackupCopy(target, dest)
    const copy = new DatabaseSync(join(dest, 'nexora.sqlite'), {
      readOnly: true,
    })
    try {
      assert.equal(
        copy.prepare('SELECT payload FROM records').get().payload,
        '{"version":2}',
      )
    } finally {
      copy.close()
    }
    await assert.rejects(restoreBackupCopy(target, dest))
    appendFileSync(join(target, 'database.sqlite'), 'corrupt-copy')
    await assert.rejects(verifyBackup(target), /checksum/)
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
test('no unconfirmed migration or TLS downgrade via URI flags', () => {
  assert.throws(() => migrationConnection({}))
  assert.throws(() =>
    migrationConnection({
      NEXORA_MIGRATION_CONFIRMED: 'true',
      SUPABASE_DATABASE_URL:
        'postgresql://test:demo@localhost/test?sslmode=no-verify',
    }),
  )
  assert.equal(
    migrationConnection({
      NEXORA_MIGRATION_CONFIRMED: 'true',
      SUPABASE_DATABASE_URL: 'postgresql://localhost/test',
    }).ssl.rejectUnauthorized,
    true,
  )
})

test('rejects an otherwise valid database backup whose manifest omits a referenced photo', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nexora-photo-backup-')),
    dbPath = join(root, 'live.sqlite'),
    dest = join(root, 'backup')
  const db = new DatabaseSync(dbPath)
  try {
    const { createHash, randomUUID } = await import('node:crypto')
    const id = randomUUID(),
      data = Buffer.from('synthetic-private-bytes'),
      objectName = id + '.png'
    mkdirSync(join(root, 'media'))
    writeFileSync(join(root, 'media', objectName), data)
    db.exec('CREATE TABLE records(kind TEXT,payload TEXT)')
    db.prepare('INSERT INTO records VALUES(?,?)').run(
      'media_file',
      JSON.stringify({
        id,
        objectName,
        bytes: data.length,
        type: 'image/png',
        sha256: createHash('sha256').update(data).digest('hex'),
      }),
    )
    await createLocalBackup({ dbPath, destination: dest })
    await verifyBackup(dest)
    const path = join(dest, 'manifest.json'),
      m = JSON.parse(readFileSync(path))
    m.files = []
    writeFileSync(path, JSON.stringify(m))
    await assert.rejects(verifyBackup(dest), /Manifest/)
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
