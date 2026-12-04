import { describe, expect, it } from 'vitest'
import { addUsage, createCostTracker, estimateCostUsd, ZERO_USAGE } from '../../../src/agent/cost'

describe('estimateCostUsd', () => {
  it('prices input and output tokens per million', () => {
    const cost = estimateCostUsd(
      { inputTokens: 1_000_000, outputTokens: 500_000 },
      { inputUsdPerMillion: 2, outputUsdPerMillion: 4 },
    )

    expect(cost).toBe(4)
  })

  it('returns zero for zero usage', () => {
    expect(estimateCostUsd(ZERO_USAGE, {
      inputUsdPerMillion: 10,
      outputUsdPerMillion: 10,
    })).toBe(0)
  })
})

describe('addUsage', () => {
  it('sums both token counts without mutating its inputs', () => {
    const left = { inputTokens: 1, outputTokens: 2 }
    const right = { inputTokens: 3, outputTokens: 4 }

    expect(addUsage(left, right)).toEqual({ inputTokens: 4, outputTokens: 6 })
    expect(left).toEqual({ inputTokens: 1, outputTokens: 2 })
    expect(right).toEqual({ inputTokens: 3, outputTokens: 4 })
  })
})

describe('createCostTracker', () => {
  it('accumulates usage and cost across model calls', () => {
    const tracker = createCostTracker(10)
    const pricing = { inputUsdPerMillion: 1, outputUsdPerMillion: 2 }

    tracker.add({ inputTokens: 1_000_000, outputTokens: 0 }, pricing)
    tracker.add({ inputTokens: 0, outputTokens: 500_000 }, pricing)

    expect(tracker.usage).toEqual({ inputTokens: 1_000_000, outputTokens: 500_000 })
    expect(tracker.costUsd).toBe(2)
    expect(tracker.exceeded).toBe(false)
  })

  it('flags spending above the cap but not spending exactly at it', () => {
    const tracker = createCostTracker(1)
    const pricing = { inputUsdPerMillion: 1, outputUsdPerMillion: 1 }

    tracker.add({ inputTokens: 1_000_000, outputTokens: 0 }, pricing)
    expect(tracker.exceeded).toBe(false)

    tracker.add({ inputTokens: 1, outputTokens: 0 }, pricing)
    expect(tracker.exceeded).toBe(true)
  })
})
