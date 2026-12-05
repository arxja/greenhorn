import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { createRuleFinding, errorTextFromEvent, isInfrastructureMessage, summarize } from './types'

/**
 * Infrastructure failures are reported, but as a separate kind so reports can
 * exclude them from "real" documentation friction.
 */
export function detectInfrastructureErrors(
  events: readonly TraceEvent[],
  _options: FrictionSignalOptions,
): Finding[] {
  const findings: Finding[] = []

  for (const event of events) {
    const text = errorTextFromEvent(event)

    if (event.type === 'error') {
      const message = text ?? 'The run recorded an error event.'
      findings.push(createRuleFinding({
        id: `rule:infrastructure:${event.seq}`,
        signal: 'infrastructure',
        category: 'infrastructure_failure',
        severity: 'high',
        confidence: 0.9,
        title: 'Run error',
        detail: `The harness recorded an error: "${summarize(message, 180)}".`,
        suggestion: 'Resolve the harness or provider error before evaluating the documentation.',
        evidence: [
          {
            seq: event.seq,
            eventType: event.type,
            description: summarize(message, 100),
          },
        ],
      }))
      continue
    }

    if (!text || !isInfrastructureMessage(text))
      continue

    const verification = event.type === 'verification.finished'
    findings.push(createRuleFinding({
      id: `rule:infrastructure:${event.seq}`,
      signal: 'infrastructure',
      category: 'infrastructure_failure',
      severity: 'high',
      confidence: verification
        ? 0.95
        : 0.8,
      title: verification
        ? 'Verification infrastructure failed'
        : 'Sandbox or tooling failure',
      detail: `${verification
        ? 'The independent verification could not run'
        : 'A tool reported an infrastructure problem'}: "${summarize(text, 180)}".`,
      suggestion: 'Fix the sandbox, network, or provider failure and rerun before drawing documentation conclusions.',
      evidence: [
        {
          seq: event.seq,
          eventType: event.type,
          description: summarize(text, 100),
        },
      ],
    }))
  }

  return findings
}

export const infrastructureSignal: FrictionSignal = {
  name: 'infrastructure',
  detect: detectInfrastructureErrors,
}
