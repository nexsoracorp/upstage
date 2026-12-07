import { chatPayload, extractChat } from './provider-chat'
import { HttpError } from './errors'

export interface TokenUsage {
  inputTokens: number | null
  outputTokens: number | null
  estimated: boolean
}
export class ProviderError extends HttpError {
  constructor(
    status: number,
    code: string,
    message: string,
    public usage: TokenUsage = {
      inputTokens: null,
      outputTokens: null,
      estimated: true,
    },
  ) {
    super(status, code, message)
  }
}

export type AIProvider = 'google' | 'openai'

export interface ProviderConfig {
  provider: AIProvider
  key: string
  model: string
  baseUrl?: string
  timeoutMs?: number
  maxOutputTokens?: number
}

function usageFrom(
  input: unknown,
  output: unknown,
  estimated = false,
): TokenUsage {
  const token = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? value
      : null
  const inputTokens = token(input),
    outputTokens = token(output)
  return {
    inputTokens,
    outputTokens,
    estimated: estimated || inputTokens === null || outputTokens === null,
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const reader = response.body?.getReader()
    if (!reader) throw new Error()
    const chunks: Uint8Array[] = []
    let bytes = 0
    while (true) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > 1024 * 1024) {
        await reader.cancel()
        throw new Error()
      }
      chunks.push(next.value)
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error()
    return parsed as Record<string, unknown>
  } catch {
    throw new ProviderError(
      502,
      'PROVIDER_INVALID_RESPONSE',
      'The provider returned an unreadable response. No assets were saved.',
    )
  }
}

async function request(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  timeout: number,
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    })
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')
    ) {
      throw new ProviderError(
        504,
        'PROVIDER_TIMEOUT',
        'Generation timed out. The provider may have processed this request. Check the saved job before starting a new generation.',
      )
    }
    throw new ProviderError(
      502,
      'PROVIDER_UNAVAILABLE',
      'The provider could not be reached. The outcome is unknown; check the saved job before trying again.',
    )
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new ProviderError(
      response.status === 429 ? 429 : 502,
      'PROVIDER_FAILED',
      response.status === 429
        ? 'The text provider is busy or its quota is exhausted. Check the provider account before starting a new generation.'
        : 'The text provider could not complete this request. Check the provider configuration and start a new generation when ready.',
    )
  }
  return readJson(response)
}

function openAIRequest(
  payload: Record<string, unknown>,
  model: string,
  maxOutputTokens: number,
): Record<string, unknown> {
  return { ...payload, model, store: false, max_output_tokens: maxOutputTokens }
}

function googleRequest(
  payload: Record<string, unknown>,
  maxOutputTokens: number,
): Record<string, unknown> {
  const format = (payload.text as { format?: { schema?: unknown } } | undefined)
    ?.format
  return {
    system_instruction: {
      parts: [{ text: String(payload.instructions ?? '') }],
    },
    contents: [
      { role: 'user', parts: [{ text: String(payload.input ?? '') }] },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      ...(format?.schema ? { responseSchema: format.schema } : {}),
      maxOutputTokens,
    },
  }
}

function extractOpenAI(result: Record<string, unknown>): {
  text: string
  usage: TokenUsage
} {
  const rawUsage = result.usage as Record<string, unknown> | undefined
  const usage = usageFrom(rawUsage?.input_tokens, rawUsage?.output_tokens)
  if (result.status !== 'completed' || !Array.isArray(result.output))
    throw new ProviderError(
      502,
      'PROVIDER_INCOMPLETE',
      'The provider did not complete the package. No assets were saved.',
      usage,
    )
  const texts: string[] = []
  for (const item of result.output) {
    if (
      !item ||
      typeof item !== 'object' ||
      !Array.isArray((item as Record<string, unknown>).content)
    )
      continue
    for (const part of (item as Record<string, unknown>).content as Array<
      Record<string, unknown>
    >) {
      if (part?.type === 'refusal')
        throw new ProviderError(
          502,
          'PROVIDER_REFUSED',
          'The provider could not create this package. Review the business information and request.',
          usage,
        )
      if (part?.type === 'output_text' && typeof part.text === 'string')
        texts.push(part.text)
    }
  }
  return { text: texts.join(''), usage }
}

