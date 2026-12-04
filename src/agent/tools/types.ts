import type { ZodType } from 'zod'
import type { Sandbox } from '../../sandbox/types'
import { z } from 'zod'
import { formatValidationIssues, toValidationIssues } from '../../core/errors'

export interface ToolContext {
  sandbox: Sandbox
  signal?: AbortSignal
}

export interface ToolFinish {
  outcome: 'success' | 'gave_up'
  summary: string
}

export interface ToolResult {
  content: string
  isError: boolean
  finish?: ToolFinish
}

/**
 * The provider-neutral description of a tool. `inputSchema` is plain JSON
 * Schema so every model adapter can translate it to its own format.
 */
export interface ToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface Tool {
  readonly name: string
  readonly description: string
  readonly inputSchema: ZodType
  execute: (input: unknown, context: ToolContext) => Promise<ToolResult>
}

export interface ToolOptions<Input> {
  name: string
  description: string
  inputSchema: ZodType<Input>
  execute: (input: Input, context: ToolContext) => Promise<ToolResult>
}

/**
 * Validates tool input at the boundary and erases the input type so a registry
 * can hold tools with different schemas.
 */
export function defineTool<Input>(options: ToolOptions<Input>): Tool {
  return {
    name: options.name,
    description: options.description,
    inputSchema: options.inputSchema,
    async execute(input, context) {
      const parsed = options.inputSchema.safeParse(input)
      if (!parsed.success) {
        return {
          content: `Invalid input for "${options.name}":\n${formatValidationIssues(toValidationIssues(parsed.error))}`,
          isError: true,
        }
      }

      return options.execute(parsed.data, context)
    },
  }
}

export function toToolDefinition(tool: Tool): ToolDefinition {
  const inputSchema = z.toJSONSchema(tool.inputSchema) as Record<string, unknown>
  delete inputSchema.$schema

  return {
    name: tool.name,
    description: tool.description,
    inputSchema,
  }
}
