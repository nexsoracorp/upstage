import { requireUser } from '@/lib/server/auth'
import { route } from '@/lib/server/http'
import { downloadLegacyAsset } from '@/lib/server/legacy-obligations'
export const runtime = 'nodejs'
export function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return route(async () => {
    const owner = requireUser(request).id
    const { id } = await context.params
    const rawVersion = new URL(request.url).searchParams.get('version')
    const file = downloadLegacyAsset(
      owner,
      id,
      rawVersion && /^[1-9]\d*$/.test(rawVersion) ? Number(rawVersion) : NaN,
    )
    return new Response(file.body, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `${new URL(request.url).searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${file.filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  })
}
