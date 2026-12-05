import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTraceEvents, readTrace, traceFromEvents } from '../../../src/events/reader'
import { TraceValidationError } from '../../../src/events/schema'
import { withTempDir } from '../../helpers/temp-dir'

const spec = {
  goal: 'set up the project',
  docsPath: './README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 60_000,
  maxCostUsd: 1,
}

function event(seq: number, type: string, data: Record<string, unknown> = {}, runId = 'run_1'): string {
  return JSON.stringify({
    version: 1,
    runId,
    seq,
    timestamp: `2026-01-01T00:00:0${seq}.000Z`,
    type,
    data,
  })
}

describe('trace reader', () => {
  it('parses JSONL and ignores blank lines', () => {
    const events = parseTraceEvents([
      event(0, 'run.started', { spec }),
      '',
      event(1, 'run.finished', { outcome: 'success' }),
      '',
    ].join('\n'))

    expect(events).toHaveLength(2)
    expect(events[1]).toMatchObject({
      type: 'run.finished',
      data: { outcome: 'success' },
    })
  })

  it('reconstructs a trace from its events', async () => {
    await withTempDir(async (dir) => {
      const filePath = join(dir, 'trace.jsonl')
      await writeFile(filePath, [
        event(0, 'run.started', { spec }),
        event(1, 'verification.finished', { status: 'passed', exitCode: 0 }),
        event(2, 'run.finished', { outcome: 'success' }),
      ].join('\n'))

      const trace = await readTrace(filePath)

      expect(trace).toMatchObject({
        runId: 'run_1',
        spec,
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:02.000Z',
        outcome: 'success',
      })
      expect(trace.events).toHaveLength(3)
    })
  })

  it('rejects a trace without a run.started event', () => {
    const events = parseTraceEvents(event(0, 'run.finished', { outcome: 'success' }))
    expect(() => traceFromEvents(events)).toThrow(TraceValidationError)
  })

  it('rejects events from different runs', () => {
    const events = parseTraceEvents([
      event(0, 'run.started', { spec }),
      event(1, 'run.finished', { outcome: 'success' }, 'run_2'),
    ].join('\n'))

    expect(() => traceFromEvents(events)).toThrow(TraceValidationError)
  })

  it('rejects sequence numbers that do not increase', () => {
    const events = parseTraceEvents([
      event(0, 'run.started', { spec }),
      event(0, 'run.finished', { outcome: 'success' }),
    ].join('\n'))

    expect(() => traceFromEvents(events)).toThrow(TraceValidationError)
  })

  it('rejects malformed JSON with a line number', () => {
    try {
      parseTraceEvents(`${event(0, 'run.started', { spec })}\nnot-json`)
      throw new Error('expected parseTraceEvents to throw')
    }
    catch (error) {
      expect(error).toBeInstanceOf(TraceValidationError)
      expect((error as TraceValidationError).issues[0]?.path).toBe('line 2')
    }
  })
})
