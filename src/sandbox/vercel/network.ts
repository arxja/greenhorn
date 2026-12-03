import type { NetworkPolicy as VercelNetworkPolicy } from '@vercel/sandbox'
import type { NetworkPolicy, NetworkPolicyMode } from '../types'

/**
 * Vercel can intercept egress, so unlike Docker it can enforce domain
 * allowlists as well as none/all.
 */
export const VERCEL_NETWORK_MODES = ['none', 'all', 'allowlist'] as const satisfies readonly NetworkPolicyMode[]

/**
 * Maps the provider-neutral policy onto the SDK's wire shape. `allowlist`
 * becomes a custom policy whose allow list is the requested domains; anything
 * not listed is denied by the hosted firewall.
 */
export function toVercelNetworkPolicy(policy: NetworkPolicy): VercelNetworkPolicy {
  switch (policy.mode) {
    case 'none':
      return 'deny-all'
    case 'all':
      return 'allow-all'
    case 'allowlist':
      return {
        allow: [
          ...new Set(policy.domains.map(domain => domain.trim()).filter(Boolean)),
        ],
      }
  }
}
