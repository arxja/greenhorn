import { describe, expect, it } from 'vitest'
import { parseTrace, parseTraceEvent, TraceValidationError } from '../../../src/events/schema'

const event = {
  version: 1,
  runId: 'run-1',
  seq: 0,
  timestamp: '2026-01-01T00:00:00.000Z',
  type: 'run.started',
} as const

const spec = {
  goal: 'set up the project',
  docsPath: './README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 60_000,
  maxCostUsd: 1,
}

describe('trace schema', () => {
  it('parses an event and defaults its payload', () => {
    expect(parseTraceEvent(event)).toEqual({ ...event, data: {} })
  })

  it('rejects unknown event types', () => {
    try {
      parseTraceEvent({ ...event, type: 'mystery.event' })
      throw new Error('expected parseTraceEvent to throw')
    }
    catch (error) {
      expect(error).toBeInstanceOf(TraceValidationError)
      expect((error as TraceValidationError).issues[0]?.path).toBe('type')
    }
  })

  it('rejects malformed timestamps', () => {
    expect(() => parseTraceEvent({ ...event, timestamp: 'yesterday' }))
      .toThrowError(TraceValidationError)
  })

  it('parses a trace and fills in an unfinished run', () => {
    const trace = {
      version: 1,
      runId: 'run-1',
      spec,
      startedAt: '2026-01-01T00:00:00.000Z',
      events: [event],
    }

    expect(parseTrace(trace)).toEqual({
      ...trace,
      finishedAt: null,
      outcome: null,
      events: [
        { ...event, data: {} },
      ],
    })
  })

  it('accepts a final outcome from the outcome enum', () => {
    const trace = {
      version: 1,
      runId: 'run-1',
      spec,
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:01:00.000Z',
      outcome: 'gave_up',
      events: [],
    }

    expect(parseTrace(trace).outcome).toBe('gave_up')
  })

  it('rejects an outcome outside the outcome enum', () => {
    const trace = {
      version: 1,
      runId: 'run-1',
      spec,
      startedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'passed',
      events: [],
    }

    expect(() => parseTrace(trace)).toThrowError(TraceValidationError)
  })
})
