export interface ThresholdOptions {
  minSuccessRate?: number // e.g. 1.0 for 100%, or 0.8 for 80%
  minSuccesses?: number
}

export interface ThresholdResult {
  total: number
  successes: number
  successRate: number
  passed: boolean
  reason: string
}

export function evaluateThreshold(
  outcomes: Array<{ outcome: string } | string>,
  options: ThresholdOptions = {},
): ThresholdResult {
  const total = outcomes.length
  if (total === 0) {
    return {
      total: 0,
      successes: 0,
      successRate: 1.0,
      passed: true,
      reason: 'No runs evaluated',
    }
  }

  const successes = outcomes.filter((o) => {
    const outcome = typeof o === 'string'
      ? o
      : o.outcome
    return outcome === 'success'
  }).length

  const successRate = successes / total
  const minSuccessRate = options.minSuccessRate ?? 1.0
  const minSuccesses = options.minSuccesses ?? 0

  const passed = successRate >= minSuccessRate && successes >= minSuccesses
  const reason = passed
    ? `Success rate ${Math.round(successRate * 100)}% meets threshold (required >= ${Math.round(minSuccessRate * 100)}%)`
    : `Success rate ${Math.round(successRate * 100)}% (successes ${successes}/${total}) failed threshold (required rate >= ${Math.round(minSuccessRate * 100)}%)`

  return {
    total,
    successes,
    successRate,
    passed,
    reason,
  }
}
