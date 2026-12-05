import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { createRuleFinding, errorSignature, errorTextFromEvent, isInfrastructureMessage, summarize } from './types'

interface ErrorOccurrence {
  event: TraceEvent
  text: string
  signature: string
}

function collectErrors(events: readonly TraceEvent[]): Map<string, ErrorOccurrence[]> {
  const occurrences = new Map<string, ErrorOccurrence[]>()

  for (const event of events) {
    const text = errorTextFromEvent(event)
    const signature = text
      ? errorSignature(text)
      : undefined
    if (!text || !signature)
      continue

    const existing = occurrences.get(signature) ?? []
    existing.push({ event, text, signature })
    occurrences.set(signature, existing)
  }

  return occurrences
}

function isInfrastructureOccurrence(entry: ErrorOccurrence): boolean {
  return entry.event.type === 'error' || isInfrastructureMessage(entry.text)
}

function repeatedErrorFinding(entries: readonly ErrorOccurrence[]): Finding {
  const first = entries[0]
  const infrastructure = entries.some(isInfrastructureOccurrence)
  const titleText = summarize(first.text, 100)

  return createRuleFinding({
    id: `rule:repeated-errors:${first.event.seq}`,
    signal: 'repeated-errors',
    category: infrastructure
      ? 'infrastructure_failure'
      : 'environment_mismatch',
    severity: infrastructure
      ? 'high'
      : 'medium',
    confidence: infrastructure
      ? 0.7
      : 0.6,
    title: `Repeated error ${entries.length} times`,
    detail: `The agent encountered the same error ${entries.length} times: "${titleText}". Identical failures usually indicate a missing prerequisite or a stuck retry loop.`,
    suggestion: infrastructure
      ? 'Check the sandbox and provider logs before treating this as a documentation problem.'
      : 'Document the prerequisite or environment condition that causes this error, or explain how to recover.',
    evidence: entries.map(entry => ({
      seq: entry.event.seq,
      eventType: entry.event.type,
      description: `Repeated error signature: ${summarize(entry.signature, 100)}`,
    })),
  })
}

/**
 * Collapses repeated identical failures into one finding. The same message
 * twice is usually a stuck loop rather than two separate documentation
 * problems.
 */
export function detectRepeatedErrors(
  events: readonly TraceEvent[],
  options: FrictionSignalOptions,
): Finding[] {
  const findings: Finding[] = []

  for (const entries of collectErrors(events).values()) {
    if (entries.length >= options.repeatedErrorThreshold)
      findings.push(repeatedErrorFinding(entries))
  }

  return findings
}

export const repeatedErrorsSignal: FrictionSignal = {
  name: 'repeated-errors',
  detect: detectRepeatedErrors,
}
