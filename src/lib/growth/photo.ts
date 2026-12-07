import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { readMediaFile } from '@/lib/server/media-files'
import { HttpError } from '@/lib/server/errors'

export const MAX_CAMPAIGN_PHOTO_BYTES = 70 * 1024
export const MAX_CAMPAIGN_PHOTO_SIDE = 500
/** Local raster for approval/export only. Never include this object in an LLM payload. */
export interface SafePhoto {
  id: string
  dataUrl: string
  checksum: string
  width: number
  height: number
  mimeType: 'image/jpeg'
  bytes: number
}

/** Read-only: no URL fetching, storage mutations, provider calls or quota consumption. */
export async function resolveCampaignPhoto(
  owner: string,
  id: string,
): Promise<SafePhoto> {
  const { file, bytes } = await readMediaFile(owner, id)
  if (file.role !== 'photo' && file.role !== 'logo')
    throw new HttpError(
      400,
      'PRODUCT_PHOTO_REQUIRED',
      'Choose an uploaded product photo or logo, not an export.',
    )
  try {
    const image = sharp(bytes, {
      limitInputPixels: 16_000_000,
      failOn: 'warning',
    })
    const meta = await image.metadata()
    if (
      !['png', 'jpeg'].includes(meta.format || '') ||
      (meta.pages ?? 1) !== 1 ||
      !meta.width ||
      !meta.height ||
      meta.width > 6000 ||
      meta.height > 6000
    )
      throw new Error()
    // Preserve aspect ratio and all content. White matte makes transparency deterministic.
    // Fixed settings and no metadata/timestamps yield a stable checksum for unchanged bytes.
    for (const side of [MAX_CAMPAIGN_PHOTO_SIDE, 400, 300, 200, 100]) {
      const result = await image
        .clone()
        .rotate()
        .resize({
          width: side,
          height: side,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .toColourspace('srgb')
        .jpeg({ quality: 75, chromaSubsampling: '4:2:0', progressive: false })
        .toBuffer({ resolveWithObject: true })
      if (result.data.length <= MAX_CAMPAIGN_PHOTO_BYTES)
        return {
          id: file.id,
          dataUrl: `data:image/jpeg;base64,${result.data.toString('base64')}`,
          checksum: createHash('sha256').update(result.data).digest('hex'),
          width: result.info.width,
          height: result.info.height,
          mimeType: 'image/jpeg',
          bytes: result.data.length,
        }
    }
    throw new Error()
  } catch {
    throw new HttpError(
      400,
      'INVALID_PRODUCT_PHOTO',
      'The product photo could not be prepared safely. Choose another still image.',
    )
  }
}
