import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTrace } from '../../src/events/reader'
import { analyzeFriction } from '../../src/friction/analyzer'
import { FakeModelProvider, modelResponse } from '../helpers/fake-model'

const tracePath = fileURLToPath(new URL('../fixtures/traces/sample-trace.jsonl', import.meta.url))

describe('friction analysis integration', () => {
  it('produces structured findings that point at real trace events', async () => {
    const trace = await readTrace(tracePath)
    const provider = new FakeModelProvider([
      modelResponse({
        content: JSON.stringify({
          findings: [
            {
              category: 'missing_prerequisite',
              severity: 'high',
              confidence: 0.9,
              title: 'pnpm is never installed',
              detail: 'The README tells the reader to run pnpm install but never says how pnpm gets installed.',
              suggestion: 'Add a prerequisites section with the supported Node and pnpm versions.',
              evidence: [
                { seq: 5, eventType: 'tool.result', description: 'The first install attempt fails because pnpm is absent.' },
                { seq: 11, eventType: 'tool.result', description: 'The retry fails the same way.' },
              ],
            },
          ],
        }),
      }),
    ])

    const result = await analyzeFriction(trace, { provider })

    expect(result.runId).toBe('run_fixture')
    expect(result.findings.length).toBeGreaterThanOrEqual(7)
    expect(result.llmFindings).toHaveLength(1)
    expect(result.droppedFindings).toEqual([])

    const signals = new Set(result.signalFindings.map(finding => finding.signal))
    expect(signals).toContain('non-zero-exit')
    expect(signals).toContain('repeated-commands')
    expect(signals).toContain('repeated-errors')
    expect(signals).toContain('long-waits')
    expect(signals).toContain('infrastructure')

    const eventBySeq = new Map(trace.events.map(event => [event.seq, event]))
    for (const finding of result.findings) {
      expect(finding.evidence.length).toBeGreaterThan(0)
      expect(finding.severity).toMatch(/^(?:low|medium|high)$/)
      expect(finding.confidence).toBeGreaterThanOrEqual(0)
      expect(finding.confidence).toBeLessThanOrEqual(1)

      for (const reference of finding.evidence) {
        const event = eventBySeq.get(reference.seq)
        expect(event, `evidence seq ${reference.seq} must exist`).toBeDefined()
        expect(event?.type).toBe(reference.eventType)
      }
    }

    const infrastructure = result.findings.filter(finding => finding.kind === 'infrastructure')
    const friction = result.findings.filter(finding => finding.kind === 'friction')

    expect(infrastructure.length).toBeGreaterThan(0)
    expect(friction.length).toBeGreaterThan(0)
    for (const finding of infrastructure)
      expect(finding.category).toBe('infrastructure_failure')
    for (const finding of friction)
      expect(finding.category).not.toBe('infrastructure_failure')
  })
})
