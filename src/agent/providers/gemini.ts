import type {
  Content,
  FunctionDeclaration,
  GenerateContentParameters,
  GenerateContentResponse,
  Part,
} from '@google/genai'
import type { ModelPricing } from '../cost'
import type { AgentMessage, AssistantMessage, ToolCall, ToolResultMessage, UserMessage } from '../message'
import type { ToolDefinition } from '../tools/types'
import type { ModelProvider, ModelRequest, ModelResponse } from './types'
import process from 'node:process'
import { GoogleGenAI } from '@google/genai'
import { GreenhornError } from '../../core/errors'
import { loadEnvLocal } from '../../utils/env'

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'

/**
 * Conservative published rates for Flash-class models, in USD per million
 * tokens. Callers can pass exact pricing for the model they use.
 */
export const DEFAULT_GEMINI_PRICING: ModelPricing = {
  inputUsdPerMillion: 0.3,
  outputUsdPerMillion: 2.5,
}

export class GeminiAuthError extends GreenhornError {
  constructor(message: string) {
    super('GEMINI_AUTH_FAILED', message)
  }
}

export interface GeminiClient {
  generateContent: (params: GenerateContentParameters) => Promise<GenerateContentResponse>
}

export interface GeminiProviderOptions {
  apiKey?: string
  model?: string
  pricing?: ModelPricing
  client?: GeminiClient
  cwd?: string
  env?: Readonly<Record<string, string | undefined>>
}

export interface ResolveGeminiOptions {
  cwd?: string
  env?: Readonly<Record<string, string | undefined>>
}

export function createGeminiClient(apiKey: string): GeminiClient {
  const ai = new GoogleGenAI({ apiKey })
  return {
    generateContent: params => ai.models.generateContent(params),
  }
}

async function loadGeminiEnv(
  options: ResolveGeminiOptions,
): Promise<Record<string, string | undefined>> {
  const fileEnv = await loadEnvLocal(options.cwd ?? process.cwd())
  return {
    ...fileEnv,
    ...(options.env ?? process.env),
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

function apiKeyFromEnv(env: Readonly<Record<string, string | undefined>>): string {
  const apiKey = nonEmpty(env.GEMINI_API_KEY) ?? nonEmpty(env.GOOGLE_API_KEY)
  if (!apiKey) {
    throw new GeminiAuthError(
      'Set GEMINI_API_KEY (or GOOGLE_API_KEY), or add it to .env.local.',
    )
  }
  return apiKey
}

function modelFromEnv(env: Readonly<Record<string, string | undefined>>): string {
  return nonEmpty(env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL
}

export async function resolveGeminiApiKey(options: ResolveGeminiOptions = {}): Promise<string> {
  return apiKeyFromEnv(await loadGeminiEnv(options))
}

export async function resolveGeminiModel(options: ResolveGeminiOptions = {}): Promise<string> {
  return modelFromEnv(await loadGeminiEnv(options))
}

function isContent(value: unknown): value is Content {
  return typeof value === 'object' && value !== null && 'parts' in value
}

function toFunctionDeclaration(tool: ToolDefinition): FunctionDeclaration {
  return {
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.inputSchema,
  }
}

function toUserContent(message: UserMessage): Content {
  return {
    role: 'user',
    parts: [
      { text: message.content },
    ],
  }
}

function toAssistantContent(message: AssistantMessage): Content | undefined {
  if (isContent(message.raw))
    return message.raw

  const parts: Part[] = []
  if (message.content)
    parts.push({ text: message.content })

  for (const call of message.toolCalls) {
    parts.push({
      functionCall: {
        name: call.name,
        args: call.input,
      },
    })
  }

  return parts.length > 0
    ? { role: 'model', parts }
    : undefined
}

function toToolResultPart(message: ToolResultMessage): Part {
  return {
    functionResponse: {
      name: message.name,
      response: message.isError
        ? { error: message.content }
        : { output: message.content },
    },
  }
}

function isToolTurn(content: Content | undefined): boolean {
  return content?.role === 'user'
    && content.parts !== undefined
    && content.parts.length > 0
    && content.parts.every(part => part.functionResponse !== undefined)
}

function appendToolResult(contents: Content[], message: ToolResultMessage): void {
  const part = toToolResultPart(message)
  const previous = contents.at(-1)

  if (isToolTurn(previous)) {
    previous?.parts?.push(part)
    return
  }

  contents.push({
    role: 'user',
    parts: [part],
  })
}

function toGeminiContents(messages: readonly AgentMessage[]): Content[] {
  const contents: Content[] = []

  for (const message of messages) {
    if (message.role === 'user') {
      contents.push(toUserContent(message))
      continue
    }

    if (message.role === 'assistant') {
      const content = toAssistantContent(message)
      if (content)
        contents.push(content)
      continue
    }

    appendToolResult(contents, message)
  }

  return contents
}

function extractParts(response: GenerateContentResponse): Part[] {
  return response.candidates?.[0]?.content?.parts ?? []
}

function extractText(parts: readonly Part[]): string {
  return parts
    .filter(part => part.text !== undefined && part.thought !== true)
    .map(part => part.text)
    .join('')
}

function extractToolCalls(parts: readonly Part[]): ToolCall[] {
  const calls: ToolCall[] = []

  for (const part of parts) {
    if (!part.functionCall)
      continue

    calls.push({
      id: part.functionCall.id ?? '',
      name: part.functionCall.name ?? '',
      input: part.functionCall.args ?? {},
    })
  }

  return calls
}

function toModelResponse(response: GenerateContentResponse, model: string): ModelResponse {
  const parts = extractParts(response)
  const usageMetadata = response.usageMetadata

  const message: AssistantMessage = {
    role: 'assistant',
    content: extractText(parts),
    toolCalls: extractToolCalls(parts),
    raw: response.candidates?.[0]?.content,
  }

  return {
    message,
    usage: {
      inputTokens: usageMetadata?.promptTokenCount ?? 0,
      outputTokens: (usageMetadata?.candidatesTokenCount ?? 0)
        + (usageMetadata?.thoughtsTokenCount ?? 0),
    },
    model: response.modelVersion ?? model,
    modelVersion: response.modelVersion,
    finishReason: response.candidates?.[0]?.finishReason,
  }
}

/**
 * Connects the agent loop to the Gemini SDK. The SDK is only touched through
 * `GeminiClient`, so tests and other providers never need credentials.
 */
export async function createGeminiProvider(
  options: GeminiProviderOptions = {},
): Promise<ModelProvider> {
  const env = options.client
    ? {}
    : await loadGeminiEnv(options)
  const client = options.client ?? createGeminiClient(options.apiKey ?? apiKeyFromEnv(env))
  const model = options.model ?? modelFromEnv(env)
  const pricing = options.pricing ?? DEFAULT_GEMINI_PRICING

  return {
    name: 'gemini',
    model,
    pricing,
    async complete(request: ModelRequest): Promise<ModelResponse> {
      const response = await client.generateContent({
        model,
        contents: toGeminiContents(request.messages),
        config: {
          systemInstruction: request.system,
          ...(request.tools.length > 0
            ? {
                tools: [
                  {
                    functionDeclarations: request.tools.map(toFunctionDeclaration),
                  },
                ],
              }
            : {}),
          automaticFunctionCalling: { disable: true },
          abortSignal: request.signal,
        },
      })

      return toModelResponse(response, model)
    },
  }
}
