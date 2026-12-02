/**
 * Providers are chosen explicitly by the caller. Nothing above the sandbox
 * layer should need to know which implementation is running.
 */
export const SANDBOX_PROVIDERS = ['docker', 'vercel'] as const

export type SandboxProviderName = (typeof SANDBOX_PROVIDERS)[number]

export function isSandboxProviderName(value: unknown): value is SandboxProviderName {
  return typeof value === 'string' && (SANDBOX_PROVIDERS as readonly string[]).includes(value)
}

/**
 * Network policy requested for a sandbox. `allowlist` is only enforceable by
 * providers that can intercept egress; providers report the mismatch instead
 * of silently weakening the policy.
 */
export type NetworkPolicy
  = | { mode: 'none' }
    | { mode: 'all' }
    | { mode: 'allowlist', domains: readonly string[] }

export type NetworkPolicyMode = NetworkPolicy['mode']

export const DEFAULT_NETWORK_POLICY: NetworkPolicy = { mode: 'none' }

export interface ExecOptions {
  /** Directory inside the sandbox to run the command from. */
  cwd?: string
  env?: Readonly<Record<string, string>>
  /** Per-command timeout. Providers apply their own default when omitted. */
  timeoutMs?: number
  /** Maximum bytes retained per output stream before truncation. */
  maxOutputBytes?: number
  signal?: AbortSignal
}

/**
 * The result of running one command. A non-zero exit is a normal result, not
 * a sandbox error. A command that exceeded its timeout sets `timedOut` and
 * reports `exitCode: null`.
 */
export interface CommandResult {
  command: string
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  stdoutTruncated: boolean
  stderrTruncated: boolean
}

export function isCommandSuccess(result: CommandResult): boolean {
  return !result.timedOut && result.exitCode === 0
}

export type SkipReason = 'excluded' | 'symlink' | 'unsupported'

/**
 * A local entry that was deliberately not copied. Paths are relative to the
 * copy source and always use POSIX separators.
 */
export interface SkippedPath {
  path: string
  reason: SkipReason
}

/**
 * Describes what a `copyIn` call transferred and what it left behind on the
 * host.
 */
export interface CopyReport {
  source: string
  destination: string
  copied: readonly string[]
  skipped: readonly SkippedPath[]
  bytesCopied: number
}

/**
 * Copies a local file or directory into the sandbox.
 *
 * A file keeps its basename; a directory's contents are copied into
 * `destination`, preserving relative paths. Implementations must apply the
 * shared project filter before transferring anything.
 */
export interface Sandbox {
  readonly id: string
  readonly provider: SandboxProviderName
  exec: (command: string, options?: ExecOptions) => Promise<CommandResult>
  copyIn: (source: string, destination: string) => Promise<CopyReport>
  readFile: (path: string) => Promise<string>
  stop: () => Promise<void>
}

export interface SandboxCreateOptions {
  /** Defaults to `docker`. */
  provider?: SandboxProviderName
  /** Local file or directory copied into the workspace after creation. */
  sourcePath?: string
  /** Provider-specific image override; each provider has a default image. */
  image?: string
  /** Directory inside the sandbox used as the workspace. */
  workspaceDir?: string
  /** Default timeout for commands that do not set their own. */
  commandTimeoutMs?: number
  /** Defaults to denying all network access. */
  network?: NetworkPolicy
  /** Environment variables exposed to commands inside the sandbox. */
  env?: Readonly<Record<string, string>>
  /** Correlates the sandbox with a run for orphan discovery. */
  runId?: string
}
