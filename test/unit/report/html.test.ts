import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTrace } from '../../../src/events/reader'
import { buildReport, renderReport, ReportError, writeReport } from '../../../src/report'
import { renderHtmlReport } from '../../../src/report/html'
import { withTempDir } from '../../helpers/temp-dir'

const tracePath = fileURLToPath(new URL('../../fixtures/traces/sample-trace.jsonl', import.meta.url))

describe('html report', () => {
  it('renders a self-contained static document', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({
      trace,
      generatedAt: new Date('2026-02-01T00:00:00.000Z'),
    })

    const html = renderHtmlReport(data)

    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<style>')
    expect(html).not.toContain('<script')
    expect(html).toContain('Greenhorn run report')
    expect(html).toContain('run_fixture')
    expect(html).toContain('Verification failed')
    expect(html).toContain('Friction points')
    expect(html).toContain('Suggested documentation fixes')
    expect(html).toContain('<h4>Evidence</h4>')
  })

  it('escapes trace values before inserting them into the document', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({
      trace: {
        ...trace,
        spec: {
          ...trace.spec,
          goal: '<script>alert("x")</script>',
        },
      },
      findings: [],
    })

    const html = renderHtmlReport(data)

    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
  })

  it('renders both formats from one report model', async () => {
    const trace = await readTrace(tracePath)
    const rendered = renderReport(buildReport({ trace }))

    expect(rendered.markdown).toContain('# Greenhorn run report')
    expect(rendered.html).toContain('<h1>Greenhorn run report</h1>')
  })

  it('writes the requested formats using the run id as the base name', async () => {
    await withTempDir(async (dir) => {
      const trace = await readTrace(tracePath)
      const data = buildReport({ trace })
      const written = await writeReport(data, {
        outDir: join(dir, 'reports'),
        formats: ['markdown', 'html'],
      })

      expect(written.markdownPath).toBe(join(dir, 'reports', 'run_fixture.md'))
      expect(written.htmlPath).toBe(join(dir, 'reports', 'run_fixture.html'))

      if (!written.markdownPath || !written.htmlPath)
        throw new Error('expected both report files to be written')

      expect(await readFile(written.markdownPath, 'utf8')).toContain('# Greenhorn run report')
      expect(await readFile(written.htmlPath, 'utf8')).toContain('<!doctype html>')
    })
  })

  it('rejects an empty format list', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({ trace })

    await expect(writeReport(data, { outDir: 'reports', formats: [] }))
      .rejects
      .toThrow(ReportError)
  })
})
