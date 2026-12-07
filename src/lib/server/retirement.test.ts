import { expect, it, vi, afterEach } from 'vitest'
import { authenticate } from './auth'
import { deletePersonalData } from './account-data'
import { saveRecord, closeDatabases } from './database'
import { runtimeConfig } from '../growth/config'
afterEach(() => {
  closeDatabases()
  vi.unstubAllEnvs()
})
it('protects a legacy prepaid deliverable even without a mapped live subscription', async () => {
  vi.stubEnv('NEXORA_DB_PATH', ':memory:')
  const password = 'demo-local-password'
  const user = await authenticate(
    { email: 'prepaid@example.test', password },
    true,
  )
  saveRecord(user.id, 'creative_video_topup', 'prepaid', {
    refunded: false,
    seconds: 30,
  })
  await expect(
    deletePersonalData(user, { password, confirm: 'DELETE' }),
  ).rejects.toMatchObject({ status: 409 })
})
it('refuses a token-bearing URL before either billing or generation may use the shared configuration', () => {
  for (const [k, v] of Object.entries({
    AI_PROVIDER: 'openai',
    AI_API_KEY: 'synthetic',
    AI_MODEL: 'test',
    AI_BASE_URL: 'https://provider.example.test/v1?secret=never-use',
    GROWTH_INPUT_KRW_PER_MILLION_TOKENS: '1',
    GROWTH_OUTPUT_KRW_PER_MILLION_TOKENS: '1',
    GROWTH_MAX_CALL_KRW: '1',
    GROWTH_PERIOD_BUDGET_KRW: '2',
  }))
    vi.stubEnv(k, v)
  expect(runtimeConfig()).toBeNull()
  vi.stubEnv('AI_BASE_URL', 'https://provider.example.test/v1/chat/completions')
  expect(runtimeConfig()?.provider.model).toBe('test')
})
