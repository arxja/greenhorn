import { Buffer } from 'node:buffer'
import process from 'node:process'
import { loadEnvLocal } from '../../utils/env'
import { SandboxAuthError } from '../errors'

export { parseEnvFile } from '../../utils/env'

/**
 * Credentials passed to every `@vercel/sandbox` API call. The SDK can resolve
 * OIDC on its own in a deployed Vercel environment, but local runs usually
 * need `.env.local` loaded explicitly.
 */
export interface VercelCredentials {
  token: string
  teamId: string
  projectId: string
}

export interface ResolveVercelCredentialsOptions {
  cwd?: string
  /** Process environment override, useful for tests. */
  env?: Readonly<Record<string, string | undefined>>
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

function credentialsFromOidcToken(token: string): VercelCredentials {
  const payload = token.split('.')[1]
  if (!payload)
    throw new SandboxAuthError('vercel', 'VERCEL_OIDC_TOKEN is not a valid JWT.')

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  }
  catch (error) {
    throw new SandboxAuthError('vercel', 'VERCEL_OIDC_TOKEN contains an unreadable payload.', { cause: error })
  }

  if (
    typeof parsed !== 'object'
    || parsed === null
    || typeof (parsed as { owner_id?: unknown }).owner_id !== 'string'
    || typeof (parsed as { project_id?: unknown }).project_id !== 'string'
  ) {
    throw new SandboxAuthError('vercel', 'VERCEL_OIDC_TOKEN must contain owner_id and project_id.')
  }

  return {
    token,
    teamId: (parsed as { owner_id: string }).owner_id,
    projectId: (parsed as { project_id: string }).project_id,
  }
}

/**
 * Resolves credentials in this order:
 *
 * 1. `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, and `VERCEL_PROJECT_ID` together.
 * 2. `VERCEL_OIDC_TOKEN` from the environment.
 * 3. The same values from `.env.local`, which is what `vercel env pull`
 *    creates locally.
 *
 * Process environment values win over `.env.local`. Because a Vercel OIDC
 * token embeds its project and team, it can fill in missing ids for an
 * explicit access token.
 */
export async function resolveVercelCredentials(
  options: ResolveVercelCredentialsOptions = {},
): Promise<VercelCredentials> {
  const fileEnv = await loadEnvLocal(options.cwd ?? process.cwd())
  const env = {
    ...fileEnv,
    ...(options.env ?? process.env),
  }

  const token = nonEmpty(env.VERCEL_TOKEN)
  const teamId = nonEmpty(env.VERCEL_TEAM_ID)
  const projectId = nonEmpty(env.VERCEL_PROJECT_ID)
  const oidcToken = nonEmpty(env.VERCEL_OIDC_TOKEN)

  if (token && teamId && projectId)
    return { token, teamId, projectId }

  if (token || teamId || projectId) {
    if (token && oidcToken) {
      const oidc = credentialsFromOidcToken(oidcToken)
      return {
        token,
        teamId: teamId ?? oidc.teamId,
        projectId: projectId ?? oidc.projectId,
      }
    }

    throw new SandboxAuthError(
      'vercel',
      'VERCEL_TOKEN, VERCEL_TEAM_ID, and VERCEL_PROJECT_ID must be set together.',
    )
  }

  if (oidcToken)
    return credentialsFromOidcToken(oidcToken)

  throw new SandboxAuthError(
    'vercel',
    'Set VERCEL_OIDC_TOKEN, or VERCEL_TOKEN/VERCEL_TEAM_ID/VERCEL_PROJECT_ID. Locally, run `vercel env pull` to create .env.local.',
  )
}
