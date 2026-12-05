import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTraceWriter } from '../../../src/events/writer'
import { createRunContext } from '../../../src/run/run-context'
import { withTempDir } from '../../helpers/temp-dir'

const limits = { maxSteps: 10, timeoutMs: 1000, maxCostUsd: 1 }

function fixedNow(): Date {
  return new Date('2026-01-01T00:00:00.000Z')
}

describe('createTraceWriter', () => {
  it('writes buffered events as JSONL', async () => {
    await withTempDir(async (dir) => {
      const filePath = join(dir, 'nested', 'trace.jsonl')
      const writer = createTraceWriter(filePath)
      const context = createRunContext({
        runId: 'run_1',
        limits,
        now: fixedNow,
        onEvent: writer.write,
      })

      context.record('run.started', {
        spec: { goal: 'test' },
      })
      context.record('run.finished', { outcome: 'success' })
      await writer.close()

      const contents = await readFile(filePath, 'utf8')
      const lines = contents.trim().split('\n')
      expect(lines).toHaveLength(2)
      expect(JSON.parse(lines[0])).toMatchObject({
        runId: 'run_1',
        seq: 0,
        type: 'run.started',
      })
      expect(JSON.parse(lines[1])).toMatchObject({
        runId: 'run_1',
        seq: 1,
        type: 'run.finished',
      })
    })
  })

  it('replaces an existing trace unless appending is requested', async () => {
    await withTempDir(async (dir) => {
      const filePath = join(dir, 'trace.jsonl')
      await writeFile(filePath, 'stale\n')

      const writer = createTraceWriter(filePath)
      const context = createRunContext({
        runId: 'run_1',
        limits,
        now: fixedNow,
        onEvent: writer.write,
      })
      context.record('run.started', {})
      await writer.close()

      expect(await readFile(filePath, 'utf8')).not.toContain('stale')
    })
  })

  it('appends across writers when requested', async () => {
    await withTempDir(async (dir) => {
      const filePath = join(dir, 'trace.jsonl')

      for (const runId of ['run_1', 'run_2']) {
        const writer = createTraceWriter(filePath, { append: true })
        const context = createRunContext({
          runId,
          limits,
          now: fixedNow,
          onEvent: writer.write,
        })
        context.record('run.started', {})
        await writer.close()
      }

      const lines = (await readFile(filePath, 'utf8')).trim().split('\n')
      expect(lines.map(line => JSON.parse(line).runId)).toEqual(['run_1', 'run_2'])
    })
  })

  it('rejects writes after close', async () => {
    await withTempDir(async (dir) => {
      const writer = createTraceWriter(join(dir, 'trace.jsonl'))
      await writer.close()

      expect(() => writer.write({
        version: 1,
        runId: 'run_1',
        seq: 0,
        timestamp: '2026-01-01T00:00:00.000Z',
        type: 'run.started',
        data: {},
      })).toThrow('closed')
    })
  })
})
