import type { ToolCall } from '../message'
import type { Tool, ToolContext, ToolDefinition, ToolResult } from './types'
import { toToolDefinition } from './types'

export class ToolRegistry {
  readonly #tools = new Map<string, Tool>()

  constructor(tools: readonly Tool[] = []) {
    for (const tool of tools)
      this.register(tool)
  }

  register(tool: Tool): this {
    if (this.#tools.has(tool.name))
      throw new Error(`Tool "${tool.name}" is already registered.`)
    this.#tools.set(tool.name, tool)
    return this
  }

  definitions(): ToolDefinition[] {
    return [
      ...this.#tools.values(),
    ].map(toToolDefinition)
  }

  get(name: string): Tool | undefined {
    return this.#tools.get(name)
  }

  /**
   * Dispatches one model tool call. Unknown tools and unexpected failures
   * become error results so the agent can see them and recover.
   */
  async execute(call: ToolCall, context: ToolContext): Promise<ToolResult> {
    const tool = this.#tools.get(call.name)
    if (!tool) {
      return {
        content: `Unknown tool "${call.name}". Available tools: ${[
          ...this.#tools.keys(),
        ].join(', ')}.`,
        isError: true,
      }
    }

    try {
      return await tool.execute(call.input, context)
    }
    catch (error) {
      return {
        content: error instanceof Error
          ? error.message
          : String(error),
        isError: true,
      }
    }
  }
}
