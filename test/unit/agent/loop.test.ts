import type { AgentLoopOptions } from '../../../src/agent/loop'
import type { Sandbox } from '../../../src/sandbox/types'
import { describe, expect, it } from 'vitest'
import { runAgentLoop } from '../../../src/agent/loop'
import { createBashTool } from '../../../src/agent/tools/bash'
import { createFinishTool } from '../../../src/agent/tools/finish'
import { createReadFileTool } from '../../../src/agent/tools/read-file'
import { ToolRegistry } from '../../../src/agent/tools/registry'
import { createToolCall, FakeModelProvider, modelResponse } from '../../helpers/fake-model'
import { commandResult, createFakeSandbox } from '../../helpers/fake-sandbox'

function createOptions(
  provider: AgentLoopOptions['provider'],
  sandbox: Sandbox,
  overrides: Partial<AgentLoopOptions> = {},
): AgentLoopOptions {
  return {
    provider,
    tools: new ToolRegistry([
      createBashTool(),
      createReadFileTool(),
      createFinishTool(),
    ]),
    toolContext: { sandbox },
    systemPrompt: 'system prompt',
    goal: 'set up the project',
    docsPath: 'README.md',
    docs: '# Project',
    limits: { maxSteps: 10, timeoutMs: 5_000 },
    maxCostUsd: 1,
    ...overrides,
  }
}

describe('runAgentLoop', () => {
  it('runs model and tool steps until the agent finishes', async () => {
    const sandbox = createFakeSandbox({
      readFile: () => '# Project',
      exec: command => commandResult(command, { stdout: 'ok\n' }),
    })
    const provider = new FakeModelProvider([
      modelResponse({
        toolCalls: [
          createToolCall('read_file', { path: 'README.md' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'pnpm install' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('finish', { outcome: 'success', summary: 'done' }),
        ],
      }),
    ])
    const events: { type: string, data?: Record<string, unknown> }[] = []

    const result = await runAgentLoop(createOptions(provider, sandbox, {
      record: (type, data) => {
        events.push({ type, data })
      },
    }))

    expect(result).toMatchObject({
      outcome: 'success',
      stopReason: 'finished',
      summary: 'done',
      steps: 3,
    })
    expect(provider.requests).toHaveLength(3)
    expect(sandbox.readCalls).toEqual(['README.md'])
    expect(sandbox.execCalls.map(call => call.command)).toEqual(['pnpm install'])

    const toolMessage = provider.requests[1]?.messages.at(-1)
    expect(toolMessage).toMatchObject({
      role: 'tool',
      name: 'read_file',
      isError: false,
    })

    expect(events.filter(event => event.type === 'model.request')).toHaveLength(3)
    expect(events.filter(event => event.type === 'model.response')).toHaveLength(3)
    expect(events.filter(event => event.type === 'tool.call')).toHaveLength(3)
    expect(events.filter(event => event.type === 'tool.result')).toHaveLength(3)
  })

  it('gives up when the step limit is reached', async () => {
    const provider = new FakeModelProvider([
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'echo one' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'echo two' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'echo three' }),
        ],
      }),
    ])
    const sandbox = createFakeSandbox()

    const result = await runAgentLoop(createOptions(provider, sandbox, {
      limits: { maxSteps: 2, timeoutMs: 5_000 },
    }))

    expect(result).toMatchObject({
      outcome: 'gave_up',
      stopReason: 'max_steps',
      steps: 2,
    })
    expect(provider.requests).toHaveLength(2)
  })

  it('gives up when the cost cap is exceeded before running tools', async () => {
    const provider = new FakeModelProvider([
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'echo expensive' }),
        ],
        usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      }),
    ], {
      pricing: { inputUsdPerMillion: 1, outputUsdPerMillion: 1 },
    })
    const sandbox = createFakeSandbox()

    const result = await runAgentLoop(createOptions(provider, sandbox, {
      maxCostUsd: 0.5,
    }))

    expect(result).toMatchObject({
      outcome: 'gave_up',
      stopReason: 'cost_limit',
      steps: 1,
    })
    expect(sandbox.execCalls).toHaveLength(0)
  })

  it('gives up when the overall timeout expires during a model call', async () => {
    const provider = new FakeModelProvider([
      () => new Promise<never>(() => {}),
    ])

    const result = await runAgentLoop(createOptions(provider, createFakeSandbox(), {
      limits: { maxSteps: 10, timeoutMs: 5 },
    }))

    expect(result).toMatchObject({
      outcome: 'gave_up',
      stopReason: 'timeout',
      steps: 1,
    })
  })

  it('returns a failed tool result to the model so it can recover', async () => {
    const sandbox = createFakeSandbox({
      exec: command => command === 'pnpm install'
        ? commandResult(command, { exitCode: 1, stderr: 'ERR_PNPM_NO_LOCKFILE' })
        : commandResult(command, { stdout: 'ok' }),
    })
    const provider = new FakeModelProvider([
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'pnpm install' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('finish', { outcome: 'success', summary: 'recovered' }),
        ],
      }),
    ])

    const result = await runAgentLoop(createOptions(provider, sandbox))

    expect(result).toMatchObject({
      outcome: 'success',
      stopReason: 'finished',
      summary: 'recovered',
    })
    expect(provider.requests[1]?.messages.at(-1)).toMatchObject({
      role: 'tool',
      isError: true,
      content: expect.stringContaining('ERR_PNPM_NO_LOCKFILE'),
    })
  })

  it('gives up when the model returns no tool calls', async () => {
    const provider = new FakeModelProvider([
      modelResponse({ content: 'I am not sure what to do.' }),
    ])

    const result = await runAgentLoop(createOptions(provider, createFakeSandbox()))

    expect(result).toMatchObject({
      outcome: 'gave_up',
      stopReason: 'no_tool_call',
      summary: 'I am not sure what to do.',
    })
  })

  it('fails when the provider throws', async () => {
    const provider = new FakeModelProvider([
      () => {
        throw new Error('model unavailable')
      },
    ])

    const result = await runAgentLoop(createOptions(provider, createFakeSandbox()))

    expect(result).toMatchObject({
      outcome: 'failed',
      stopReason: 'error',
      summary: 'model unavailable',
    })
  })
})
