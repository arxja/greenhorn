import { GreenhornError } from '../core/errors'

export interface SandboxErrorOptions extends ErrorOptions {
  sandboxId?: string
}

/**
 * Base class for failures raised by the sandbox layer. A command that merely
 * exits non-zero is a `CommandResult`, not one of these errors.
 */
export class SandboxError extends GreenhornError {
  readonly sandboxId: string | undefined

  constructor(code: string, message: string, options: SandboxErrorOptions = {}) {
    super(code, message, options)
    this.sandboxId = options.sandboxId
  }
}

function causeSuffix(cause: unknown): string {
  return cause instanceof Error
    ? `: ${cause.message}`
    : ''
}

/**
 * The requested provider has no implementation registered.
 */
export class SandboxProviderUnavailableError extends SandboxError {
  readonly provider: string

  constructor(provider: string) {
    super('SANDBOX_PROVIDER_UNAVAILABLE', `No sandbox provider is registered for "${provider}".`)
    this.provider = provider
  }
}

/**
 * A provider cannot enforce the requested capability, such as an allowlist.
 * Failing loudly is preferable to silently running with weaker isolation.
 */
export class SandboxCapabilityError extends SandboxError {
  readonly provider: string
  readonly capability: string

  constructor(provider: string, capability: string) {
    super('SANDBOX_CAPABILITY_UNSUPPORTED', `The ${provider} sandbox provider does not support ${capability}.`)
    this.provider = provider
    this.capability = capability
  }
}

export class SandboxAuthError extends SandboxError {
  readonly provider: string

  constructor(provider: string, reason: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_AUTH_FAILED', `Failed to resolve ${provider} sandbox credentials: ${reason}`, options)
    this.provider = provider
  }
}

export class SandboxCreateError extends SandboxError {
  readonly provider: string

  constructor(provider: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_CREATE_FAILED', `Failed to create the ${provider} sandbox${causeSuffix(options.cause)}.`, options)
    this.provider = provider
  }
}

export class SandboxExecError extends SandboxError {
  readonly command: string

  constructor(command: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_EXEC_FAILED', `Failed to run "${command}" in the sandbox${causeSuffix(options.cause)}.`, options)
    this.command = command
  }
}

export class SandboxCopyError extends SandboxError {
  readonly source: string

  constructor(source: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_COPY_FAILED', `Failed to copy "${source}" into the sandbox${causeSuffix(options.cause)}.`, options)
    this.source = source
  }
}

export class SandboxReadError extends SandboxError {
  readonly path: string

  constructor(path: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_READ_FAILED', `Failed to read "${path}" from the sandbox${causeSuffix(options.cause)}.`, options)
    this.path = path
  }
}

export class SandboxStopError extends SandboxError {
  constructor(options: SandboxErrorOptions = {}) {
    super('SANDBOX_STOP_FAILED', `Failed to stop the sandbox${causeSuffix(options.cause)}.`, options)
  }
}

export class SandboxOrphanDiscoveryError extends SandboxError {
  readonly provider: string

  constructor(provider: string, options: SandboxErrorOptions = {}) {
    super('SANDBOX_ORPHAN_DISCOVERY_FAILED', `Failed to discover orphaned ${provider} sandboxes${causeSuffix(options.cause)}.`, options)
    this.provider = provider
  }
}
