import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeDatabases,
  database,
  getRecord,
  saveRecord,
} from '@/lib/server/database'
import {
  listMediaFiles,
  MAX_OWNER_PHOTOS,
  MAX_TOTAL_MEDIA_BYTES,
  MAX_UPLOAD_BYTES,
  mediaRoot,
  readMediaFile,
  saveMediaFile,
  uploadImage,
  type MediaFile,
} from '@/lib/server/media-files'
import { GET as getFile } from '@/app/api/media/files/[id]/route'
import { POST as postFile } from '@/app/api/media/files/route'
import { MAX_CAMPAIGN_PHOTO_BYTES, resolveCampaignPhoto } from './photo'

let folder: string
const owner = 'photo-owner',
  other = 'other-owner',
  token = 'a'.repeat(64)
const originalEnv = {
  db: process.env.NEXORA_DB_PATH,
  media: process.env.NEXORA_MEDIA_PATH,
  origin: process.env.APP_ORIGIN,
}

async function raster(
  format: 'png' | 'jpeg' | 'webp' = 'png',
  width = 120,
  height = 80,
) {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 10, g: 100, b: 220, alpha: 0.5 },
    },
  })
    [format]()
    .toBuffer()
}
function multipart(
  bytes: Buffer,
  origin = 'http://localhost:3000',
  role = 'photo',
) {
  const form = new FormData()
  form.set(
    'file',
    new File([new Uint8Array(bytes)], 'product.png', { type: 'image/png' }),
  )
  form.set('role', role)
  return new Request('http://localhost:3000/api/media/files', {
    method: 'POST',
    headers: { cookie: `nexora_session=${token}`, origin },
    body: form,
  })
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'growth-photo-test-'))
  process.env.NEXORA_DB_PATH = join(folder, 'test.sqlite')
  process.env.NEXORA_MEDIA_PATH = join(folder, 'media')
  process.env.APP_ORIGIN = 'http://localhost:3000'
  for (const id of [owner, other])
    database()
      .prepare(
        'INSERT INTO users(id,email,password_hash,locale,created_at) VALUES(?,?,?,?,?)',
      )
      .run(
        id,
        `${id}@example.test`,
        'unused',
        'en-US',
        new Date().toISOString(),
      )
  database()
    .prepare(
      'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',
    )
    .run(
      createHash('sha256').update(token).digest('hex'),
      owner,
      '2099-01-01T00:00:00.000Z',
    )
})
afterEach(async () => {
  vi.unstubAllGlobals()
  closeDatabases()
  for (const [key, value] of Object.entries({
    NEXORA_DB_PATH: originalEnv.db,
    NEXORA_MEDIA_PATH: originalEnv.media,
    APP_ORIGIN: originalEnv.origin,
  })) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await rm(folder, { recursive: true, force: true })
})

