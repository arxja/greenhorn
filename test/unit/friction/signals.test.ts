import type { EventType, TraceEvent } from '../../../src/events/schema'
import { describe, expect, it } from 'vitest'
import { runFrictionSignals } from '../../../src/friction/signals'
import { infrastructureSignal } from '../../../src/friction/signals/infrastructure'
import { longWaitsSignal } from '../../../src/friction/signals/long-waits'
import { nonZeroExitSignal } from '../../../src/friction/signals/non-zero-exit'
import { repeatedCommandsSignal } from '../../../src/friction/signals/repeated-commands'
import { repeatedErrorsSignal } from '../../../src/friction/signals/repeated-errors'

function event(seq: number, type: EventType, data: Record<string, unknown> = {}): TraceEvent {
  return {
    version: 1,
    runId: 'run_1',
    seq,
    timestamp: `2026-01-01T00:00:0${seq}.000Z`,
    type,
    data,
  }
}

function bashResult(seq: number, content: string, isError = true): TraceEvent {
  return event(seq, 'tool.result', {
    name: 'bash',
    toolCallId: `call_${seq}`,
    isError,
    content,
  })
}

function bashCall(seq: number, command: string): TraceEvent {
  return event(seq, 'tool.call', {
    name: 'bash',
    toolCallId: `call_${seq}`,
    input: { command },
  })
}

const failedInstall = [
  'exitCode: 127',
  'timedOut: false',
  'durationMs: 1200',
  'stdout: (empty)',
  'stderr: pnpm: command not found',
].join('\n')

describe('friction signals', () => {
  it('detects non-zero exit codes but leaves timeouts to the long-wait signal', () => {
    const events = [
      bashResult(1, failedInstall),
      bashResult(2, 'exitCode: null\ntimedOut: true\ndurationMs: 60000\nstdout: (empty)\nstderr: timeout'),
    ]

    const findings = nonZeroExitSignal.detect(events, {
      longWaitMs: 60_000,
      repeatedCommandThreshold: 2,
      repeatedErrorThreshold: 2,
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      category: 'incorrect_command',
      severity: 'high',
      evidence: [
        { seq: 1, eventType: 'tool.result' },
      ],
    })
  })

  it('detects repeated commands', () => {
    const events = [
      bashCall(1, 'pnpm install'),
      bashCall(2, 'pnpm  install'),
      bashCall(3, 'pnpm test'),
    ]

    const findings = repeatedCommandsSignal.detect(events, {
      longWaitMs: 60_000,
      repeatedCommandThreshold: 2,
      repeatedErrorThreshold: 2,
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      category: 'ambiguous_instruction',
      evidence: [
        { seq: 1 },
        { seq: 2 },
      ],
    })
  })

  it('detects long waits and timeouts', () => {
    const events = [
      bashResult(1, 'exitCode: 0\ntimedOut: false\ndurationMs: 120000\nstdout: done\nstderr: (empty)', false),
      bashResult(2, 'exitCode: null\ntimedOut: true\ndurationMs: 30000\nstdout: (empty)\nstderr: (empty)'),
    ]

    const findings = longWaitsSignal.detect(events, {
      longWaitMs: 60_000,
      repeatedCommandThreshold: 2,
      repeatedErrorThreshold: 2,
    })

    expect(findings).toHaveLength(2)
    expect(findings[0]).toMatchObject({ category: 'undocumented_step', severity: 'low' })
    expect(findings[1]).toMatchObject({ category: 'environment_mismatch', severity: 'high' })
  })

  it('collapses repeated identical errors', () => {
    const events = [
      bashResult(1, 'exitCode: 1\ntimedOut: false\ndurationMs: 10\nstdout: (empty)\nstderr: permission denied for pid 1234'),
      bashResult(2, 'exitCode: 1\ntimedOut: false\ndurationMs: 10\nstdout: (empty)\nstderr: permission denied for pid 9999'),
    ]

    const findings = repeatedErrorsSignal.detect(events, {
      longWaitMs: 60_000,
      repeatedCommandThreshold: 2,
      repeatedErrorThreshold: 2,
    })

    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({
      category: 'environment_mismatch',
      kind: 'friction',
      evidence: [
        { seq: 1 },
        { seq: 2 },
      ],
    })
  })

  it('classifies harness failures as infrastructure, not documentation friction', () => {
    const events = [
      event(1, 'error', { message: 'sandbox connection refused' }),
      event(2, 'verification.finished', {
        command: 'pnpm test',
        status: 'error',
        error: 'sandbox crashed',
      }),
    ]

    const findings = infrastructureSignal.detect(events, {
      longWaitMs: 60_000,
      repeatedCommandThreshold: 2,
      repeatedErrorThreshold: 2,
    })

    expect(findings).toHaveLength(2)
    for (const finding of findings) {
      expect(finding).toMatchObject({
        category: 'infrastructure_failure',
        kind: 'infrastructure',
        severity: 'high',
      })
    }
  })

  it('runs the signal registry in a stable order', () => {
    const events = [
      bashCall(1, 'pnpm install'),
      bashResult(2, failedInstall),
      bashCall(3, 'pnpm install'),
    ]

    const names = runFrictionSignals(events).map(finding => finding.signal)

    expect(names).toEqual(['non-zero-exit', 'repeated-commands'])
  })
})
