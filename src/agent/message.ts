/**
 * A tool invocation requested by the model.
 */
export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

export interface UserMessage {
  role: 'user'
  content: string
}

export interface AssistantMessage {
  role: 'assistant'
  content: string
  toolCalls: readonly ToolCall[]
  /**
   * Provider-native response content. Gemini 3 requires thought signatures to
   * be sent back unchanged when a turn contains function calls.
   */
  raw?: unknown
}

export interface ToolResultMessage {
  role: 'tool'
  toolCallId: string
  name: string
  content: string
  isError: boolean
}

export type AgentMessage = UserMessage | AssistantMessage | ToolResultMessage

/**
 * Providers may not return stable call ids, so the loop assigns its own.
 */
export function createToolCallId(step: number, index: number): string {
  return `call_${step}_${index}`
}
