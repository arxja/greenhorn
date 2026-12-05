import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { createRuleFinding, readCommandFacts, summarize } from './types'

function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ')
}

interface CommandUse {
  event: TraceEvent
  command: string
}

/**
 * Repeated identical commands are a decent hint that the docs did not make the
 * next step clear, or that the agent was retrying after an unclear failure.
 */
export function detectRepeatedCommands(
  events: readonly TraceEvent[],
  options: FrictionSignalOptions,
): Finding[] {
  const uses = new Map<string, CommandUse[]>()

  for (const event of events) {
    const facts = readCommandFacts(event)
    if (!facts.command)
      continue

    const command = facts.command
    const key = normalizeCommand(command)
    if (!key)
      continue

    const existing = uses.get(key) ?? []
    existing.push({ event, command })
    uses.set(key, existing)
  }

  const findings: Finding[] = []

  for (const [command, entries] of uses) {
    if (entries.length < options.repeatedCommandThreshold)
      continue

    const first = entries[0]
    const severity = entries.length >= 3
      ? 'medium'
      : 'low'

    findings.push(createRuleFinding({
      id: `rule:repeated-commands:${first.event.seq}`,
      signal: 'repeated-commands',
      category: 'ambiguous_instruction',
      severity,
      confidence: 0.55,
      title: `Command repeated ${entries.length} times`,
      detail: `The agent ran \`${summarize(command, 160)}\` ${entries.length} times. Repetition often means the documentation was unclear about the command, its expected result, or the next step.`,
      suggestion: 'Document the expected output of this command and what to do when it fails.',
      evidence: entries.map(entry => ({
        seq: entry.event.seq,
        eventType: entry.event.type,
        description: `Run ${entry.event.seq > first.event.seq
          ? 'of the same command'
          : 'that started the repetition'}`,
      })),
    }))
  }

  return findings
}

export const repeatedCommandsSignal: FrictionSignal = {
  name: 'repeated-commands',
  detect: detectRepeatedCommands,
}
