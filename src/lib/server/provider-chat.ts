import { ProviderError, type TokenUsage } from './provider'

/** Compatibility transport for an operator-selected HTTPS chat-completions gateway. No tools or retries. */
export function chatPayload(
  payload: Record<string, unknown>,
  model: string,
  max: number,
) {
  const spec = (
    payload.text as
      | { format?: { name: string; schema: unknown; strict?: boolean } }
      | undefined
  )?.format
  if (!spec?.name || !spec.schema)
    throw new ProviderError(
      503,
      'PROVIDER_SCHEMA_MISSING',
      'A structured output contract is required.',
    )
  return {
    model,
    messages: [
      { role: 'system', content: String(payload.instructions ?? '') },
      { role: 'user', content: String(payload.input ?? '') },
    ],
    ...(model.startsWith('gpt-')
      ? { max_completion_tokens: max }
      : { max_tokens: max }),
    response_format: {
      type: 'json_schema',
      json_schema: { name: spec.name, strict: true, schema: spec.schema },
    },
  }
}
export function extractChat(result: Record<string, unknown>) {
  const tokens = (k: string) => {
    const num = (result.usage as Record<string, unknown> | undefined)?.[k]
    return typeof num === 'number' && Number.isSafeInteger(num) && num >= 0
      ? num
      : null
  }
  const inputTokens = tokens('prompt_tokens'),
    outputTokens = tokens('completion_tokens')
  const usage: TokenUsage = {
    inputTokens,
    outputTokens,
    estimated: inputTokens === null || outputTokens === null,
  }
  const first = Array.isArray(result.choices) ? result.choices[0] : null
  if (
    !first ||
    first.finish_reason !== 'stop' ||
    first.message?.refusal ||
    typeof first.message?.content !== 'string'
  ) {
    throw new ProviderError(
      502,
      'PROVIDER_INCOMPLETE',
      'Text generation was incomplete; no package was approved.',
      usage,
    )
  }
  return { text: first.message.content as string, usage }
}
