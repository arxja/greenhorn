import type {
  VercelClient,
  VercelCommandHandle,
  VercelRunCommandParams,
  VercelSandboxCreateParams,
  VercelSandboxHandle,
  VercelSandboxListing,
} from '../../src/sandbox/vercel/client'
import { Buffer } from 'node:buffer'

export interface FakeCommandOptions {
  stdout?: string
  stderr?: string
  exitCode?: number | null
  durationMs?: number
  delayMs?: number
  error?: unknown
}

export interface FakeVercelClientOptions {
  command?: (params: VercelRunCommandParams) => FakeCommandOptions
  files?: Record<string, string>
  listings?: readonly VercelSandboxListing[]
  createError?: unknown
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function createCommandHandle(options: FakeCommandOptions): VercelCommandHandle {
  const handle: VercelCommandHandle = {
    exitCode: options.exitCode ?? 0,
    durationMs: options.durationMs,
    async wait() {
      return handle
    },
    async stdout() {
      return options.stdout ?? ''
    },
    async stderr() {
      return options.stderr ?? ''
    },
    async kill() {},
  }

  return handle
}

export class FakeVercelSandbox implements VercelSandboxHandle {
  readonly name: string
  readonly createParams: VercelSandboxCreateParams
  readonly writes: { path: string, content: Buffer, mode?: number }[] = []
  readonly writeBatches: number[] = []
  readonly runCalls: VercelRunCommandParams[] = []
  readonly stops: { signal?: AbortSignal }[] = []
  readonly files = new Map<string, string>()

  private readonly options: FakeVercelClientOptions

  constructor(name: string, createParams: VercelSandboxCreateParams, options: FakeVercelClientOptions) {
    this.name = name
    this.createParams = createParams
    this.options = options

    for (const [path, contents] of Object.entries(options.files ?? {}))
      this.files.set(path, contents)
  }

  async writeFiles(files: { path: string, content: string | Uint8Array, mode?: number }[]): Promise<void> {
    this.writeBatches.push(files.length)
    for (const file of files) {
      const contents = Buffer.from(file.content)

      this.writes.push({ path: file.path, content: contents, mode: file.mode })
      this.files.set(file.path, contents.toString('utf8'))
    }
  }

  async readFileToBuffer(file: { path: string }): Promise<Buffer | null> {
    const contents = this.files.get(file.path)
    return contents === undefined
      ? null
      : Buffer.from(contents)
  }

  async runCommand(params: VercelRunCommandParams): Promise<VercelCommandHandle> {
    this.runCalls.push(params)

    const result = this.options.command?.(params) ?? {}
    if (result.delayMs)
      await wait(result.delayMs)
    if (result.error)
      throw result.error

    return createCommandHandle(result)
  }

  async stop(options?: { signal?: AbortSignal }): Promise<void> {
    this.stops.push(options ?? {})
  }
}

export class FakeVercelClient implements VercelClient {
  readonly creates: VercelSandboxCreateParams[] = []
  readonly listCalls: { key: string, value: string }[] = []
  readonly sandboxes: FakeVercelSandbox[] = []
  readonly listings: readonly VercelSandboxListing[]

  private readonly options: FakeVercelClientOptions

  constructor(options: FakeVercelClientOptions = {}) {
    this.options = options
    this.listings = options.listings ?? []
  }

  async createSandbox(params: VercelSandboxCreateParams): Promise<VercelSandboxHandle> {
    this.creates.push(params)
    if (this.options.createError)
      throw this.options.createError

    const sandbox = new FakeVercelSandbox(
      `fake-sandbox-${this.sandboxes.length + 1}`,
      params,
      this.options,
    )
    this.sandboxes.push(sandbox)
    return sandbox
  }

  async listManagedSandboxes(
    tag: { key: string, value: string },
  ): Promise<readonly VercelSandboxListing[]> {
    this.listCalls.push(tag)
    return this.listings
  }
}
