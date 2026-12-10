import type { ArgsDef, ParsedArgs } from 'citty'
import type { RunSpec } from '../../core/run-spec'
import type { NetworkPolicy, SandboxProviderName } from '../../sandbox/types'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'citty'
import { loadConfig } from '../../core/config'
import { RunSpecError } from '../../core/errors'
import { parseRunSpec } from '../../core/run-spec'
import { resolveProfileSelection } from '../../profiles/builtin'
import { DEFAULT_SANDBOX_PROVIDER } from '../../sandbox/factory'
import { isSandboxProviderName } from '../../sandbox/types'
import { createRunId } from '../../utils/id'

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
  sandbox: {
    type: 'string',
    description: 'Sandbox provider to use',
    valueHint: 'docker|vercel',
  },
  network: {
    type: 'string',
    description: 'Network policy: none, all, or comma-separated allowlist domains',
    valueHint: 'policy',
  },
  source: {
    type: 'string',
    description: 'Local project directory copied into the sandbox',
    valueHint: 'path',
  },
  trace: {
    type: 'string',
    description: 'JSONL trace output path',
    valueHint: 'path',
  },
  out: {
    type: 'string',
    description: 'Directory for the trace, findings, and reports',
    valueHint: 'dir',
  },
  model: {
    type: 'string',
    description: 'Gemini model id',
    valueHint: 'model',
  },
  skipAnalysis: {
    type: 'boolean',
    description: 'Skip the LLM friction pass and use rule signals only',
    default: false,
  },
  dryRun: {
    type: 'boolean',
    description: 'Print the resolved configuration without running',
    default: false,
  },
} satisfies ArgsDef

export interface ParseRunArgsOptions {
  cwd?: string
}

export interface RunnerOptions {
  runId: string
  sandbox: SandboxProviderName
  network: NetworkPolicy
  sourcePath: string
  tracePath: string
  outDir: string
  model?: string
  analyze: boolean
  dryRun: boolean
}

export interface RunCommandOptions {
  spec: RunSpec
  runner: RunnerOptions
}

/**
 * Turns CLI argv plus configuration defaults into a validated `RunSpec` and
 * the runner settings that are not part of the spec. CLI options always win
 * over configuration, which wins over built-in defaults.
 */
export async function parseRunCommandOptions(
  rawArgs: string[],
  options: ParseRunArgsOptions = {},
): Promise<RunCommandOptions> {
  const cwd = options.cwd ?? process.cwd()
  const args: ParsedArgs<typeof runArgsDef> = parseArgs(rawArgs, runArgsDef)
  const config = await loadConfig(cwd)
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

  const spec = parseRunSpec({
    goal: args.goal,
    docsPath: args.docs ?? config.docsPath,
    verifyCommand: args.verify ?? config.verifyCommand,
    maxSteps: parseNumber(args.maxSteps, config.maxSteps),
    timeoutMs: parseNumber(args.timeoutMs, config.timeoutMs),
    maxCostUsd: parseNumber(args.maxCostUsd, config.maxCostUsd),
    profile: profileId,
    persona: personaId,
  })

  const sandboxName = args.sandbox ?? DEFAULT_SANDBOX_PROVIDER
  if (!isSandboxProviderName(sandboxName)) {
    throw new RunSpecError([
      {
        path: 'sandbox',
        message: `unknown sandbox provider "${sandboxName}"`,
      },
    ])
  }

  const runId = createRunId()
  const outDir = resolve(cwd, args.out ?? join('greenhorn-runs', runId))
  const tracePath = args.trace
    ? resolve(cwd, args.trace)
    : join(outDir, 'trace.jsonl')
  const model = args.model?.trim()

  return {
    spec,
    runner: {
      runId,
      sandbox: sandboxName,
      network: parseNetwork(args.network),
      sourcePath: resolve(cwd, args.source ?? '.'),
      tracePath,
      outDir,
      ...(model
        ? { model }
        : {}),
      analyze: args.skipAnalysis !== true,
      dryRun: args.dryRun === true,
    },
  }
}

/**
 * Kept for callers that only need the spec. The command itself uses
 * `parseRunCommandOptions` so it also receives the runner settings.
 */
export async function parseRunArgs(rawArgs: string[], options: ParseRunArgsOptions = {}): Promise<RunSpec> {
  return (await parseRunCommandOptions(rawArgs, options)).spec
}

function parseNetwork(raw: string | undefined): NetworkPolicy {
  const value = raw?.trim()

  if (!value || value === 'none')
    return { mode: 'none' }
  if (value === 'all')
    return { mode: 'all' }

  const domains = value.split(',').map(domain => domain.trim()).filter(Boolean)
  if (domains.length === 0) {
    throw new RunSpecError([
      {
        path: 'network',
        message: 'must be "none", "all", or a comma-separated list of domains',
      },
    ])
  }

  return { mode: 'allowlist', domains }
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
