import type { EventType, TraceEvent } from '../../../src/events/schema'
import type { Finding } from '../../../src/friction/schema'
import { describe, expect, it } from 'vitest'
import {
  FrictionValidationError,
  groundFindings,
  parseFrictionFindings,
  parseLlmFrictionResponse,
} from '../../../src/friction/schema'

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

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: 'finding-1',
    source: 'rule',
    kind: 'friction',
    category: 'incorrect_command',
    severity: 'medium',
    confidence: 0.7,
    title: 'Command failed',
    detail: 'The documented command failed.',
    evidence: [
      { seq: 1, eventType: 'tool.result' },
    ],
    ...overrides,
  }
}

describe('friction schema', () => {
  it('accepts a grounded finding', () => {
    expect(parseFrictionFindings([
      finding(),
    ])).toHaveLength(1)
  })

  it('requires at least one evidence reference', () => {
    expect(() => parseFrictionFindings([
      finding({ evidence: [] }),
    ])).toThrow(FrictionValidationError)
  })

  it('rejects confidence outside 0..1', () => {
    expect(() => parseFrictionFindings([
      finding({ confidence: 1.5 }),
    ])).toThrow(FrictionValidationError)
  })

  it('requires infrastructure failures to use the infrastructure kind', () => {
    expect(() => parseFrictionFindings([
      finding({ category: 'infrastructure_failure', kind: 'friction' }),
    ])).toThrow(FrictionValidationError)
  })

  it('drops evidence that does not reference an existing event', () => {
    const result = groundFindings([
      finding({
        evidence: [
          { seq: 1, eventType: 'tool.result' },
          { seq: 99, eventType: 'tool.result' },
        ],
      }),
    ], [
      event(1, 'tool.result'),
    ])

    expect(result.findings[0].evidence).toEqual([
      { seq: 1, eventType: 'tool.result' },
    ])
    expect(result.dropped).toEqual([])
  })

  it('drops evidence that cites the wrong event type', () => {
    const result = groundFindings([
      finding({
        evidence: [
          { seq: 1, eventType: 'error' },
        ],
      }),
    ], [
      event(1, 'tool.result'),
    ])

    expect(result.findings).toEqual([])
    expect(result.dropped).toHaveLength(1)
  })

  it('validates the model response shape', () => {
    expect(() => parseLlmFrictionResponse({
      findings: [
        { category: 'not-a-category' },
      ],
    }))
      .toThrow(FrictionValidationError)
  })
})
