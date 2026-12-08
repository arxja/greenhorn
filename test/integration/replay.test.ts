import type { TraceEvent } from '../../src/events/schema'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { replayTrace, replayTraces, summarizeReplayConsistency } from '../../src/replay'
import { buildReport, renderMarkdownReport } from '../../src/report'
import { withTempDir } from '../helpers/temp-dir'

const sampleTrace = fileURLToPath(new URL('../fixtures/traces/sample-trace.jsonl', import.meta.url))

const spec = {
  goal: 'set up the project and run the tests',
  docsPath: 'README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 60000,
  maxCostUsd: 1,
}

function event(
  seq: number,
  type: TraceEvent['type'],
  timestamp: string,
  data: Record<string, unknown> = {},
): TraceEvent {
  return {
    version: 1,
    runId: 'run_replay',
    seq,
    timestamp,
    type,
    data,
  }
}

function successfulTraceEvents(): TraceEvent[] {
  return [
    event(0, 'run.started', '2026-01-01T00:00:00.000Z', { spec }),
    event(1, 'tool.call', '2026-01-01T00:00:01.000Z', {
      name: 'bash',
      toolCallId: 'call_1',
      input: { command: 'pnpm install' },
    }),
    event(2, 'tool.result', '2026-01-01T00:00:02.000Z', {
      name: 'bash',
      toolCallId: 'call_1',
      isError: false,
      content: 'exitCode: 0\ntimedOut: false\ndurationMs: 10\nstdout: installed\nstderr: (empty)',
    }),
    event(3, 'verification.finished', '2026-01-01T00:00:03.000Z', {
      command: 'pnpm test',
      status: 'passed',
      exitCode: 0,
      stdout: 'tests passed',
      stderr: '',
      durationMs: 10,
      timedOut: false,
      stdoutTruncated: false,
      stderrTruncated: false,
    }),
    event(4, 'run.finished', '2026-01-01T00:00:04.000Z', {
      outcome: 'success',
      agentOutcome: 'success',
      verification: {
        status: 'passed',
        exitCode: 0,
        timedOut: false,
        durationMs: 10,
      },
      durationMs: 4000,
    }),
  ]
}

async function writeTrace(path: string, events: readonly TraceEvent[], runId = 'run_replay'): Promise<void> {
  const lines = events.map(item => JSON.stringify({
    ...item,
    runId,
  }))
  await writeFile(path, `${lines.join('\n')}\n`)
}

describe('replay integration', () => {
  it('replays a real trace and regenerates a deterministic report', async () => {
    const first = await replayTrace(sampleTrace)
    const second = await replayTrace(sampleTrace)

    expect(first.recordedOutcome).toBe('failed')
    expect(first.recomputedClassification).toMatchObject({
      outcome: 'gave_up',
    })
    expect(first.findings.map(finding => `${finding.signal}:${finding.category}:${finding.evidence[0]?.seq}`))
      .toEqual(second.findings.map(finding => `${finding.signal}:${finding.category}:${finding.evidence[0]?.seq}`))
    expect(first.report.generatedAt).toBe('2026-01-01T00:01:36.200Z')

    const markdownA = renderMarkdownReport(buildReport({
      trace: first.trace,
      findings: first.findings,
      generatedAt: new Date(first.report.generatedAt),
    }))
    const markdownB = renderMarkdownReport(buildReport({
      trace: second.trace,
      findings: second.findings,
      generatedAt: new Date(second.report.generatedAt),
    }))
    expect(markdownA).toBe(markdownB)
    expect(markdownA).toContain('## Friction points')
  })

  it('falls back to the verification summary on run.finished', async () => {
    await withTempDir(async (dir) => {
      const tracePath = join(dir, 'fallback.jsonl')
      const events = successfulTraceEvents()
        .filter(item => item.type !== 'verification.finished')
        .map(item => item.seq > 2
          ? { ...item, seq: item.seq - 1 }
          : item)
      await writeTrace(tracePath, events)

      const result = await replayTrace(tracePath)

      expect(result.recomputedClassification).toMatchObject({
        outcome: 'success',
        verificationStatus: 'passed',
      })
    })
  })

  it('measures consistency across repeated replayed runs', async () => {
    await withTempDir(async (dir) => {
      const paths = [1, 2, 3].map(index => join(dir, `trace-${index}.jsonl`))
      await Promise.all(paths.map((path, index) => writeTrace(
        path,
        successfulTraceEvents(),
        `run_replay_${index}`,
      )))

      const results = await replayTraces(paths)
      const summary = summarizeReplayConsistency(results)

      expect(summary).toMatchObject({
        runs: 3,
        consistentWithRecording: 3,
        inconsistentWithRecording: 0,
        majorityOutcome: 'success',
        majorityCount: 3,
      })
    })
  })
})
