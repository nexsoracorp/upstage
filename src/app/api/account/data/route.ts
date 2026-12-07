import { requireUser } from '@/lib/server/auth'
import { personalData } from '@/lib/server/account-data'
import { json, route } from '@/lib/server/http'
export const runtime = 'nodejs'
export function GET(request: Request) {
  return route(() =>
    json(personalData(requireUser(request)), 200, {
      'Content-Disposition': 'attachment; filename="nexora-account.json"',
    }),
  )
}
