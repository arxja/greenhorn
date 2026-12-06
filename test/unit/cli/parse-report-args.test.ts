import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseReportArgs } from '../../../src/cli/commands/report'
import { ReportError } from '../../../src/report'

const cwd = resolve('fixtures')

describe('report command arguments', () => {
  it('defaults to both formats in a greenhorn-report directory', () => {
    const options = parseReportArgs(['trace.jsonl'], cwd)

    expect(options).toEqual({
      tracePath: resolve(cwd, 'trace.jsonl'),
      outDir: resolve(cwd, 'greenhorn-report'),
      formats: ['markdown', 'html'],
    })
  })

  it('accepts a findings file and a custom output directory', () => {
    const options = parseReportArgs([
      'trace.jsonl',
      '--findings',
      'findings.json',
      '--out',
      'reports',
    ], cwd)

    expect(options).toMatchObject({
      tracePath: resolve(cwd, 'trace.jsonl'),
      findingsPath: resolve(cwd, 'findings.json'),
      outDir: resolve(cwd, 'reports'),
      formats: ['markdown', 'html'],
    })
  })

  it('supports markdown-only output', () => {
    const options = parseReportArgs(['trace.jsonl', '--format', 'md'], cwd)

    expect(options.formats).toEqual(['markdown'])
  })

  it('supports a comma-separated format list', () => {
    const options = parseReportArgs(['trace.jsonl', '--format', 'html,markdown'], cwd)

    expect(options.formats).toEqual(['html', 'markdown'])
  })

  it('rejects an unknown format', () => {
    expect(() => parseReportArgs(['trace.jsonl', '--format', 'pdf'], cwd))
      .toThrow(ReportError)
  })

  it('requires a trace file', () => {
    expect(() => parseReportArgs([], cwd)).toThrow(ReportError)
  })
})
