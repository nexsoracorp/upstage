import { requireUser, limit } from '@/lib/server/auth'
import {
  billingSummary,
  requireEmptyBillingInput,
  syncBilling,
} from '@/lib/server/billing'
import { json, readJson, route } from '@/lib/server/http'
export const runtime = 'nodejs'
export function POST(request: Request) {
  return route(async () => {
    const user = requireUser(request)
    requireEmptyBillingInput(await readJson(request))
    limit(`billing-refresh:${user.id}`, 10, 60_000)
    await syncBilling(user.id)
    return json({ billing: billingSummary(user.id) })
  })
}
