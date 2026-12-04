import type { Tool } from './types'
import { z } from 'zod'
import { defineTool } from './types'

export const FINISH_OUTCOMES = ['success', 'gave_up'] as const

export type FinishOutcome = (typeof FINISH_OUTCOMES)[number]

export const finishInputSchema = z.object({
  outcome: z.enum(FINISH_OUTCOMES).describe('Use "success" when the goal is complete, or "gave_up" when you cannot continue.'),
  summary: z.string().min(1).max(2000).describe('Short explanation of what was done or why you gave up.'),
})

export type FinishInput = z.infer<typeof finishInputSchema>

/**
 * Ends the loop with the agent's claim. Independent verification decides the
 * final run outcome later, so this only records what the agent believes.
 */
export function createFinishTool(): Tool {
  return defineTool({
    name: 'finish',
    description: 'Stop the run and report whether the goal was reached or the agent gave up.',
    inputSchema: finishInputSchema,
    async execute(input) {
      return {
        content: `Finished with outcome "${input.outcome}": ${input.summary}`,
        isError: false,
        finish: {
          outcome: input.outcome,
          summary: input.summary,
        },
      }
    },
  })
}
