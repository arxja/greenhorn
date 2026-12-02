import type { SandboxProvider } from '../factory'
import type {
  CommandResult,
  CopyReport,
  ExecOptions,
  Sandbox,
  SandboxCreateOptions,
} from '../types'
import type { VercelCredentials } from './auth'
import type { VercelClient, VercelCommandHandle, VercelSandboxHandle } from './client'
import { posix } from 'node:path'
import { createSandboxId } from '../../utils/id'
import { createSandboxLabels } from '../cleanup'
import {
  SandboxCreateError,
  SandboxExecError,
  SandboxReadError,
  SandboxStopError,
} from '../errors'
import {
  capOutput,
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_BYTES,
} from '../limits'
import { DEFAULT_NETWORK_POLICY } from '../types'
import { resolveVercelCredentials } from './auth'
import { createVercelClient } from './client'
import { copyIntoVercelSandbox } from './copy'
import { resolveVercelImage } from './image'
import { toVercelNetworkPolicy, VERCEL_NETWORK_MODES } from './network'

/**
 * Vercel's default working directory. `writeFiles` relative paths and relative
 * command working directories both resolve here.
 */
export const VERCEL_WORKSPACE_DIR = '/vercel/sandbox'

/**
 * A command timeout is only useful if the VM outlives it, and upload/setup
 * time counts against the VM lifetime too.
 */
export const VERCEL_SANDBOX_TIMEOUT_MARGIN_MS = 5 * 60 * 1000

/**
 * The hosted runtime kills the process a little after the deadline so our own
 * timer always classifies the result first. Otherwise a command killed exactly
 * at the deadline could look like an ordinary SIGKILL exit.
 */
export const VERCEL_TIMEOUT_GRACE_MS = 1000

export interface VercelSandboxDependencies {
  client?: VercelClient
  credentials?: VercelCredentials
}

export interface VercelProviderOptions extends VercelSandboxDependencies {}

function resolveRemotePath(workspaceDir: string, path: string): string {
  return posix.isAbsolute(path)
    ? posix.normalize(path)
    : posix.join(workspaceDir, path)
}

function createTimeoutResult(
  command: string,
  startedAt: number,
  stderr: string,
  maxOutputBytes: number,
): CommandResult {
  const capped = capOutput(stderr, maxOutputBytes)
  return {
    command,
    exitCode: null,
    stdout: '',
    stderr: capped.text,
    durationMs: Math.round(performance.now() - startedAt),
    timedOut: true,
    stdoutTruncated: false,
    stderrTruncated: capped.truncated,
  }
}

async function execInVercelSandbox(
  handle: VercelSandboxHandle,
  command: string,
  options: ExecOptions,
  defaults: { workspaceDir: string, commandTimeoutMs: number },
): Promise<CommandResult> {
  const timeoutMs = options.timeoutMs ?? defaults.commandTimeoutMs
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  const startedAt = performance.now()

  let timeout: NodeJS.Timeout | undefined
  const timeoutReached = new Promise<'timeout'>((resolve) => {
    timeout = setTimeout(resolve, timeoutMs, 'timeout')
  })

  const execution = Promise.resolve().then(() => handle.runCommand({
    cmd: 'bash',
    args: ['-lc', command],
    cwd: resolveRemotePath(defaults.workspaceDir, options.cwd ?? '.'),
    env: options.env
      ? { ...options.env }
      : undefined,
    signal: options.signal,
    // Our timer classifies at the requested deadline; the hosted runtime gets
    // a short grace window and then kills the process with SIGKILL.
    timeoutMs: timeoutMs + VERCEL_TIMEOUT_GRACE_MS,
  }))

  const settled = execution.then(
    commandHandle => ({ kind: 'done' as const, commandHandle }),
    error => ({ kind: 'error' as const, error }),
  )

  let outcome: { kind: 'done', commandHandle: VercelCommandHandle } | { kind: 'error', error: unknown } | { kind: 'timeout' }
  try {
    outcome = await Promise.race([
      settled,
      timeoutReached.then(() => ({ kind: 'timeout' as const })),
    ])
  }
  finally {
    clearTimeout(timeout)
  }

  if (outcome.kind === 'error')
    throw new SandboxExecError(command, { cause: outcome.error, sandboxId: handle.name })

  let commandHandle: VercelCommandHandle
  let timedOut = false

  if (outcome.kind === 'done') {
    commandHandle = outcome.commandHandle
  }
  else {
    timedOut = true
    const afterTimeout = await settled
    if (afterTimeout.kind === 'error') {
      const reason = afterTimeout.error instanceof Error
        ? afterTimeout.error.message
        : String(afterTimeout.error)
      return createTimeoutResult(command, startedAt, reason, maxOutputBytes)
    }
    commandHandle = afterTimeout.commandHandle
  }

  let stdout = ''
  let stderr = ''

  try {
    [stdout, stderr] = await Promise.all([
      commandHandle.stdout(),
      commandHandle.stderr(),
    ])
  }
  catch (error) {
    if (!timedOut)
      throw new SandboxExecError(command, { cause: error, sandboxId: handle.name })

    const reason = error instanceof Error
      ? error.message
      : String(error)
    return createTimeoutResult(command, startedAt, reason, maxOutputBytes)
  }

  const cappedStdout = capOutput(stdout, maxOutputBytes)
  const cappedStderr = capOutput(stderr, maxOutputBytes)

  return {
    command,
    exitCode: timedOut ? null : commandHandle.exitCode,
    stdout: cappedStdout.text,
    stderr: cappedStderr.text,
    durationMs: commandHandle.durationMs ?? Math.round(performance.now() - startedAt),
    timedOut,
    stdoutTruncated: cappedStdout.truncated,
    stderrTruncated: cappedStderr.truncated,
  }
}

