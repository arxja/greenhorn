import { z } from 'zod'

/**
 * Every run ends in exactly one of these outcomes. The final outcome is decided
 * from the agent's claim and the independent verification result.
 */
export const RUN_OUTCOMES = [
  'success',
  'failed',
  'gave_up',
  'inconclusive',
] as const

export type RunOutcome = (typeof RUN_OUTCOMES)[number]

export const runOutcomeSchema = z.enum(RUN_OUTCOMES)

export function isRunOutcome(value: unknown): value is RunOutcome {
  return typeof value === 'string' && (RUN_OUTCOMES as readonly string[]).includes(value)
}
