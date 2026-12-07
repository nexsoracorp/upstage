import { requireUser } from '@/lib/server/auth'
import { route } from '@/lib/server/http'
import { readMediaFile } from '@/lib/server/media-files'
export const runtime = 'nodejs'
export function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return route(async () => {
    const owner = requireUser(request).id
    const { id } = await context.params
    const { file, bytes } = await readMediaFile(owner, id)
    return new Response(bytes, {
      headers: {
        'Content-Type': file.type,
        'Content-Length': String(bytes.length),
        'Content-Disposition': `${new URL(request.url).searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${file.objectName}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    })
  })
}
