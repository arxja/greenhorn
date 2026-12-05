import type { ModelPricing, TokenUsage } from '../cost'
import type { AgentMessage, AssistantMessage } from '../message'
import type { ToolDefinition } from '../tools/types'

export interface ModelRequest {
  system: string
  messages: readonly AgentMessage[]
  tools: readonly ToolDefinition[]
  signal?: AbortSignal
}

export interface ModelResponse {
  message: AssistantMessage
  usage: TokenUsage
  model: string
  /** Concrete model version reported by the vendor, when available. */
  modelVersion?: string
  finishReason?: string
}

/**
 * The narrow surface the agent loop needs from a model vendor. Adapters own
 * request translation, tool-call parsing, and token accounting.
 */
export interface ModelProvider {
  readonly name: string
  readonly model: string
  /** Static model version, when the provider knows it before a request. */
  readonly version?: string
  readonly pricing: ModelPricing
  complete: (request: ModelRequest) => Promise<ModelResponse>
}