function extractGoogle(result: Record<string, unknown>): {
  text: string
  usage: TokenUsage
} {
  const candidates = Array.isArray(result.candidates) ? result.candidates : []
  const texts: string[] = []
  for (const candidate of candidates) {
    const content =
      candidate && typeof candidate === 'object'
        ? (candidate as Record<string, unknown>).content
        : null
    const parts =
      content && typeof content === 'object'
        ? (content as Record<string, unknown>).parts
        : null
    if (Array.isArray(parts))
      for (const part of parts)
        if (
          part &&
          typeof part === 'object' &&
          typeof (part as Record<string, unknown>).text === 'string'
        )
          texts.push((part as Record<string, string>).text)
  }
  if (!texts.length)
    throw new ProviderError(
      502,
      'PROVIDER_INCOMPLETE',
      'The provider did not return a usable package. No assets were saved.',
      usageFrom(null, null),
    )
  const metadata = result.usageMetadata as Record<string, unknown> | undefined
  return {
    text: texts.join(''),
    usage: usageFrom(
      metadata?.promptTokenCount,
      metadata?.candidatesTokenCount,
    ),
  }
}

/** Provider-neutral structured generation. Each adapter normalizes to the same JSON result. */
export async function generateFromProvider(
  payload: Record<string, unknown>,
  config: ProviderConfig,
): Promise<{ value: unknown; usage: TokenUsage }> {
  const { provider, key, model } = config
  if (!key || !model)
    throw new ProviderError(
      503,
      'PROVIDER_NOT_CONFIGURED',
      provider === 'google'
        ? 'Text generation is not configured. Ask the operator to set AI_API_KEY and AI_MODEL for Google Gemini.'
        : 'Text generation is not configured. Ask the operator to set AI_API_KEY and AI_MODEL for the selected provider.',
    )
  const timeout = config.timeoutMs ?? 60_000
  const maxOutputTokens = config.maxOutputTokens ?? 4000
  if (
    !['google', 'openai'].includes(provider) ||
    !Number.isInteger(timeout) ||
    timeout < 5000 ||
    timeout > 120_000 ||
    !Number.isInteger(maxOutputTokens) ||
    maxOutputTokens < 1000 ||
    maxOutputTokens > 16000
  ) {
    throw new ProviderError(
      503,
      'PROVIDER_INVALID_CONFIG',
      'Invalid explicit provider configuration.',
    )
  }
  const baseUrl = config.baseUrl
  let endpoint: URL
  try {
    endpoint = new URL(
      baseUrl ||
        (provider === 'google'
          ? 'https://generativelanguage.googleapis.com/v1beta/models'
          : 'https://api.openai.com/v1/responses'),
    )
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      throw new Error()
  } catch {
    throw new ProviderError(
      503,
      'PROVIDER_INVALID_CONFIG',
      'Set a trusted HTTPS endpoint without credentials or query parameters.',
    )
  }
  // Choosing a different model or transport is a new operator decision. Never replay an unknown outcome silently.
  const chat =
    provider === 'openai' && /\/chat\/completions\/?$/.test(endpoint.pathname)
  const result =
    provider === 'google'
      ? await request(
          `${endpoint.href.replace(/\/$/, '')}/${encodeURIComponent(model)}:generateContent`,
          { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          googleRequest(payload, maxOutputTokens),
          timeout,
        )
      : await request(
          endpoint.href,
          {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          chat
            ? chatPayload(payload, model, maxOutputTokens)
            : openAIRequest(payload, model, maxOutputTokens),
          timeout,
        )
  const extracted = chat
    ? extractChat(result)
    : provider === 'google'
      ? extractGoogle(result)
      : extractOpenAI(result)
  try {
    return { value: JSON.parse(extracted.text), usage: extracted.usage }
  } catch {
    throw new ProviderError(
      502,
      'PROVIDER_INVALID_RESPONSE',
      'The provider returned an invalid package. No assets were saved.',
      extracted.usage,
    )
  }
}
