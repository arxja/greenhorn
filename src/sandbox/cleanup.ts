import type { Sandbox, SandboxProviderName } from './types'
import process from 'node:process'
import { SandboxOrphanDiscoveryError } from './errors'

export interface WithSandboxOptions {
  /**
   * Called when teardown fails. Without a handler, a teardown failure is
   * thrown; if the work itself also failed, both errors are combined.
   */
  onTeardownError?: (error: unknown) => void
}

/**
 * Runs `work` against a sandbox and always attempts teardown, even when the
 * work throws.
 */
export async function withSandbox<T>(
  sandbox: Sandbox,
  work: (sandbox: Sandbox) => Promise<T>,
  options: WithSandboxOptions = {},
): Promise<T> {
  let result: T | undefined
  let workError: unknown
  let workFailed = false

  try {
    result = await work(sandbox)
  }
  catch (error) {
    workFailed = true
    workError = error
  }

  let teardownError: unknown
  let teardownFailed = false

  try {
    await sandbox.stop()
  }
  catch (error) {
    teardownFailed = true
    teardownError = error
  }

  if (workFailed) {
    if (teardownFailed && !options.onTeardownError)
      throw new AggregateError([workError, teardownError], 'Sandbox work and teardown both failed')

    if (teardownFailed)
      options.onTeardownError?.(teardownError)

    throw workError
  }

  if (teardownFailed) {
    if (options.onTeardownError)
      options.onTeardownError(teardownError)
    else
      throw teardownError
  }

  return result as T
}

export const SANDBOX_SIGNALS = ['SIGINT', 'SIGTERM'] as const

export type SandboxSignal = (typeof SANDBOX_SIGNALS)[number]

const SIGNAL_EXIT_CODES: Partial<Record<NodeJS.Signals, number>> = {
  SIGINT: 130,
  SIGTERM: 143,
}

export interface SandboxSignalSource {
  on: (signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void) => unknown
  off: (signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void) => unknown
}

export interface InstallSandboxSignalHandlersOptions {
  signals?: readonly SandboxSignal[]
  source?: SandboxSignalSource
  /** Defaults to `process.exit`. Tests inject a spy instead. */
  exit?: (code: number) => void
  onError?: (error: unknown) => void
}

/**
 * Stops the sandbox when the process receives a termination signal, then
 * exits with the conventional signal exit code. Returns a dispose function.
 */
export function installSandboxSignalHandlers(
  sandbox: Pick<Sandbox, 'stop'>,
  options: InstallSandboxSignalHandlersOptions = {},
): () => void {
  const signals = options.signals ?? SANDBOX_SIGNALS
  const source = options.source ?? process
  const exit = options.exit ?? ((code: number) => process.exit(code))

  let handling = false

  const handler = (signal: NodeJS.Signals): void => {
    if (handling)
      return
    handling = true

    sandbox.stop()
      .catch((error) => {
        options.onError?.(error)
      })
      .finally(() => {
        exit(SIGNAL_EXIT_CODES[signal] ?? 1)
      })
  }

  for (const signal of signals)
    source.on(signal, handler)

  return () => {
    for (const signal of signals)
      source.off(signal, handler)
  }
}

export const SANDBOX_LABEL_KEYS = {
  managed: 'greenhorn.managed',
  provider: 'greenhorn.provider',
  sandbox: 'greenhorn.sandbox',
  run: 'greenhorn.run',
} as const

export interface SandboxLabelInput {
  sandboxId: string
  provider: SandboxProviderName
  runId?: string
}

/**
 * Labels/tags that let a later process find sandboxes Greenhorn created but
 * did not manage to remove.
 */
export function createSandboxLabels(input: SandboxLabelInput): Record<string, string> {
  const labels: Record<string, string> = {
    [SANDBOX_LABEL_KEYS.managed]: 'true',
    [SANDBOX_LABEL_KEYS.provider]: input.provider,
    [SANDBOX_LABEL_KEYS.sandbox]: input.sandboxId,
  }

  if (input.runId)
    labels[SANDBOX_LABEL_KEYS.run] = input.runId

  return labels
}

export function isManagedSandbox(labels: Readonly<Record<string, string | undefined>>): boolean {
  return labels[SANDBOX_LABEL_KEYS.managed] === 'true'
}

export interface SandboxOrphan {
  id: string
  provider: SandboxProviderName
  createdAt?: string
  labels?: Readonly<Record<string, string>>
}

/**
 * Provider-specific orphan listing. Providers query their own runtime (for
 * example, Docker labels or Vercel tags).
 */
export interface SandboxOrphanSource {
  readonly provider: SandboxProviderName
  listOrphans: () => Promise<readonly SandboxOrphan[]>
}

/**
 * Combines provider listings into one de-duplicated, deterministic list.
 */
export async function discoverOrphans(
  sources: readonly SandboxOrphanSource[],
): Promise<SandboxOrphan[]> {
  const groups = await Promise.all(sources.map(async (source) => {
    try {
      return await source.listOrphans()
    }
    catch (error) {
      throw new SandboxOrphanDiscoveryError(source.provider, { cause: error })
    }
  }))

  const seen = new Set<string>()
  const orphans: SandboxOrphan[] = []

  for (const orphan of groups.flat()) {
    const key = `${orphan.provider}:${orphan.id}`
    if (seen.has(key))
      continue
    seen.add(key)
    orphans.push(orphan)
  }

  return orphans.toSorted((a, b) => {
    if (a.provider !== b.provider) {
      return a.provider < b.provider
        ? -1
        : 1
    }
    if (a.id === b.id)
      return 0
    return a.id < b.id
      ? -1
      : 1
  })
}
