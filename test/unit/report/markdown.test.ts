import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTrace } from '../../../src/events/reader'
import { runFrictionSignals } from '../../../src/friction/signals'
import { buildReport } from '../../../src/report'
import { renderMarkdownReport } from '../../../src/report/markdown'

const tracePath = fileURLToPath(new URL('../../fixtures/traces/sample-trace.jsonl', import.meta.url))

describe('markdown report', () => {
  it('renders the outcome, configuration, timeline, and findings', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({
      trace,
      findings: runFrictionSignals(trace.events),
      generatedAt: new Date('2026-02-01T00:00:00.000Z'),
      environment: { Node: 'v24.1.0' },
    })

    const markdown = renderMarkdownReport(data)

    expect(markdown).toContain('# Greenhorn run report')
    expect(markdown).toContain('Run `run_fixture`')
    expect(markdown).toContain('| Outcome | **Failed** |')
    expect(markdown).toContain('| Verification | failed, exit code 127, 1m 30s |')
    expect(markdown).toContain('| Time to first success | Not reached |')
    expect(markdown).toContain('## Run configuration')
    expect(markdown).toContain('| Verification command | `pnpm test` |')
    expect(markdown).toContain('## Model and environment')
    expect(markdown).toContain('| Node | `v24.1.0` |')
    expect(markdown).toContain('## Timeline')
    expect(markdown).toContain('| 0 ms | 0 | Run started |')
    expect(markdown).toContain('## Friction points')
    expect(markdown).toContain('### 1. Command exited with code 127')
    expect(markdown).toContain('- Event #5 (tool.result)')
    expect(markdown).toContain('## Infrastructure findings')
    expect(markdown).toContain('## Suggested documentation fixes')
  })

  it('uses rule findings when no analysis findings are supplied', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({ trace })

    expect(data.findings.length).toBeGreaterThan(0)
    expect(data.frictionFindings.length).toBeGreaterThan(0)
    expect(data.infrastructureFindings.length).toBeGreaterThan(0)
    expect(data.suggestions.length).toBeGreaterThan(0)
  })

  it('escapes table delimiters in report values', async () => {
    const trace = await readTrace(tracePath)
    const data = buildReport({
      trace: {
        ...trace,
        spec: {
          ...trace.spec,
          goal: 'install | then test',
        },
      },
      findings: [],
      generatedAt: new Date('2026-02-01T00:00:00.000Z'),
    })

    const markdown = renderMarkdownReport(data)

    expect(markdown).toContain('install \\| then test')
    expect(markdown).toContain('No documentation friction was recorded.')
  })
})
