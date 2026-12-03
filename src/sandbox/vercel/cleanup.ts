import type { SandboxOrphan, SandboxOrphanSource } from '../cleanup'
import type { VercelCredentials } from './auth'
import type { VercelClient } from './client'
import { isManagedSandbox, SANDBOX_LABEL_KEYS } from '../cleanup'
import { resolveVercelCredentials } from './auth'
import { createVercelClient } from './client'

export interface VercelOrphanSourceOptions {
  client?: VercelClient
  /** Skip environment resolution when the caller already has credentials. */
  credentials?: VercelCredentials
}

/**
 * Finds sandboxes created by Greenhorn but not stopped. Vercel filters by one
 * tag, so discovery keys off the managed tag and then verifies each listing.
 */
export function createVercelOrphanSource(
  options: VercelOrphanSourceOptions = {},
): SandboxOrphanSource {
  const client = options.client ?? createVercelClient()

  return {
    provider: 'vercel',
    async listOrphans(): Promise<readonly SandboxOrphan[]> {
      const credentials = options.credentials ?? await resolveVercelCredentials()
      const sandboxes = await client.listManagedSandboxes(
        {
          key: SANDBOX_LABEL_KEYS.managed,
          value: 'true',
        },
        credentials,
      )

      return sandboxes
        .filter(sandbox => isManagedSandbox(sandbox.tags ?? {}))
        .map(sandbox => ({
          id: sandbox.name,
          provider: 'vercel' as const,
          createdAt: new Date(sandbox.createdAt).toISOString(),
          labels: sandbox.tags,
        }))
    },
  }
}
