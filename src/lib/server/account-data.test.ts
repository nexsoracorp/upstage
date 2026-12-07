import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { authenticate, currentUser, sessionCookie } from './auth'
import { closeDatabases, database, saveRecord } from './database'
import { personalData, deletePersonalData } from './account-data'
import { completeAccountToken } from './account-email'
import { createHash } from 'node:crypto'
const password = 'local-test-password-not-a-secret'
let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'nexora-account-'))
  vi.stubEnv('NEXORA_DB_PATH', join(folder, 'test.sqlite'))
  vi.stubEnv('NEXORA_MEDIA_PATH', join(folder, 'media'))
})
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})
it('exports only the signed-in account and excludes auth/billing secrets', async () => {
  const a = await authenticate({ email: 'one@example.test', password }, true),
    b = await authenticate({ email: 'two@example.test', password }, true)
  saveRecord(a.id, 'profile', 'current', {
    name: 'Owner A',
    providerSecret: 'private-old-provider',
  })
  saveRecord(b.id, 'profile', 'current', { name: 'Owner B' })
  saveRecord(a.id, 'billing_lock', 'current', { token: 'private-lock' })
  saveRecord(a.id, 'growth_refund', 'ref1', { id: 'private-refund' })
  saveRecord(a.id, 'growth_invoice', 'inv1', { id: 'private-invoice' })
  saveRecord(a.id, 'growth_export_receipt', 'mine', {
    hash: 'my-approved-export',
  })
  const out = JSON.stringify(personalData(a))
  expect(out).toContain('my-approved-export')
  expect(out).toContain('Owner A')
  for (const secret of [
    'Owner B',
    'private-lock',
    'private-invoice',
    'private-refund',
    'private-old-provider',
    password,
    'password_hash',
  ])
    expect(out).not.toContain(secret)
})
it('refuses wrong password and unresolved historical billing without deleting data', async () => {
  const a = await authenticate({ email: 'legacy@example.test', password }, true)
  const db = database()
  await expect(
    deletePersonalData(a, {
      confirm: 'DELETE',
      password: 'incorrect-old-password',
    }),
  ).rejects.toMatchObject({ status: 401 })
  db.prepare(
    'INSERT INTO billing_customers(owner_id,customer_id) VALUES(?,?)',
  ).run(a.id, 'cus_legacy')
  await expect(
    deletePersonalData(a, { confirm: 'DELETE', password }),
  ).rejects.toMatchObject({ status: 409 })
  expect(db.prepare('SELECT id FROM users WHERE id=?').get(a.id)).toBeTruthy()
})
it('revokes sessions, removes owned media and records, preserves another account', async () => {
  const a = await authenticate(
      { email: 'eraseme@example.test', password },
      true,
    ),
    b = await authenticate({ email: 'keepme@example.test', password }, true)
  const req = new Request('http://localhost/')
  const cookie = sessionCookie(req, a.id).split(';')[0]
  const authenticated = new Request(req, { headers: { cookie } })
  expect(currentUser(authenticated)?.id).toBe(a.id)
  const id = randomUUID(),
    name = `${id}.png`,
    media = join(folder, 'media')
  mkdirSync(media)
  writeFileSync(join(media, name), 'sample')
  saveRecord(a.id, 'media_file', id, {
    id,
    objectName: name,
    type: 'image/png',
  })
  saveRecord(b.id, 'profile', 'current', { name: 'preserved' })
  expect(await deletePersonalData(a, { confirm: 'DELETE', password })).toEqual({
    deleted: true,
    cleanupPending: false,
  })
  expect(currentUser(authenticated)).toBeNull()
  expect(existsSync(join(media, name))).toBe(false)
  expect(personalData(b).records[0].data).toEqual({ name: 'preserved' })
})
it('honors an existing reset token once and invalidates prior sessions', async () => {
  const a = await authenticate({ email: 'reset@example.test', password }, true)
  const req = new Request('http://localhost/')
  const cookie = sessionCookie(req, a.id).split(';')[0]
  const token = '12'.repeat(32),
    digest = createHash('sha256').update(token).digest('hex')
  database()
    .prepare('INSERT INTO account_tokens VALUES(?,?,?,?,?)')
    .run(digest, a.id, 'reset', Date.now() + 60000, Date.now())
  const input = { token, purpose: 'reset', password: 'new-long-password' }
  await completeAccountToken(input)
  await expect(completeAccountToken(input)).rejects.toMatchObject({
    code: 'INVALID_TOKEN',
  })
  expect(currentUser(new Request(req, { headers: { cookie } }))).toBeNull()
  expect(
    (await authenticate({ email: a.email, password: input.password }, false))
      .id,
  ).toBe(a.id)
})
