import type { TraceEvent } from '../../../src/events/schema'
import { describe, expect, it } from 'vitest'
import { traceFromEvents } from '../../../src/events/reader'
import { analyzeFriction } from '../../../src/friction/analyzer'
import { FRICTION_PROMPT_VERSION } from '../../../src/friction/prompts'
import { FrictionValidationError } from '../../../src/friction/schema'
import { FakeModelProvider, modelResponse } from '../../helpers/fake-model'

const spec = {
  goal: 'set up the project',
  docsPath: 'README.md',
  verifyCommand: 'pnpm test',
  maxSteps: 10,
  timeoutMs: 60_000,
  maxCostUsd: 1,
}

function event(seq: number, type: TraceEvent['type'], data: Record<string, unknown> = {}): TraceEvent {
  return {
    version: 1,
    runId: 'run_1',
    seq,
    timestamp: `2026-01-01T00:00:0${seq}.000Z`,
    type,
    data,
  }
}

function trace() {
  return traceFromEvents([
    event(0, 'run.started', { spec }),
    event(1, 'tool.call', {
      name: 'bash',
      toolCallId: 'call_1',
      input: { command: 'pnpm install' },
    }),
    event(2, 'tool.result', {
      name: 'bash',
      toolCallId: 'call_1',
      isError: true,
      content: 'exitCode: 127\ntimedOut: false\ndurationMs: 1200\nstdout: (empty)\nstderr: pnpm: command not found',
    }),
    event(3, 'run.finished', { outcome: 'failed' }),
  ])
}

const llmPayload = {
  findings: [
    {
      category: 'missing_prerequisite',
      severity: 'high',
      confidence: 0.9,
      title: 'pnpm is not installed',
      detail: 'The README assumes pnpm is already available.',
      suggestion: 'Document how to install pnpm first.',
      evidence: [
        { seq: 2, eventType: 'tool.result', description: 'pnpm was not found' },
      ],
    },
  ],
}

describe('friction analyzer', () => {
  it('merges rule findings with a validated model pass', async () => {
    const provider = new FakeModelProvider([
      modelResponse({
        content: JSON.stringify(llmPayload),
      }),
    ])

    const result = await analyzeFriction(trace(), { provider })

    expect(result.runId).toBe('run_1')
    expect(result.signalFindings).toHaveLength(1)
    expect(result.llmFindings).toHaveLength(1)
    expect(result.findings).toHaveLength(2)
    expect(result.findings.map(finding => finding.source)).toEqual(['rule', 'llm'])
    expect(result.llmFindings[0]).toMatchObject({
      id: 'llm-1',
      category: 'missing_prerequisite',
      confidence: 0.9,
    })
    expect(result.costUsd).toBeGreaterThan(0)
    expect(result.promptVersion).toBe(FRICTION_PROMPT_VERSION)

    expect(provider.requests[0].tools).toEqual([])
    expect(provider.requests[0].system).toContain('documentation friction analyst')
    expect(provider.requests[0].messages[0].content as string).toContain('"seq":2')
  })

  it('accepts JSON wrapped in a markdown fence', async () => {
    const provider = new FakeModelProvider([
      modelResponse({ content: `\`\`\`json\n${JSON.stringify(llmPayload)}\n\`\`\`` }),
    ])

    const result = await analyzeFriction(trace(), { provider })
    expect(result.llmFindings).toHaveLength(1)
  })

  it('drops model findings whose evidence is not in the trace', async () => {
    const provider = new FakeModelProvider([
      modelResponse({
        content: JSON.stringify({
          findings: [
            {
              ...llmPayload.findings[0],
              evidence: [
                { seq: 999, eventType: 'tool.result' },
              ],
            },
          ],
        }),
      }),
    ])

    const result = await analyzeFriction(trace(), { provider })

    expect(result.llmFindings).toEqual([])
    expect(result.droppedFindings).toHaveLength(1)
    expect(result.findings).toEqual(result.signalFindings)
  })

  it('rejects model output that fails schema validation', async () => {
    const provider = new FakeModelProvider([
      modelResponse({
        content: JSON.stringify({
          findings: [
            {
              category: 'made_up',
              severity: 'high',
              confidence: 2,
              title: 'Bad',
              detail: 'Bad',
              evidence: [],
            },
          ],
        }),
      }),
    ])

    await expect(analyzeFriction(trace(), { provider })).rejects.toThrow(FrictionValidationError)
  })

  it('rejects output without JSON', async () => {
    const provider = new FakeModelProvider([
      modelResponse({ content: 'I could not find any friction.' }),
    ])

    await expect(analyzeFriction(trace(), { provider })).rejects.toThrow(FrictionValidationError)
  })
})
