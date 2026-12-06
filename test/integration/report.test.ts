import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTrace } from '../../src/events/reader'
import { runFrictionSignals } from '../../src/friction/signals'
import { buildReport, writeReport } from '../../src/report'
import { withTempDir } from '../helpers/temp-dir'

const tracePath = fileURLToPath(new URL('../fixtures/traces/sample-trace.jsonl', import.meta.url))

describe('report generation integration', () => {
  it('turns a recorded trace into inspectable markdown and html', async () => {
    await withTempDir(async (dir) => {
      const trace = await readTrace(tracePath)
      const findings = runFrictionSignals(trace.events)
      const data = buildReport({
        trace,
        findings,
        generatedAt: new Date('2026-02-01T00:00:00.000Z'),
        environment: {
          Node: 'v24.1.0',
          Platform: 'test',
        },
      })
      const written = await writeReport(data, { outDir: dir })

      if (!written.markdownPath || !written.htmlPath)
        throw new Error('expected both report files to be written')

      expect(written.markdownPath).toBe(join(dir, 'run_fixture.md'))
      expect(written.htmlPath).toBe(join(dir, 'run_fixture.html'))

      const markdown = await readFile(written.markdownPath, 'utf8')
      const html = await readFile(written.htmlPath, 'utf8')

      expect(markdown).toContain('## Timeline')
      expect(markdown).toContain('| Outcome | **Failed** |')
      expect(markdown).toContain('Time to first success')
      expect(markdown).toContain('## Friction points')
      expect(markdown).toContain('Event #15 (verification.finished)')
      expect(markdown).toContain('## Suggested documentation fixes')

      expect(html).toContain('<!doctype html>')
      expect(html).toContain('Time to first success')
      expect(html).toContain('Friction points')
      expect(html).toContain('Suggested documentation fixes')
    })
  })
})
