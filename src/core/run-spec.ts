import { z } from 'zod'
import { RunSpecError, toValidationIssues } from './errors'

/**
 * Everything one Greenhorn run needs. Keep this deliberately small; later
 * phases add their own state around it instead of growing this type.
 */
export interface RunSpec {
  goal: string
  docsPath: string
  verifyCommand: string
  maxSteps: number
  timeoutMs: number
  maxCostUsd: number
}

export const runSpecSchema = z.object({
  goal: z.string().trim().min(1, 'goal must not be empty'),
  docsPath: z.string().trim().min(1, 'docsPath must not be empty'),
  verifyCommand: z.string().trim().min(1, 'verifyCommand must not be empty'),
  maxSteps: z.number().int('maxSteps must be an integer').min(1, 'maxSteps must be at least 1'),
  timeoutMs: z.number().int('timeoutMs must be an integer').min(1, 'timeoutMs must be at least 1'),
  maxCostUsd: z.number().finite('maxCostUsd must be a finite number').min(0, 'maxCostUsd must not be negative'),
})

/**
 * Validates an unknown value as a `RunSpec` and throws a `RunSpecError`
 * containing every problem found.
 */
export function parseRunSpec(input: unknown): RunSpec {
  const result = runSpecSchema.safeParse(input)
  if (!result.success)
    throw new RunSpecError(toValidationIssues(result.error))
  return result.data
}
