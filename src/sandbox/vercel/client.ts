import type {
  NetworkPolicy as VercelNetworkPolicy,
  Sandbox as VercelSdkSandbox,
} from '@vercel/sandbox'
import type { Buffer } from 'node:buffer'
import type { VercelCredentials } from './auth'
import { Sandbox as VercelSandbox } from '@vercel/sandbox'

export interface VercelSandboxCreateParams {
  image: string
  /** Lifetime of the sandbox VM, not an individual command. */
  timeoutMs: number
  networkPolicy: VercelNetworkPolicy
  env?: Record<string, string>
  tags?: Record<string, string>
  credentials: VercelCredentials
  persistent?: boolean
  signal?: AbortSignal
}

export interface VercelFileWrite {
  path: string
  content: string | Uint8Array
  mode?: number
}

export interface VercelCommandHandle {
  readonly exitCode: number | null
  readonly durationMs?: number
  wait: (options?: { signal?: AbortSignal }) => Promise<VercelCommandHandle>
  stdout: (options?: { signal?: AbortSignal }) => Promise<string>
  stderr: (options?: { signal?: AbortSignal }) => Promise<string>
  kill: (signal?: 'SIGKILL' | 'SIGTERM') => Promise<void>
}

export interface VercelRunCommandParams {
  cmd: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  signal?: AbortSignal
  timeoutMs?: number
}

export interface VercelSandboxHandle {
  readonly name: string
  writeFiles: (files: VercelFileWrite[], options?: { signal?: AbortSignal }) => Promise<void>
  readFileToBuffer: (file: { path: string }, options?: { signal?: AbortSignal }) => Promise<Buffer | null>
  runCommand: (params: VercelRunCommandParams) => Promise<VercelCommandHandle>
  stop: (options?: { signal?: AbortSignal }) => Promise<unknown>
}

export interface VercelSandboxListing {
  name: string
  createdAt: number
  tags?: Record<string, string>
}

/**
 * The narrow surface the sandbox provider needs. Tests inject a fake
 * implementation so no Vercel account is required.
 */
export interface VercelClient {
  createSandbox: (params: VercelSandboxCreateParams) => Promise<VercelSandboxHandle>
  listManagedSandboxes: (
    tag: { key: string, value: string },
    credentials?: VercelCredentials,
  ) => Promise<readonly VercelSandboxListing[]>
}

/**
 * Wraps one SDK instance so the rest of the provider never touches the real
 * `@vercel/sandbox` package.
 */
function createSandboxHandle(sandbox: VercelSdkSandbox): VercelSandboxHandle {
  return {
    get name() {
      return sandbox.name
    },
    writeFiles(files, options) {
      return sandbox.writeFiles(files, options)
    },
    readFileToBuffer(file, options) {
      return sandbox.readFileToBuffer(file, options)
    },
    runCommand(params) {
      return sandbox.runCommand(params)
    },
    stop(options) {
      return sandbox.stop(options)
    },
  }
}

function credentialsToSdkParams(credentials: VercelCredentials): VercelCredentials {
  return {
    token: credentials.token,
    teamId: credentials.teamId,
    projectId: credentials.projectId,
  }
}

export function createVercelClient(): VercelClient {
  return {
    async createSandbox(params) {
      const sandbox = await VercelSandbox.create({
        image: params.image,
        timeout: params.timeoutMs,
        networkPolicy: params.networkPolicy,
        env: params.env,
        tags: params.tags,
        persistent: params.persistent,
        signal: params.signal,
        ...credentialsToSdkParams(params.credentials),
      })

      return createSandboxHandle(sandbox)
    },

    async listManagedSandboxes(tag, credentials) {
      const page = await VercelSandbox.list<Record<string, string>>({
        tags: { [tag.key]: tag.value },
        ...(credentials
          ? credentialsToSdkParams(credentials)
          : {}),
      })

      const sandboxes = await page.toArray()
      return sandboxes.map(sandbox => ({
        name: sandbox.name,
        createdAt: sandbox.createdAt,
        tags: sandbox.tags,
      }))
    },
  }
}
