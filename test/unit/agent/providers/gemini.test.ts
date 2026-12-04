import type { GenerateContentParameters, GenerateContentResponse, Part } from '@google/genai'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createGeminiProvider,
  DEFAULT_GEMINI_PRICING,
  GeminiAuthError,
  resolveGeminiApiKey,
  resolveGeminiModel,
} from '../../../../src/agent/providers/gemini'
import { createFinishTool } from '../../../../src/agent/tools/finish'
import { toToolDefinition } from '../../../../src/agent/tools/types'
import { createToolCall } from '../../../helpers/fake-model'
import { withTempDir } from '../../../helpers/temp-dir'

function createResponse(
  parts: Part[],
  usage: GenerateContentResponse['usageMetadata'] = {
    promptTokenCount: 12,
    candidatesTokenCount: 7,
    thoughtsTokenCount: 3,
  },
): GenerateContentResponse {
  return {
    candidates: [
      {
        content: { role: 'model', parts },
        finishReason: 'STOP',
      },
    ],
    usageMetadata: usage,
    modelVersion: 'gemini-test',
  } as GenerateContentResponse
}

function createClient(response: GenerateContentResponse) {
  const calls: GenerateContentParameters[] = []

  return {
    calls,
    client: {
      async generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse> {
        calls.push(params)
        return response
      },
    },
  }
}

describe('createGeminiProvider', () => {
  it('maps function calls and token usage', async () => {
    const { calls, client } = createClient(createResponse([
      { text: 'I will inspect the docs.' },
      {
        functionCall: {
          id: 'call_abc',
          name: 'read_file',
          args: { path: 'README.md' },
        },
      },
    ]))
    const provider = await createGeminiProvider({
      client,
      model: 'gemini-test',
      pricing: DEFAULT_GEMINI_PRICING,
    })

    const result = await provider.complete({
      system: 'system prompt',
      messages: [
        { role: 'user', content: 'hello' },
      ],
      tools: [
        toToolDefinition(createFinishTool()),
      ],
    })

    expect(result.message.content).toBe('I will inspect the docs.')
    expect(result.message.toolCalls).toEqual([
      {
        id: 'call_abc',
        name: 'read_file',
        input: { path: 'README.md' },
      },
    ])
    expect(result.usage).toEqual({
      inputTokens: 12,
      outputTokens: 10,
    })
    expect(result.model).toBe('gemini-test')

    expect(calls[0]).toMatchObject({
      model: 'gemini-test',
      config: {
        systemInstruction: 'system prompt',
        automaticFunctionCalling: { disable: true },
      },
    })
    expect(calls[0]?.contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'hello' },
        ],
      },
    ])
    expect(calls[0]?.config?.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'finish',
            description: expect.any(String),
            parametersJsonSchema: expect.objectContaining({ type: 'object' }),
          },
        ],
      },
    ])
  })

  it('replays provider-native assistant content and groups tool results', async () => {
    const raw = {
      role: 'model',
      parts: [
        {
          functionCall: {
            id: 'call_abc',
            name: 'bash',
            args: { command: 'ls' },
          },
        },
      ],
    }
    const { calls, client } = createClient(createResponse([
      { text: 'done' },
    ]))
    const provider = await createGeminiProvider({ client, model: 'gemini-test' })

    await provider.complete({
      system: 'system prompt',
      messages: [
        { role: 'user', content: 'goal' },
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            createToolCall('bash', { command: 'ls' }, 'call_abc'),
          ],
          raw,
        },
        {
          role: 'tool',
          toolCallId: 'call_abc',
          name: 'bash',
          content: 'ok',
          isError: false,
        },
        {
          role: 'tool',
          toolCallId: 'call_def',
          name: 'read_file',
          content: 'missing',
          isError: true,
        },
      ],
      tools: [],
    })

    expect(calls[0]?.contents).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'goal' },
        ],
      },
      raw,
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: 'bash',
              response: { output: 'ok' },
            },
          },
          {
            functionResponse: {
              name: 'read_file',
              response: { error: 'missing' },
            },
          },
        ],
      },
    ])
  })

  it('does not require credentials when a client is injected', async () => {
    const { client } = createClient(createResponse([
      { text: 'ok' },
    ]))

    await expect(createGeminiProvider({ client, cwd: 'does-not-exist' }))
      .resolves
      .toMatchObject({ name: 'gemini' })
  })
})

describe('gemini credentials', () => {
  it('resolves the API key and model from .env.local', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, '.env.local'), [
        'GEMINI_API_KEY=file_key',
        'GEMINI_MODEL=file_model',
      ].join('\n'))

      await expect(resolveGeminiApiKey({ cwd: dir, env: {} })).resolves.toBe('file_key')
      await expect(resolveGeminiModel({ cwd: dir, env: {} })).resolves.toBe('file_model')
    })
  })

  it('prefers process environment values over .env.local', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, '.env.local'), 'GEMINI_API_KEY=file_key\n')

      await expect(resolveGeminiApiKey({
        cwd: dir,
        env: { GEMINI_API_KEY: 'env_key' },
      })).resolves.toBe('env_key')
    })
  })

  it('explains how to configure the API key', async () => {
    await withTempDir(async (dir) => {
      await expect(resolveGeminiApiKey({ cwd: dir, env: {} }))
        .rejects
        .toBeInstanceOf(GeminiAuthError)
    })
  })
})
