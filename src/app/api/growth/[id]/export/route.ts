import { requireUser } from '@/lib/server/auth'
import { route } from '@/lib/server/http'
import { HttpError } from '@/lib/server/errors'
import { growthExport } from '@/lib/growth/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return route(async () => {
    const user = requireUser(request),
      { id } = await context.params
    const value = new URL(request.url).searchParams.get('version')
    if (
      !value ||
      !/^[1-9][0-9]*$/.test(value) ||
      !Number.isSafeInteger(Number(value))
    )
      throw new HttpError(
        400,
        'INVALID_INPUT',
        'Specify the approved package version.',
      )
    const exported = growthExport(user.id, id, Number(value))
    // Exact UTF-8 bytes match the approved SHA; attachment avoids app-origin execution.
    const filename = exported.filename.replace(/[^A-Za-z0-9._-]/g, '_')
    return new Response(Buffer.from(exported.body, 'utf8'), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, private',
        Pragma: 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'X-Package-SHA256': exported.hash,
        'Content-Security-Policy':
          "sandbox allow-scripts allow-downloads; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'",
        'Referrer-Policy': 'no-referrer',
      },
    })
  })
}
