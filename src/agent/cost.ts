export interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

/**
 * Prices are expressed in US dollars per million tokens, which is how model
 * vendors publish them.
 */
export interface ModelPricing {
  inputUsdPerMillion: number
  outputUsdPerMillion: number
}

export const ZERO_USAGE: TokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
}

export function addUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
  }
}

export function estimateCostUsd(usage: TokenUsage, pricing: ModelPricing): number {
  return (usage.inputTokens / 1_000_000) * pricing.inputUsdPerMillion
    + (usage.outputTokens / 1_000_000) * pricing.outputUsdPerMillion
}

export interface CostTracker {
  readonly maxCostUsd: number
  readonly costUsd: number
  readonly usage: TokenUsage
  readonly exceeded: boolean
  add: (usage: TokenUsage, pricing: ModelPricing) => number
}

/**
 * Accumulates token usage and answers whether the run has spent its budget.
 */
export function createCostTracker(maxCostUsd: number): CostTracker {
  let usage: TokenUsage = { ...ZERO_USAGE }
  let costUsd = 0

  return {
    maxCostUsd,
    get costUsd() {
      return costUsd
    },
    get usage() {
      return { ...usage }
    },
    get exceeded() {
      return costUsd > maxCostUsd
    },
    add(next, pricing) {
      const delta = estimateCostUsd(next, pricing)   // price ONLY the new tokens
      usage = addUsage(usage, next)
      costUsd += delta
      return costUsd
    },
  }
}
