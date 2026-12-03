import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'
import { SandboxAuthError } from '../../../../src/sandbox/errors'
import {
  parseEnvFile,
  resolveVercelCredentials,
} from '../../../../src/sandbox/vercel/auth'
import { withTempDir } from '../../../helpers/temp-dir'

function createOidcToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `header.${encoded}.signature`
}

describe('resolveVercelCredentials', () => {
  it('uses an explicit access token and team/project pair', async () => {
    await withTempDir(async (dir) => {
      await expect(resolveVercelCredentials({
        cwd: dir,
        env: {
          VERCEL_TOKEN: 'token_123',
          VERCEL_TEAM_ID: 'team_123',
          VERCEL_PROJECT_ID: 'project_123',
        },
      })).resolves.toEqual({
        token: 'token_123',
        teamId: 'team_123',
        projectId: 'project_123',
      })
    })
  })

  it('falls back to the process environment', async () => {
    await withTempDir(async (dir) => {
      const keys = [
        'VERCEL_TOKEN',
        'VERCEL_TEAM_ID',
        'VERCEL_PROJECT_ID',
        'VERCEL_OIDC_TOKEN',
      ] as const
      const previous = keys.map(key => [key, process.env[key]] as const)

      try {
        for (const key of keys)
          delete process.env[key]

        process.env.VERCEL_TOKEN = 'process_token'
        process.env.VERCEL_TEAM_ID = 'process_team'
        process.env.VERCEL_PROJECT_ID = 'process_project'

        await expect(resolveVercelCredentials({ cwd: dir })).resolves.toEqual({
          token: 'process_token',
          teamId: 'process_team',
          projectId: 'process_project',
        })
      }
      finally {
        for (const [key, value] of previous) {
          if (value === undefined)
            delete process.env[key]
          else
            process.env[key] = value
        }
      }
    })
  })

  it('derives team and project ids from an OIDC token', async () => {
    await withTempDir(async (dir) => {
      const token = createOidcToken({
        owner_id: 'team_oidc',
        project_id: 'project_oidc',
      })

      await expect(resolveVercelCredentials({
        cwd: dir,
        env: { VERCEL_OIDC_TOKEN: token },
      })).resolves.toEqual({
        token,
        teamId: 'team_oidc',
        projectId: 'project_oidc',
      })
    })
  })

  it('loads OIDC credentials from .env.local', async () => {
    await withTempDir(async (dir) => {
      const token = createOidcToken({
        owner_id: 'team_file',
        project_id: 'project_file',
      })
      await writeFile(join(dir, '.env.local'), [
        '# created by vercel env pull',
        `VERCEL_OIDC_TOKEN="${token}"`,
        '',
      ].join('\n'))

      await expect(resolveVercelCredentials({ cwd: dir, env: {} })).resolves.toEqual({
        token,
        teamId: 'team_file',
        projectId: 'project_file',
      })
    })
  })

  it('prefers process environment values over .env.local', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, '.env.local'), 'VERCEL_TOKEN=file_token\nVERCEL_TEAM_ID=file_team\nVERCEL_PROJECT_ID=file_project\n')

      await expect(resolveVercelCredentials({
        cwd: dir,
        env: {
          VERCEL_TOKEN: 'env_token',
          VERCEL_TEAM_ID: 'env_team',
          VERCEL_PROJECT_ID: 'env_project',
        },
      })).resolves.toEqual({
        token: 'env_token',
        teamId: 'env_team',
        projectId: 'env_project',
      })
    })
  })

  it('fills missing ids from an OIDC token when an access token is present', async () => {
    await withTempDir(async (dir) => {
      const oidcToken = createOidcToken({
        owner_id: 'team_oidc',
        project_id: 'project_oidc',
      })

      await expect(resolveVercelCredentials({
        cwd: dir,
        env: {
          VERCEL_TOKEN: 'token_123',
          VERCEL_OIDC_TOKEN: oidcToken,
        },
      })).resolves.toEqual({
        token: 'token_123',
        teamId: 'team_oidc',
        projectId: 'project_oidc',
      })
    })
  })

  it('rejects a partial access-token configuration', async () => {
    await withTempDir(async (dir) => {
      await expect(resolveVercelCredentials({
        cwd: dir,
        env: { VERCEL_TOKEN: 'token_only' },
      })).rejects.toBeInstanceOf(SandboxAuthError)
    })
  })

  it('rejects a malformed OIDC token without leaking it', async () => {
    await withTempDir(async (dir) => {
      const error = await resolveVercelCredentials({
        cwd: dir,
        env: { VERCEL_OIDC_TOKEN: 'not-a-jwt' },
      }).catch(caught => caught)

      expect(error).toBeInstanceOf(SandboxAuthError)
      expect(String(error.message)).not.toContain('not-a-jwt')
    })
  })

  it('explains how to authenticate when nothing is configured', async () => {
    await withTempDir(async (dir) => {
      const error = await resolveVercelCredentials({ cwd: dir, env: {} })
        .catch(caught => caught)

      expect(error).toBeInstanceOf(SandboxAuthError)
      expect(String(error.message)).toContain('vercel env pull')
    })
  })
})

describe('parseEnvFile', () => {
  it('parses exports, quotes, comments, and blank lines', () => {
    expect(parseEnvFile([
      '# comment',
      'PLAIN=value',
      'export EXPORTED=value_2',
      'DOUBLE="quoted value"',
      'SINGLE=\'single value\'',
      '',
    ].join('\n'))).toEqual({
      PLAIN: 'value',
      EXPORTED: 'value_2',
      DOUBLE: 'quoted value',
      SINGLE: 'single value',
    })
  })
})
