import { describe, expect, it } from 'vitest'
import { evaluateCiRuns } from '../../../src/ci/mode'
import { evaluateThreshold } from '../../../src/ci/threshold'
import { parseThresholdOption } from '../../../src/cli/commands/ci'

describe('cI threshold and mode', () => {
  it('parses threshold option correctly', () => {
    expect(parseThresholdOption('1.0')).toBe(1.0)
    expect(parseThresholdOption('80')).toBe(0.8)
    expect(parseThresholdOption('0.5')).toBe(0.5)
    expect(parseThresholdOption('invalid')).toBe(1.0)
  })

  it('evaluates threshold successfully when outcomes pass', () => {
    const result = evaluateThreshold([
      { outcome: 'success' },
      { outcome: 'success' },
    ], { minSuccessRate: 1.0 })

    expect(result.passed).toBe(true)
    expect(result.successRate).toBe(1.0)
    expect(result.successes).toBe(2)
  })

  it('fails threshold when success rate is below minimum', () => {
    const result = evaluateCiRuns([
      { outcome: 'success' },
      { outcome: 'failed' },
    ], { minSuccessRate: 1.0 })

    expect(result.passed).toBe(false)
    expect(result.successRate).toBe(0.5)
    expect(result.successes).toBe(1)
  })

  it('handles empty outcomes gracefully', () => {
    const result = evaluateThreshold([], { minSuccessRate: 1.0 })
    expect(result.passed).toBe(true)
    expect(result.total).toBe(0)
  })
})
