import { describe, expect, it } from 'vitest'
import { isRunOutcome, RUN_OUTCOMES, runOutcomeSchema } from '../../../src/core/outcome'

describe('run outcomes', () => {
  it('accepts every declared outcome', () => {
    for (const outcome of RUN_OUTCOMES)
      expect(runOutcomeSchema.parse(outcome)).toBe(outcome)
  })

  it('rejects outcomes outside the enum', () => {
    expect(runOutcomeSchema.safeParse('passed').success).toBe(false)
    expect(runOutcomeSchema.safeParse(undefined).success).toBe(false)
  })

  it('guards unknown runtime values', () => {
    expect(isRunOutcome('gave_up')).toBe(true)
    expect(isRunOutcome('success')).toBe(true)
    expect(isRunOutcome('passed')).toBe(false)
    expect(isRunOutcome(1)).toBe(false)
  })
})
