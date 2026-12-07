import { requireUser } from '@/lib/server/auth'
import { json, route } from '@/lib/server/http'
import { legacyArchive } from '@/lib/server/legacy-obligations'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export function GET(request: Request) {
  return route(() => json(legacyArchive(requireUser(request).id)))
}
