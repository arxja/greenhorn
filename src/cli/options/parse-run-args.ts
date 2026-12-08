import type { ArgsDef } from 'citty'
import type { RunSpec } from '../../core/run-spec'
import { parseArgs } from 'citty'
import { loadConfig } from '../../core/config'
import { RunSpecError } from '../../core/errors'
import { parseRunSpec } from '../../core/run-spec'
import { resolveProfileSelection } from '../../profiles/builtin'

/**
 * `greenhorn run` options. Numeric limits are parsed as strings here so they
 * can be validated together with configuration values in one place.
 */
export const runArgsDef = {
  goal: {
    type: 'string',
    alias: 'g',
    description: 'What the agent should accomplish',
    valueHint: 'text',
  },
  docs: {
    type: 'string',
    alias: 'd',
    description: 'Documentation file or directory handed to the agent',
    valueHint: 'path',
  },
  verify: {
    type: 'string',
    description: 'Command that independently proves the goal was reached',
    valueHint: 'command',
  },
  maxSteps: {
    type: 'string',
    description: 'Maximum number of agent steps',
    valueHint: 'n',
  },
  timeoutMs: {
    type: 'string',
    description: 'Wall-clock timeout in milliseconds',
    valueHint: 'ms',
  },
  maxCostUsd: {
    type: 'string',
    description: 'Maximum model spend in US dollars',
    valueHint: 'usd',
  },
  profile: {
    type: 'string',
    description: 'Built-in environment profile id',
    valueHint: 'id',
  },
  persona: {
    type: 'string',
    description: 'Built-in persona id (selects a default profile)',
    valueHint: 'id',
  },
} satisfies ArgsDef

export interface ParseRunArgsOptions {
  cwd?: string
}

/**
 * Turns CLI argv plus configuration defaults into a validated `RunSpec`.
 * CLI options always win over configuration, which wins over built-in
 * defaults.
 */
export async function parseRunArgs(rawArgs: string[], options: ParseRunArgsOptions = {}): Promise<RunSpec> {
  const args = parseArgs(rawArgs, runArgsDef)
  const config = await loadConfig(options.cwd)
  const profileId = args.profile ?? config.profile
  const personaId = args.persona ?? config.persona
  const selection = resolveProfileSelection(profileId, personaId)

  if (profileId && !selection.profile) {
    throw new RunSpecError([
      {
        path: 'profile',
        message: `unknown environment profile "${profileId}"`,
      },
    ])
  }

  if (personaId && !selection.persona) {
    throw new RunSpecError([
      {
        path: 'persona',
        message: `unknown persona "${personaId}"`,
      },
    ])
  }

  return parseRunSpec({
    goal: args.goal,
    docsPath: args.docs ?? config.docsPath,
    verifyCommand: args.verify ?? config.verifyCommand,
    maxSteps: parseNumber(args.maxSteps, config.maxSteps),
    timeoutMs: parseNumber(args.timeoutMs, config.timeoutMs),
    maxCostUsd: parseNumber(args.maxCostUsd, config.maxCostUsd),
    profile: profileId,
    persona: personaId,
  })
}

function parseNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined)
    return fallback
  const trimmed = raw.trim()
  // Let validation reject empty or non-numeric input.
  return trimmed === ''
    ? Number.NaN
    : Number(trimmed)
}
