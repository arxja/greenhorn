import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { createRuleFinding, readCommandFacts, summarize } from './types'

function isCommandResult(event: TraceEvent): boolean {
  return event.type === 'tool.result'
    || event.type === 'command.finished'
    || event.type === 'verification.finished'
}

function nonZeroExitFinding(event: TraceEvent): Finding | undefined {
  if (!isCommandResult(event))
    return undefined

  const facts = readCommandFacts(event)
  const { exitCode } = facts

  if (facts.timedOut || exitCode === undefined || exitCode === null || exitCode === 0)
    return undefined

  const isVerification = event.type === 'verification.finished'
  const command = facts.command
  const commandLabel = command
    ? `\`${summarize(command, 80)}\``
    : 'A command'

  return createRuleFinding({
    id: `rule:non-zero-exit:${event.seq}`,
    signal: 'non-zero-exit',
    category: 'incorrect_command',
    severity: exitCode === 127
      ? 'high'
      : 'medium',
    confidence: isVerification
      ? 0.9
      : 0.7,
    title: isVerification
      ? `Verification command failed with exit code ${exitCode}`
      : `Command exited with code ${exitCode}`,
    detail: isVerification
      ? `${commandLabel} ran as the independent verification and exited with code ${exitCode}.`
      : `${commandLabel} ran in the sandbox and exited with code ${exitCode}, which the agent then had to diagnose.`,
    suggestion: isVerification
      ? 'Check that the verification command matches the documented setup and runs on a clean checkout.'
      : 'Check whether the documented command, its flags, or its prerequisites are current.',
    evidence: [
      {
        seq: event.seq,
        eventType: event.type,
        description: command
          ? `Exit code ${exitCode} from ${summarize(command, 100)}`
          : `Exit code ${exitCode}`,
      },
    ],
  })
}

/**
 * Reports commands that finished with a non-zero exit code. Timeouts are left
 * to the long-wait signal so one event is not counted twice.
 */
export function detectNonZeroExits(
  events: readonly TraceEvent[],
  _options: FrictionSignalOptions,
): Finding[] {
  const findings: Finding[] = []

  for (const event of events) {
    const finding = nonZeroExitFinding(event)
    if (finding)
      findings.push(finding)
  }

  return findings
}

export const nonZeroExitSignal: FrictionSignal = {
  name: 'non-zero-exit',
  detect: detectNonZeroExits,
}
