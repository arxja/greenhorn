import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { replayTrace, summarizeReplayConsistency } from '../../../src/replay'
import { withTempDir } from '../../helpers/temp-dir'

const spec = {
  goal: 'set up the project and run the tests',
  docsPath: 'README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 120000,
  maxCostUsd: 1,
}

function line(value: unknown): string {
  return JSON.stringify(value)
}

describe('replay', () => {
  it('recomputes outcome and findings from a recorded trace', async () => {
    await withTempDir(async (dir) => {
      const tracePath = join(dir, 'trace.jsonl')
      await writeFile(tracePath, [
        line({
          version: 1,
          runId: 'run_replay',
          seq: 0,
          timestamp: '2026-01-01T00:00:00.000Z',
          type: 'run.started',
          data: { spec },
        }),
        line({
          version: 1,
          runId: 'run_replay',
          seq: 1,
          timestamp: '2026-01-01T00:00:01.000Z',
          type: 'tool.call',
          data: {
            name: 'bash',
            toolCallId: 'c1',
            input: { command: 'pnpm install' },
          },
        }),
        line({
          version: 1,
          runId: 'run_replay',
          seq: 2,
          timestamp: '2026-01-01T00:00:02.000Z',
          type: 'tool.result',
          data: {
            name: 'bash',
            toolCallId: 'c1',
            isError: true,
            content: 'exitCode: 127\ntimedOut: false\ndurationMs: 10\nstdout: (empty)\nstderr: pnpm: command not found',
          },
        }),
        line({
          version: 1,
          runId: 'run_replay',
          seq: 3,
          timestamp: '2026-01-01T00:00:03.000Z',
          type: 'verification.finished',
          data: {
            command: 'pnpm test',
            status: 'failed',
            exitCode: 127,
            stdout: '',
            stderr: 'pnpm: command not found',
            durationMs: 10,
            timedOut: false,
            stdoutTruncated: false,
            stderrTruncated: false,
          },
        }),
        line({
          version: 1,
          runId: 'run_replay',
          seq: 4,
          timestamp: '2026-01-01T00:00:04.000Z',
          type: 'run.finished',
          data: {
            outcome: 'failed',
            agentOutcome: 'gave_up',
            stopReason: 'no_tool_call',
            summary: 'pnpm missing',
            durationMs: 4000,
          },
        }),
      ].join('\n'))

      const result = await replayTrace(tracePath)

      expect(result.recordedOutcome).toBe('failed')
      expect(result.recomputedClassification).toMatchObject({
        outcome: 'gave_up',
      })
      expect(result.findings.some(finding => finding.signal === 'non-zero-exit')).toBe(true)
      expect(result.report.runId).toBe('run_replay')
    })
  })

  it('summarizes consistency across replayed runs', () => {
    const summary = summarizeReplayConsistency([
      {
        recordedOutcome: 'success',
        recomputedClassification: { outcome: 'success' },
      },
      {
        recordedOutcome: 'failed',
        recomputedClassification: { outcome: 'failed' },
      },
      {
        recordedOutcome: 'failed',
        recomputedClassification: { outcome: 'failed' },
      },
    ])

    expect(summary).toMatchObject({
      runs: 3,
      consistentWithRecording: 3,
      inconsistentWithRecording: 0,
      majorityOutcome: 'failed',
      majorityCount: 2,
    })
  })

  it('reports runs whose recorded outcome disagrees with the recomputation', () => {
    const summary = summarizeReplayConsistency([
      {
        recordedOutcome: 'failed',
        recomputedClassification: { outcome: 'gave_up' },
      },
      {
        recordedOutcome: null,
        recomputedClassification: { outcome: 'success' },
      },
    ])

    expect(summary).toMatchObject({
      runs: 2,
      outcomes: { failed: 1 },
      recomputedOutcomes: { gave_up: 1, success: 1 },
      consistentWithRecording: 0,
      inconsistentWithRecording: 1,
      majorityOutcome: 'gave_up',
      majorityCount: 1,
    })
  })
})