function createSandboxFromHandle(
  handle: VercelSandboxHandle,
  workspaceDir: string,
  commandTimeoutMs: number,
): Sandbox {
  let stopPromise: Promise<void> | undefined

  return {
    id: handle.name,
    provider: 'vercel',
    exec: (command, options = {}) => execInVercelSandbox(handle, command, options, {
      workspaceDir,
      commandTimeoutMs,
    }),
    copyIn: (source, destination): Promise<CopyReport> =>
      copyIntoVercelSandbox(handle, source, destination),
    async readFile(path) {
      const remotePath = resolveRemotePath(workspaceDir, path)
      try {
        const contents = await handle.readFileToBuffer({ path: remotePath })
        if (contents === null)
          throw new Error('file not found')
        return contents.toString('utf8')
      }
      catch (error) {
        throw new SandboxReadError(path, { cause: error, sandboxId: handle.name })
      }
    },
    stop() {
      stopPromise ??= handle.stop().then(
        () => {},
        (error) => {
          stopPromise = undefined
          throw new SandboxStopError({ cause: error, sandboxId: handle.name })
        },
      )

      return stopPromise
    },
  }
}

/**
 * Creates a hosted Vercel sandbox. Files are only uploaded when `sourcePath` is
 * provided, and a failed upload tears the sandbox down again.
 */
export async function createVercelSandbox(
  options: SandboxCreateOptions,
  dependencies: VercelSandboxDependencies = {},
): Promise<Sandbox> {
  const credentials = dependencies.credentials ?? await resolveVercelCredentials()
  const client = dependencies.client ?? createVercelClient()
  const workspaceDir = resolveRemotePath(VERCEL_WORKSPACE_DIR, options.workspaceDir ?? '.')
  const commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS

  let handle: VercelSandboxHandle
  try {
    handle = await client.createSandbox({
      image: resolveVercelImage(options.image),
      timeoutMs: commandTimeoutMs + VERCEL_SANDBOX_TIMEOUT_MARGIN_MS,
      networkPolicy: toVercelNetworkPolicy(options.network ?? DEFAULT_NETWORK_POLICY),
      env: options.env
        ? { ...options.env }
        : undefined,
      tags: createSandboxLabels({
        sandboxId: createSandboxId(),
        provider: 'vercel',
        runId: options.runId,
      }),
      credentials,
      persistent: false,
    })
  }
  catch (error) {
    throw new SandboxCreateError('vercel', { cause: error })
  }

  const sandbox = createSandboxFromHandle(handle, workspaceDir, commandTimeoutMs)

  if (options.sourcePath) {
    try {
      await sandbox.copyIn(options.sourcePath, workspaceDir)
    }
    catch (error) {
      await sandbox.stop().catch(() => {})
      throw error
    }
  }

  return sandbox
}

/**
 * Registers the Vercel provider with the provider-neutral factory.
 */
export function createVercelProvider(options: VercelProviderOptions = {}): SandboxProvider {
  return {
    name: 'vercel',
    networkModes: VERCEL_NETWORK_MODES,
    create: createOptions => createVercelSandbox(createOptions, options),
  }
}
