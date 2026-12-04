import type { ModelPricing, TokenUsage } from '../../src/agent/cost'
import type { AssistantMessage, ToolCall } from '../../src/agent/message'
import type { ModelProvider, ModelRequest, ModelResponse } from '../../src/agent/providers/types'

export interface FakeResponseOptions {
  content?: string
  toolCalls?: ToolCall[]
  usage?: Partial<TokenUsage>
  model?: string
}

export function createToolCall(
  name: string,
  input: Record<string, unknown>,
  id = `call_${name}`,
): ToolCall {
  return { id, name, input }
}

export function assistantMessage(options: FakeResponseOptions = {}): AssistantMessage {
  return {
    role: 'assistant',
    content: options.content ?? '',
    toolCalls: options.toolCalls ?? [],
  }
}

export function modelResponse(options: FakeResponseOptions = {}): ModelResponse {
  return {
    message: assistantMessage(options),
    usage: {
      inputTokens: options.usage?.inputTokens ?? 10,
      outputTokens: options.usage?.outputTokens ?? 5,
    },
    model: options.model ?? 'fake-model',
  }
}

export type FakeModelStep
  = | ModelResponse
    | ((request: ModelRequest) => ModelResponse | Promise<ModelResponse>)

export interface FakeModelProviderOptions {
  pricing?: ModelPricing
  name?: string
  model?: string
}

export class FakeModelProvider implements ModelProvider {
  readonly name: string
  readonly model: string
  readonly pricing: ModelPricing
  readonly requests: ModelRequest[] = []
  readonly #steps: readonly FakeModelStep[]

  constructor(steps: readonly FakeModelStep[], options: FakeModelProviderOptions = {}) {
    this.#steps = steps
    this.name = options.name ?? 'fake'
    this.model = options.model ?? 'fake-model'
    this.pricing = options.pricing ?? {
      inputUsdPerMillion: 1,
      outputUsdPerMillion: 1,
    }
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push(request)

    const step = this.#steps[this.requests.length - 1]
    if (!step)
      throw new Error('FakeModelProvider ran out of scripted responses.')

    return typeof step === 'function'
      ? await step(request)
      : step
  }
}
