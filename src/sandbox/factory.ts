import type {
  NetworkPolicyMode,
  Sandbox,
  SandboxCreateOptions,
  SandboxProviderName,
} from './types'
import { SandboxCapabilityError, SandboxProviderUnavailableError } from './errors'
import { DEFAULT_NETWORK_POLICY } from './types'

/**
 * Docker remains the default provider; selecting Vercel is explicit because it
 * uploads project files to a hosted service.
 */
export const DEFAULT_SANDBOX_PROVIDER: SandboxProviderName = 'docker'

export interface SandboxProvider {
  readonly name: SandboxProviderName
  /** Network policies this provider can actually enforce. */
  readonly networkModes: readonly NetworkPolicyMode[]
  create: (options: SandboxCreateOptions) => Promise<Sandbox>
}

export type SandboxProviderRegistry = Partial<Record<SandboxProviderName, SandboxProvider>>

export function resolveSandboxProvider(
  name: SandboxProviderName,
  providers: SandboxProviderRegistry,
): SandboxProvider {
  const provider = providers[name]
  if (!provider)
    throw new SandboxProviderUnavailableError(name)
  return provider
}

/**
 * The single place that knows provider names. Callers above the sandbox layer
 * only see the resulting `Sandbox`.
 */
export async function createSandbox(
  options: SandboxCreateOptions,
  providers: SandboxProviderRegistry,
): Promise<Sandbox> {
  const name = options.provider ?? DEFAULT_SANDBOX_PROVIDER
  const provider = resolveSandboxProvider(name, providers)
  const network = options.network ?? DEFAULT_NETWORK_POLICY

  if (!provider.networkModes.includes(network.mode))
    throw new SandboxCapabilityError(name, `the "${network.mode}" network policy`)

  return provider.create({ ...options, provider: name, network })
}
