import type { TraceEvent } from '../../events/schema'
import type { Finding } from '../schema'
import type { FrictionSignal, FrictionSignalOptions } from './types'
import { infrastructureSignal } from './infrastructure'
import { longWaitsSignal } from './long-waits'
import { nonZeroExitSignal } from './non-zero-exit'
import { repeatedCommandsSignal } from './repeated-commands'
import { repeatedErrorsSignal } from './repeated-errors'
import { DEFAULT_SIGNAL_OPTIONS } from './types'

export * from './infrastructure'
export * from './long-waits'
export * from './non-zero-exit'
export * from './repeated-commands'
export * from './repeated-errors'
export * from './types'

/**
 * The rule-based first pass. Order is stable so traces with the same events
 * produce the same findings.
 */
export const FRICTION_SIGNALS: readonly FrictionSignal[] = [
  nonZeroExitSignal,
  longWaitsSignal,
  repeatedCommandsSignal,
  repeatedErrorsSignal,
  infrastructureSignal,
]

export function runFrictionSignals(
  events: readonly TraceEvent[],
  options: Partial<FrictionSignalOptions> = {},
): Finding[] {
  const resolved: FrictionSignalOptions = {
    ...DEFAULT_SIGNAL_OPTIONS,
    ...options,
  }

  return FRICTION_SIGNALS.flatMap(signal => signal.detect(events, resolved))
}