describe('private product photo uploads', () => {
  it.each(['png', 'jpeg', 'webp'] as const)(
    'safely accepts %s, normalizes it, and preserves owner-only reads',
    async (format) => {
      const file = await uploadImage(
        owner,
        await raster(format),
        '../unsafe\nname',
        'photo',
      )
      expect(file.type).toBe('image/png')
      expect(file.name).toBe('..unsafename')
      expect(file.width).toBe(120)
      expect(file.height).toBe(80)
      expect((await readMediaFile(owner, file.id)).bytes.length).toBe(
        file.bytes,
      )
      await expect(readMediaFile(other, file.id)).rejects.toMatchObject({
        status: 404,
      })
      await expect(readMediaFile(owner, '../secret')).rejects.toMatchObject({
        status: 404,
      })
    },
  )
  it('rejects unsupported, corrupt, oversized and excessive-dimension uploads without records', async () => {
    await expect(
      uploadImage(owner, Buffer.from('<svg/>'), 'bad.svg', 'photo'),
    ).rejects.toMatchObject({ status: 415 })
    await expect(
      uploadImage(owner, Buffer.from([255, 216, 255, 1]), 'bad.jpg', 'photo'),
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' })
    await expect(
      uploadImage(
        owner,
        Buffer.alloc(MAX_UPLOAD_BYTES + 1),
        'big.png',
        'photo',
      ),
    ).rejects.toMatchObject({ status: 413 })
    await expect(
      uploadImage(owner, await raster('png', 6001, 1), 'wide.png', 'photo'),
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' })
    const frames = Buffer.concat([
      Buffer.alloc(4 * 2 * 3, 0),
      Buffer.alloc(4 * 2 * 3, 255),
    ])
    const animated = await sharp(frames, {
      raw: { width: 4, height: 4, channels: 3, pageHeight: 2 },
    })
      .webp({ loop: 0, delay: [100, 100] })
      .toBuffer()
    expect((await sharp(animated).metadata()).pages).toBe(2)
    await expect(
      uploadImage(owner, animated, 'animated.webp', 'photo'),
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' })
    expect(listMediaFiles(owner)).toEqual([])
  })
  it('enforces authenticated upload, origin and role guards', async () => {
    const bytes = await raster()
    expect((await postFile(multipart(bytes, 'http://evil.test'))).status).toBe(
      403,
    )
    const unauth = multipart(bytes)
    unauth.headers.delete('cookie')
    expect((await postFile(unauth)).status).toBe(401)
    expect((await postFile(multipart(bytes, undefined, 'export'))).status).toBe(
      400,
    )
    const response = await postFile(multipart(bytes))
    expect(response.status).toBe(201)
    const { file } = await response.json()
    const read = await getFile(
      new Request(`http://localhost:3000/api/media/files/${file.id}`, {
        headers: { cookie: `nexora_session=${token}` },
      }),
      { params: Promise.resolve({ id: file.id }) },
    )
    expect(read.status).toBe(200)
    expect(read.headers.get('cache-control')).toBe('private, no-store')
    expect(read.headers.get('x-content-type-options')).toBe('nosniff')
  })
  it('checks count quota transactionally and cleans up a losing concurrent upload', async () => {
    const bytes = await raster()
    const initial = await uploadImage(owner, bytes, 'first', 'photo')
    for (let i = 1; i < MAX_OWNER_PHOTOS - 1; i++) {
      const id = randomUUID()
      saveRecord(owner, 'media_file', id, {
        ...initial,
        id,
        objectName: `${id}.png`,
      })
    }
    const results = await Promise.allSettled([
      uploadImage(owner, bytes, 'one', 'photo'),
      uploadImage(owner, bytes, 'two', 'photo'),
    ])
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1)
    expect(listMediaFiles(owner)).toHaveLength(MAX_OWNER_PHOTOS)
    expect(await readdir(mediaRoot())).toHaveLength(2)
    expect((await readMediaFile(owner, initial.id)).bytes).toEqual(bytes)
  })
  it('blocks byte and shared storage exhaustion but keeps old reads accessible', async () => {
    const initial = await uploadImage(owner, await raster(), 'first', 'logo')
    const id = randomUUID()
    saveRecord(other, 'media_file', id, {
      ...initial,
      id,
      objectName: `${id}.png`,
      bytes: MAX_TOTAL_MEDIA_BYTES,
    })
    await expect(
      uploadImage(owner, await raster(), 'second', 'photo'),
    ).rejects.toMatchObject({ code: 'PHOTO_STORAGE_FULL' })
    expect((await readMediaFile(owner, initial.id)).file.id).toBe(initial.id)
    database().prepare('DELETE FROM records WHERE owner_id=?').run(other)
    saveRecord(owner, 'media_file', id, {
      ...initial,
      id,
      objectName: `${id}.png`,
      bytes: 200 * 1024 * 1024,
    })
    await expect(
      uploadImage(owner, await raster(), 'second', 'photo'),
    ).rejects.toMatchObject({ code: 'PHOTO_STORAGE_QUOTA' })
  })
  it('detects tampered objects and rejects symlink reads', async () => {
    const first = await uploadImage(owner, await raster(), 'first', 'photo')
    await writeFile(
      join(mediaRoot(), first.objectName),
      Buffer.alloc(first.bytes),
    )
    await expect(readMediaFile(owner, first.id)).rejects.toMatchObject({
      code: 'FILE_UNAVAILABLE',
    })
    const second = await uploadImage(owner, await raster(), 'second', 'photo')
    await rm(join(mediaRoot(), second.objectName))
    const outside = join(folder, 'outside.png')
    await writeFile(outside, await raster())
    await symlink(outside, join(mediaRoot(), second.objectName))
    await expect(readMediaFile(owner, second.id)).rejects.toMatchObject({
      code: 'FILE_UNAVAILABLE',
    })
  })
})

describe('read-only campaign photo resolution', () => {
  it('returns a bounded stable local JPEG data URL without fetching or modifying the original', async () => {
    const bytes = await raster('png', 1600, 900)
    const file = await uploadImage(owner, bytes, 'product', 'photo')
    const fetch = vi.fn(() => {
      throw new Error('No external fetch allowed')
    })
    vi.stubGlobal('fetch', fetch)
    const before = getRecord<MediaFile>(owner, 'media_file', file.id)
    const photo = await resolveCampaignPhoto(owner, file.id)
    expect(await resolveCampaignPhoto(owner, file.id)).toEqual(photo)
    expect(photo.width).toBe(500)
    expect(photo.height).toBe(281)
    const optimized = Buffer.from(photo.dataUrl.split(',')[1], 'base64')
    expect(photo.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(photo.bytes).toBe(optimized.length)
    expect(photo.bytes).toBeLessThanOrEqual(MAX_CAMPAIGN_PHOTO_BYTES)
    expect(photo.checksum).toBe(
      createHash('sha256').update(optimized).digest('hex'),
    )
    expect((await sharp(optimized).metadata()).format).toBe('jpeg')
    expect(getRecord(owner, 'media_file', file.id)).toEqual(before)
    expect((await readMediaFile(owner, file.id)).bytes).toEqual(bytes)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('keeps legacy JPEG/logo records accessible and forbids foreign owners or export files', async () => {
    const bytes = await raster('jpeg')
    const legacy = await saveMediaFile(owner, bytes, {
      name: 'old logo',
      role: 'logo',
      type: 'image/jpeg',
      width: 120,
      height: 80,
    })
    expect((await resolveCampaignPhoto(owner, legacy.id)).width).toBe(120)
    await expect(resolveCampaignPhoto(other, legacy.id)).rejects.toMatchObject({
      status: 404,
    })
    const exported = await saveMediaFile(owner, bytes, {
      name: 'old export',
      role: 'export',
      type: 'image/jpeg',
      width: 120,
      height: 80,
    })
    expect((await readMediaFile(owner, exported.id)).bytes).toEqual(bytes)
    await expect(
      resolveCampaignPhoto(owner, exported.id),
    ).rejects.toMatchObject({ code: 'PRODUCT_PHOTO_REQUIRED' })
  })
  it('rejects a corrupt legacy image even if its stored digest matches', async () => {
    const legacy = await saveMediaFile(owner, Buffer.from('not an image'), {
      name: 'old',
      role: 'photo',
      type: 'image/png',
      width: 1,
      height: 1,
    })
    await expect(resolveCampaignPhoto(owner, legacy.id)).rejects.toMatchObject({
      code: 'INVALID_PRODUCT_PHOTO',
    })
  })
})
