import type { ProviderConfig } from '../server/provider'
export interface RuntimeConfig {
  provider: ProviderConfig
  inputRate: number
  outputRate: number
  maxCall: number
  budget: number
}
function positive(name: string) {
  const raw = process.env[name]?.trim()
  const n = Number(raw)
  return raw && Number.isFinite(n) && n > 0 && n <= 1e9 ? n : null
}
/** Shared by the runtime and checkout. Server-only; never serialize the returned provider key. */
export function runtimeConfig(): RuntimeConfig | null {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase()
  if (provider !== 'openai' && provider !== 'google') return null
  const key = process.env.AI_API_KEY?.trim(),
    model = process.env.AI_MODEL?.trim(),
    baseUrl = process.env.AI_BASE_URL?.trim()
  const inputRate = positive('GROWTH_INPUT_KRW_PER_MILLION_TOKENS'),
    outputRate = positive('GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS'),
    maxCall = positive('GROWTH_MAX_CALL_KRW'),
    budget = positive('GROWTH_PERIOD_BUDGET_KRW')
  if (!key || !model || !inputRate || !outputRate || !maxCall || !budget)
    return null
  const maxOutputTokens = Number(process.env.AI_MAX_OUTPUT_TOKENS ?? 4000),
    timeoutMs = Number(process.env.AI_TIMEOUT_MS ?? 60000)
  if (
    !Number.isInteger(maxOutputTokens) ||
    maxOutputTokens < 1000 ||
    maxOutputTokens > 16000 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 5000 ||
    timeoutMs > 120000
  )
    return null
  if (baseUrl) {
    try {
      const url = new URL(baseUrl)
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        return null
    } catch {
      return null
    }
  }
  return {
    provider: {
      provider,
      key,
      model,
      maxOutputTokens,
      timeoutMs,
      ...(baseUrl ? { baseUrl } : {}),
    },
    inputRate,
    outputRate,
    maxCall,
    budget,
  }
}
