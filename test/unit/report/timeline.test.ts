import type { EventType, Trace, TraceEvent } from '../../../src/events/schema'
import { describe, expect, it } from 'vitest'
import { buildTimeline, computeMetrics, summarizeRun } from '../../../src/report/timeline'

const spec = {
  goal: 'set up the project and run the tests',
  docsPath: 'README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 60_000,
  maxCostUsd: 1,
}

function event(
  seq: number,
  type: EventType,
  timestamp: string,
  data: Record<string, unknown> = {},
): TraceEvent {
  return {
    version: 1,
    runId: 'run_1',
    seq,
    timestamp,
    type,
    data,
  }
}

function toolResult(seq: number, timestamp: string, failed: boolean): TraceEvent {
  return event(seq, 'tool.result', timestamp, {
    name: 'bash',
    toolCallId: `call_${seq}`,
    isError: failed,
    content: [
      `exitCode: ${failed
        ? 127
        : 0}`,
      'timedOut: false',
      'durationMs: 100',
      'stdout: (empty)',
      `stderr: ${failed
        ? 'pnpm: command not found'
        : '(empty)'}`,
    ].join('\n'),
  })
}

function successfulTrace(): Trace {
  return {
    version: 1,
    runId: 'run_1',
    spec,
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:05.000Z',
    outcome: 'success',
    events: [
      event(0, 'run.started', '2026-01-01T00:00:00.000Z', { spec }),
      event(1, 'step.started', '2026-01-01T00:00:00.100Z', { step: 1 }),
      event(2, 'model.request', '2026-01-01T00:00:00.200Z', { step: 1, model: 'fake-model' }),
      event(3, 'model.response', '2026-01-01T00:00:01.000Z', {
        step: 1,
        text: 'Installing dependencies.',
        costUsd: 0.1,
      }),
      event(4, 'tool.call', '2026-01-01T00:00:01.100Z', {
        step: 1,
        name: 'bash',
        toolCallId: 'call_4',
        input: { command: 'pnpm install' },
      }),
      toolResult(5, '2026-01-01T00:00:02.000Z', true),
      event(6, 'tool.call', '2026-01-01T00:00:02.100Z', {
        step: 1,
        name: 'bash',
        toolCallId: 'call_6',
        input: { command: 'pnpm install' },
      }),
      toolResult(7, '2026-01-01T00:00:04.000Z', false),
      event(8, 'verification.started', '2026-01-01T00:00:04.500Z', { command: 'pnpm test' }),
      event(9, 'verification.finished', '2026-01-01T00:00:05.000Z', {
        command: 'pnpm test',
        status: 'passed',
        exitCode: 0,
        durationMs: 500,
        timedOut: false,
      }),
      event(10, 'run.finished', '2026-01-01T00:00:05.000Z', {
        outcome: 'success',
        agentOutcome: 'success',
        stopReason: 'finished',
        summary: 'Tests passed.',
        steps: 1,
        costUsd: 0.25,
        durationMs: 5000,
        inconsistent: false,
      }),
    ],
  }
}

describe('report timeline', () => {
  it('labels events and measures offsets from the run start', () => {
    const timeline = buildTimeline(successfulTrace())
    const bySeq = new Map(timeline.map(entry => [entry.seq, entry]))

    expect(timeline).toHaveLength(11)
    expect(bySeq.get(0)).toMatchObject({
      seq: 0,
      offsetMs: 0,
      label: 'Run started',
      level: 'info',
    })
    expect(bySeq.get(4)).toMatchObject({
      label: 'bash call',
      detail: 'pnpm install',
    })
    expect(bySeq.get(5)).toMatchObject({
      seq: 5,
      offsetMs: 2000,
      label: 'bash result',
      level: 'warning',
    })
    expect(bySeq.get(5)?.detail).toContain('exit 127')
    expect(bySeq.get(7)).toMatchObject({
      seq: 7,
      offsetMs: 4000,
      level: 'success',
    })
    expect(bySeq.get(8)).toMatchObject({
      label: 'Verification started',
      detail: 'pnpm test',
    })
    expect(bySeq.get(9)).toMatchObject({
      label: 'Verification passed',
      level: 'success',
    })
  })

  it('computes time to first success and activity counts', () => {
    const metrics = computeMetrics(successfulTrace())

    expect(metrics).toMatchObject({
      durationMs: 5000,
      timeToFirstSuccessMs: 4000,
      firstSuccessSeq: 7,
      modelRequests: 1,
      toolCalls: 2,
      failedToolCalls: 1,
      steps: 1,
      costUsd: 0.25,
    })
  })

  it('returns null time to first success when every command failed', () => {
    const trace = successfulTrace()
    trace.events = trace.events.filter(event => event.seq !== 7 && event.seq !== 9)
    trace.events.push(event(9, 'verification.finished', '2026-01-01T00:00:05.000Z', {
      command: 'pnpm test',
      status: 'failed',
      exitCode: 1,
      durationMs: 500,
      timedOut: false,
    }))

    const metrics = computeMetrics(trace)

    expect(metrics.timeToFirstSuccessMs).toBeNull()
    expect(metrics.firstSuccessSeq).toBeNull()
  })

  it('summarizes the final outcome and verification', () => {
    const run = summarizeRun(successfulTrace())

    expect(run).toMatchObject({
      outcome: 'success',
      agentOutcome: 'success',
      stopReason: 'finished',
      summary: 'Tests passed.',
      durationMs: 5000,
      inconsistent: false,
      verification: {
        command: 'pnpm test',
        status: 'passed',
        exitCode: 0,
        durationMs: 500,
        timedOut: false,
      },
    })
  })

  it('falls back to trace timestamps when run.finished has no duration', () => {
    const trace = successfulTrace()
    trace.events = trace.events.filter(event => event.type !== 'run.finished')
    trace.events.push(event(10, 'run.finished', '2026-01-01T00:00:05.000Z', {
      outcome: 'success',
    }))

    expect(summarizeRun(trace).durationMs).toBe(5000)
  })
})
