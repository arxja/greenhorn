import type { CommandResult } from '../../src/sandbox/types'
import { describe, expect, it } from 'vitest'
import { AGENT_PROMPT_VERSION } from '../../src/agent/prompts/versions'
import { readTrace } from '../../src/events/reader'
import { runVerified } from '../../src/run/orchestrator'
import { createToolCall, FakeModelProvider, modelResponse } from '../helpers/fake-model'
import { commandResult, createFakeSandbox } from '../helpers/fake-sandbox'
import { withTempDir } from '../helpers/temp-dir'

const README = '# Fixture\n\nInstall with `pnpm install`, then run `pnpm test`.\n'

const spec = {
  goal: 'set up the project and run the tests',
  docsPath: 'README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 5_000,
  maxCostUsd: 1,
}

function finishSuccess(): ReturnType<typeof modelResponse> {
  return modelResponse({
    toolCalls: [
      createToolCall('finish', {
        outcome: 'success',
        summary: 'Installed dependencies and ran the tests.',
      }),
    ],
  })
}

function installThenFinish(): FakeModelProvider {
  return new FakeModelProvider([
    modelResponse({
      toolCalls: [
        createToolCall('bash', { command: 'pnpm install' }),
      ],
    }),
    finishSuccess(),
  ])
}

describe('verified run integration', () => {
  it('records a complete trace and confirms success independently', async () => {
    await withTempDir(async (dir) => {
      const tracePath = `${dir}/run.jsonl`
      const sandbox = createFakeSandbox({
        readFile: path => path === 'README.md'
          ? README
          : `No file at ${path}`,
        exec: (command): CommandResult => {
          if (command === 'pnpm install')
            return commandResult(command, { stdout: 'dependencies installed' })
          if (command === 'pnpm test')
            return commandResult(command, { stdout: 'tests passed' })
          return commandResult(command, { exitCode: 127, stderr: 'not found' })
        },
      })

      const result = await runVerified({
        spec,
        sandbox,
        provider: installThenFinish(),
        tracePath,
        now: () => new Date('2026-01-01T00:00:00.000Z'),
        clock: () => 1_000,
      })

      expect(result).toMatchObject({
        outcome: 'success',
        classification: {
          outcome: 'success',
          inconsistent: false,
        },
        verification: {
          status: 'passed',
          exitCode: 0,
          stdout: 'tests passed',
        },
        agent: {
          outcome: 'success',
          stopReason: 'finished',
        },
        tracePath,
      })

      expect(sandbox.readCalls).toEqual(['README.md'])
      expect(sandbox.execCalls.map(call => call.command)).toEqual([
        'pnpm install',
        'pnpm test',
      ])

      const types = result.events.map(event => event.type)
      expect(types).toContain('run.started')
      expect(types).toContain('verification.started')
      expect(types).toContain('verification.finished')
      expect(types).toContain('run.finished')

      const started = result.events.find(event => event.type === 'run.started')
      expect(started?.data).toMatchObject({
        spec,
        promptVersion: AGENT_PROMPT_VERSION,
        model: 'fake-model',
      })

      const request = result.events.find(event => event.type === 'model.request')
      expect(request?.data).toMatchObject({
        model: 'fake-model',
        promptVersion: AGENT_PROMPT_VERSION,
      })

      const finished = result.events.find(event => event.type === 'run.finished')
      expect(finished?.data).toMatchObject({
        outcome: 'success',
        agentOutcome: 'success',
        inconsistent: false,
      })

      const trace = await readTrace(tracePath)
      expect(trace).toMatchObject({
        runId: result.runId,
        spec,
        outcome: 'success',
      })
      expect(trace.events).toEqual(result.events)
    })
  })

  it('overrides an agent success claim when verification fails', async () => {
    const sandbox = createFakeSandbox({
      readFile: () => README,
      exec: (command): CommandResult => command === 'pnpm test'
        ? commandResult(command, { exitCode: 1, stderr: 'tests failed' })
        : commandResult(command),
    })

    const result = await runVerified({
      spec,
      sandbox,
      provider: installThenFinish(),
    })

    expect(result).toMatchObject({
      outcome: 'failed',
      classification: {
        outcome: 'failed',
        inconsistent: true,
      },
      verification: {
        status: 'failed',
        exitCode: 1,
      },
    })
  })

  it('reports inconclusive when verification cannot run', async () => {
    const sandbox = createFakeSandbox({
      readFile: () => README,
      exec: (command): CommandResult => {
        if (command === 'pnpm test')
          throw new Error('sandbox crashed')
        return commandResult(command)
      },
    })

    const result = await runVerified({
      spec,
      sandbox,
      provider: installThenFinish(),
    })

    expect(result).toMatchObject({
      outcome: 'inconclusive',
      classification: {
        outcome: 'inconclusive',
        verificationStatus: 'error',
      },
      verification: {
        status: 'error',
        error: 'sandbox crashed',
      },
    })
  })
})
