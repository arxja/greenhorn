import type { CommandResult } from '../../sandbox/types'
import type { Tool } from './types'
import { z } from 'zod'
import { isCommandSuccess } from '../../sandbox/types'
import { defineTool } from './types'

/** ! cwd without sanitization at tool level creates a traversal bug in sandbox */
export const bashInputSchema = z.object({
  command: z.string().min(1).describe('Bash command to run inside the project sandbox.'),
  cwd: z.string().min(1).optional().describe('Working directory relative to the project root.'),
  timeoutMs: z.number().int().positive().optional().describe('Per-command timeout in milliseconds.'),
})

export type BashInput = z.infer<typeof bashInputSchema>

export function formatCommandResult(result: CommandResult): string {
  const lines = [
    `exitCode: ${result.exitCode === null
      ? 'null'
      : result.exitCode}`,
    `timedOut: ${result.timedOut}`,
    `durationMs: ${result.durationMs}`,
  ]

  if (result.stdoutTruncated)
    lines.push('stdoutTruncated: true')
  if (result.stderrTruncated)
    lines.push('stderrTruncated: true')

  lines.push('stdout:', result.stdout.trimEnd() || '(empty)')
  lines.push('stderr:', result.stderr.trimEnd() || '(empty)')

  return lines.join('\n')
}

/**
 * The only shell interface the agent gets. Non-zero exits and timeouts are
 * normal results so the model can read them and try a different command.
 */
export function createBashTool(): Tool {
  return defineTool({
    name: 'bash',
    description: 'Run a bash command in the project sandbox and return its stdout, stderr, exit code, and duration.',
    inputSchema: bashInputSchema,
    async execute(input, context) {
      const result = await context.sandbox.exec(input.command, {
        cwd: input.cwd,
        timeoutMs: input.timeoutMs,
        signal: context.signal,
      })

      return {
        content: formatCommandResult(result),
        isError: !isCommandSuccess(result),
      }
    },
  })
}
