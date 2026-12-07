import { afterEach, expect, it, vi } from 'vitest'
import { generateFromProvider, type ProviderConfig } from './provider'
const input = {
  instructions: 'Choose from confirmed facts.',
  input: 'Synthetic offer',
  text: {
    format: {
      name: 'choices',
      strict: true,
      schema: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
    },
  },
}
const cfg: ProviderConfig = {
  provider: 'openai',
  key: 'synthetic-key',
  model: 'model-selected-by-operator',
}
afterEach(() => vi.unstubAllGlobals())
it('normalizes the Responses API and fails closed on incomplete output', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        status: 'completed',
        usage: { input_tokens: 6, output_tokens: 2 },
        output: [{ content: [{ type: 'output_text', text: '{}' }] }],
      }),
    )
    .mockResolvedValueOnce(Response.json({ status: 'incomplete' }))
  vi.stubGlobal('fetch', fetcher)
  expect(await generateFromProvider(input, cfg)).toEqual({
    value: {},
    usage: { inputTokens: 6, outputTokens: 2, estimated: false },
  })
  expect(JSON.parse(fetcher.mock.calls[0][1].body).store).toBe(false)
  await expect(generateFromProvider(input, cfg)).rejects.toMatchObject({
    code: 'PROVIDER_INCOMPLETE',
  })
})
it('preserves the structured contract on the Gemini direct adapter without placing credentials in URLs', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        candidates: [{ content: { parts: [{ text: '{}' }] } }],
        usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 2 },
      }),
    )
  vi.stubGlobal('fetch', fetcher)
  const out = await generateFromProvider(input, { ...cfg, provider: 'google' })
  expect(out.usage.outputTokens).toBe(2)
  expect(fetcher.mock.calls[0][0]).not.toContain(cfg.key)
  expect(fetcher.mock.calls[0][1].headers['x-goog-api-key']).toBe(cfg.key)
})
it('does not approve a chat refusal or an unparseable payload; preserves known token counts', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ finish_reason: 'stop', message: { refusal: 'no' } }],
        usage: { prompt_tokens: 4, completion_tokens: 1 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: 'broken' } }],
      }),
    )
  vi.stubGlobal('fetch', fetcher)
  const chat = {
    ...cfg,
    baseUrl: 'https://gateway.example.test/v1/chat/completions',
  }
  await expect(generateFromProvider(input, chat)).rejects.toMatchObject({
    code: 'PROVIDER_INCOMPLETE',
    usage: { inputTokens: 4, outputTokens: 1 },
  })
  await expect(generateFromProvider(input, chat)).rejects.toMatchObject({
    code: 'PROVIDER_INVALID_RESPONSE',
  })
})
it('rejects ambiguous endpoint configuration before transmitting any data', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await expect(
    generateFromProvider(input, { ...cfg, baseUrl: 'http://example.test/' }),
  ).rejects.toMatchObject({ code: 'PROVIDER_INVALID_CONFIG' })
  expect(fetcher).not.toHaveBeenCalled()
})
