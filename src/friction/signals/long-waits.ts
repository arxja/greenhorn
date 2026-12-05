import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { createRuleFinding, readCommandFacts, summarize } from './types'

function isCommandResult(event: TraceEvent): boolean {
  return event.type === 'tool.result'
    || event.type === 'command.finished'
    || event.type === 'verification.finished'
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`
}

function longWaitFinding(
  event: TraceEvent,
  options: FrictionSignalOptions,
): Finding | undefined {
  if (!isCommandResult(event))
    return undefined

  const facts = readCommandFacts(event)
  const { durationMs } = facts
  const timedOut = facts.timedOut === true

  if (!timedOut && (durationMs === undefined || durationMs < options.longWaitMs))
    return undefined

  const command = facts.command
  const commandLabel = command
    ? `\`${summarize(command, 100)}\``
    : 'A command'
  const wait = durationMs === undefined
    ? 'an unknown duration'
    : seconds(durationMs)

  return createRuleFinding({
    id: `rule:long-waits:${event.seq}`,
    signal: 'long-waits',
    category: timedOut
      ? 'environment_mismatch'
      : 'undocumented_step',
    severity: timedOut
      ? 'high'
      : 'low',
    confidence: timedOut
      ? 0.8
      : 0.5,
    title: timedOut
      ? 'Command timed out'
      : `Command waited ${wait}`,
    detail: timedOut
      ? `${commandLabel} did not finish within the command timeout. The environment or an undocumented step may be hanging.`
      : `${commandLabel} took ${wait}. Confirm that this wait is documented and expected on a clean machine.`,
    suggestion: timedOut
      ? 'Document the expected completion time and any network or service the command needs.'
      : 'Mention this wait in the setup instructions and explain how long it normally takes.',
    evidence: [
      {
        seq: event.seq,
        eventType: event.type,
        description: timedOut
          ? 'Command timeout'
          : `Command duration ${wait}`,
      },
    ],
  })
}

/**
 * Reports commands that took a long time or hit the command timeout. A long
 * documented install is normal; a long undocumented step is friction, so the
 * signal keeps its confidence deliberately moderate.
 */
export function detectLongWaits(
  events: readonly TraceEvent[],
  options: FrictionSignalOptions,
): Finding[] {
  const findings: Finding[] = []

  for (const event of events) {
    const finding = longWaitFinding(event, options)
    if (finding)
      findings.push(finding)
  }

  return findings
}

export const longWaitsSignal: FrictionSignal = {
  name: 'long-waits',
  detect: detectLongWaits,
}
