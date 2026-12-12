import type { RunOutcome } from '../core/outcome'
import type { ThresholdOptions, ThresholdResult } from './threshold'
import { evaluateThreshold } from './threshold'

export interface CiRunItem {
  name?: string
  outcome: RunOutcome
}

export class CiError extends Error {
  constructor(message: string, public readonly result: ThresholdResult) {
    super(message)
    this.name = 'CiError'
  }
}

export function evaluateCiRuns(
  runs: CiRunItem[],
  options: ThresholdOptions = {},
): ThresholdResult {
  const result = evaluateThreshold(runs, options)
  return result
}
