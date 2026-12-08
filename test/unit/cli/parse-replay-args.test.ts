import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseReplayArgs } from '../../../src/cli/commands/replay'
import { ReplayError } from '../../../src/replay'

const cwd = resolve('fixtures')

describe('replay command arguments', () => {
  it('parses trace path and defaults', () => {
    expect(parseReplayArgs(['trace.jsonl'], cwd)).toEqual({
      tracePath: resolve(cwd, 'trace.jsonl'),
      formats: ['markdown', 'html'],
      json: false,
    })
  })

  it('accepts output options', () => {
    expect(parseReplayArgs([
      'trace.jsonl',
      '--out',
      'reports',
      '--format',
      'md',
      '--json',
    ], cwd)).toEqual({
      tracePath: resolve(cwd, 'trace.jsonl'),
      outDir: resolve(cwd, 'reports'),
      formats: ['markdown'],
      json: true,
    })
  })

  it('requires a trace file', () => {
    expect(() => parseReplayArgs([], cwd)).toThrow(ReplayError)
  })
})
