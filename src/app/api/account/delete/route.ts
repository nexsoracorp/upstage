import { logout, requireUser } from '@/lib/server/auth'
import { deletePersonalData } from '@/lib/server/account-data'
import { json, readJson, route } from '@/lib/server/http'
export const runtime = 'nodejs'
export function POST(request: Request) {
  return route(async () => {
    const user = requireUser(request),
      input = await readJson(request)
    const result = await deletePersonalData(user, input)
    return json(result, result.cleanupPending ? 202 : 200, {
      'Set-Cookie': logout(request),
    })
  })
}
