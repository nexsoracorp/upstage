import { requireUser } from '@/lib/server/auth'
import { json, readJson, route } from '@/lib/server/http'
import { growthCommand, growthWorkspace } from '@/lib/growth/service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export function GET(request: Request) {
  return route(() => json(growthWorkspace(requireUser(request).id)))
}
export function POST(request: Request) {
  return route(async () => {
    const user = requireUser(request)
    return json(await growthCommand(user.id, await readJson(request)))
  })
}
