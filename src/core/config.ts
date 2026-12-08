import { resolve } from 'node:path'
import process from 'node:process'
import { z } from 'zod'
import { readTextFileIfExists } from '../utils/fs'
import { ConfigError, toValidationIssues } from './errors'

export const CONFIG_FILE_NAME = 'greenhorn.config.json'

export interface GreenhornConfig {
  docsPath: string
  verifyCommand?: string
  maxSteps: number
  timeoutMs: number
  maxCostUsd: number
  profile?: string
  persona?: string
}

/**
 * Used when no configuration file is present and the matching CLI option is
 * omitted.
 */
export const DEFAULT_CONFIG = {
  docsPath: './README.md',
  maxSteps: 30,
  timeoutMs: 10 * 60 * 1000,
  maxCostUsd: 2,
} as const satisfies GreenhornConfig

/**
 * Configuration files are partial: any key that is omitted falls back to
 * `DEFAULT_CONFIG`.
 */
export const configFileSchema = z.object({
  docsPath: z.string().trim().min(1, 'docsPath must not be empty').optional(),
  verifyCommand: z.string().trim().min(1, 'verifyCommand must not be empty').optional(),
  maxSteps: z.number().int('maxSteps must be an integer').min(1, 'maxSteps must be at least 1').optional(),
  timeoutMs: z.number().int('timeoutMs must be an integer').min(1, 'timeoutMs must be at least 1').optional(),
  maxCostUsd: z.number().finite('maxCostUsd must be a finite number').min(0, 'maxCostUsd must not be negative').optional(),
  profile: z.string().trim().min(1, 'profile must not be empty').optional(),
  persona: z.string().trim().min(1, 'persona must not be empty').optional(),
})

export type ConfigFile = z.infer<typeof configFileSchema>

/**
 * Loads `greenhorn.config.json` from `cwd`, merged over the defaults. A
 * missing file is not an error; a malformed one is.
 */
export async function loadConfig(cwd = process.cwd()): Promise<GreenhornConfig> {
  const filePath = resolve(cwd, CONFIG_FILE_NAME)
  const contents = await readTextFileIfExists(filePath)

  if (contents === undefined)
    return { ...DEFAULT_CONFIG }

  return {
    ...DEFAULT_CONFIG,
    ...parseConfigFile(contents, filePath),
  }
}

function parseConfigFile(contents: string, filePath: string): ConfigFile {
  let raw: unknown
  try {
    raw = JSON.parse(contents)
  }
  catch (error) {
    throw new ConfigError(filePath, [
      { path: '(file)', message: 'must contain valid JSON' },
    ], { cause: error })
  }

  const result = configFileSchema.safeParse(raw)
  if (!result.success)
    throw new ConfigError(filePath, toValidationIssues(result.error))
  return result.data
}
