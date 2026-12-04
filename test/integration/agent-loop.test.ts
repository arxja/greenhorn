import type { CommandResult } from '../../src/sandbox/types'
import { describe, expect, it } from 'vitest'
import { runAgentLoop } from '../../src/agent/loop'
import { createBashTool } from '../../src/agent/tools/bash'
import { createFinishTool } from '../../src/agent/tools/finish'
import { createReadFileTool } from '../../src/agent/tools/read-file'
import { ToolRegistry } from '../../src/agent/tools/registry'
import { createRunContext } from '../../src/run/run-context'
import { createToolCall, FakeModelProvider, modelResponse } from '../helpers/fake-model'
import { commandResult, createFakeSandbox } from '../helpers/fake-sandbox'

const README = `# Fixture

Install with \`pnpm install\`, then run \`pnpm test\`.
`

/**
 * A scripted agent that reads the README, hits a realistic install failure,
 * recovers with a corrected command, runs the tests, and finishes.
 */
describe('agent loop integration', () => {
  it('reads docs, recovers from an error, and finishes within the limits', async () => {
    let installAttempts = 0

    const sandbox = createFakeSandbox({
      readFile: path => path === 'README.md'
        ? README
        : `No file at ${path}`,
      exec: (command): CommandResult => {
        if (command === 'pnpm install') {
          installAttempts += 1
          return commandResult(command, installAttempts === 1
            ? {
                exitCode: 1,
                stderr: 'ERR_PNPM_NO_LOCKFILE Cannot install with "frozen-lockfile"',
              }
            : {
                exitCode: 0,
                stdout: 'dependencies installed',
              })
        }

        if (command === 'pnpm test')
          return commandResult(command, { stdout: 'tests passed' })

        return commandResult(command, { exitCode: 127, stderr: `command not found: ${command}` })
      },
    })

    const provider = new FakeModelProvider([
      modelResponse({
        content: 'Reading the README first.',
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
        content: 'The install failed; retrying with a frozen lockfile.',
        toolCalls: [
          createToolCall('bash', { command: 'pnpm install --frozen-lockfile' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('bash', { command: 'pnpm test' }),
        ],
      }),
      modelResponse({
        toolCalls: [
          createToolCall('finish', {
            outcome: 'success',
            summary: 'Dependencies installed and tests passed.',
          }),
        ],
      }),
    ])

    const context = createRunContext({
      runId: 'run_integration',
      limits: { maxSteps: 10, timeoutMs: 5_000, maxCostUsd: 1 },
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    })

    const result = await runAgentLoop({
      provider,
      tools: new ToolRegistry([
        createBashTool(),
        createReadFileTool(),
        createFinishTool(),
      ]),
      toolContext: { sandbox },
      systemPrompt: 'system prompt',
      goal: 'set up the project and run the tests',
      docsPath: 'README.md',
      docs: README,
      limits: context.limits,
      maxCostUsd: context.limits.maxCostUsd,
      record: context.record,
    })

    expect(result).toMatchObject({
      outcome: 'success',
      stopReason: 'finished',
      summary: 'Dependencies installed and tests passed.',
      steps: 5,
    })

    const initialMessage = provider.requests[0]?.messages[0]
    expect(initialMessage).toMatchObject({ role: 'user' })
    expect(initialMessage?.content).toContain('set up the project and run the tests')
    expect(initialMessage?.content).toContain(README)

    expect(sandbox.readCalls).toEqual(['README.md'])
    expect(sandbox.execCalls.map(call => call.command)).toEqual([
      'pnpm install',
      'pnpm install --frozen-lockfile',
      'pnpm test',
    ])

    const failedInstall = provider.requests[2]?.messages.at(-1)
    expect(failedInstall).toMatchObject({
      role: 'tool',
      name: 'bash',
      isError: true,
      content: expect.stringContaining('ERR_PNPM_NO_LOCKFILE'),
    })

    expect(context.events.filter(event => event.type === 'model.request')).toHaveLength(5)
    expect(context.events.filter(event => event.type === 'tool.call')).toHaveLength(5)
    expect(context.events.filter(event => event.type === 'tool.result')).toHaveLength(5)
    expect(context.events.every(event => event.runId === 'run_integration')).toBe(true)
    expect(context.events.map(event => event.seq)).toEqual(
      context.events.map((_, index) => index),
    )
  })
})
