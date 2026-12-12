import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'
import { createSandbox } from '../../src/sandbox/factory'
import { parseEnvFile } from '../../src/sandbox/vercel/auth'
import { createVercelProvider } from '../../src/sandbox/vercel/sandbox'
import { withTempDir } from '../helpers/temp-dir'

const HOST_SECRET_NAME = 'GREENHORN_VERCEL_HOST_SECRET'

function hasLocalCredentials(): boolean {
  const envFile = join(process.cwd(), '.env.local')
  if (!existsSync(envFile))
    return false

  const env = parseEnvFile(readFileSync(envFile, 'utf8'))
  return Boolean(env.VERCEL_TOKEN || env.VERCEL_OIDC_TOKEN)
}

const rawToken = process.env.VERCEL_TOKEN || process.env.VERCEL_OIDC_TOKEN
const hasValidToken = Boolean(
  rawToken
  && ![
    'test',
    'dummy',
    'placeholder',
    'fake',
    'your_token_here',
  ].includes(rawToken.toLowerCase()),
)

/**
 * Requires Vercel credentials. CI has none, so this suite is skipped there and
 * the opt-in script is `pnpm test:sandbox`.
 */
const hasCredentials = Boolean(
  process.env.RUN_VERCEL_TESTS === '1'
  && (hasValidToken || hasLocalCredentials()),
)

const describeVercel = hasCredentials && !process.env.CI
  ? describe
  : describe.skip

describeVercel('vercel sandbox', () => {
  it('runs commands, filters uploads, isolates secrets, and denies network', async () => {
    const previousSecret = process.env[HOST_SECRET_NAME]
    process.env[HOST_SECRET_NAME] = `host-secret-${Date.now()}`

    const sandbox = await withTempDir(async (dir) => {
      await writeFile(join(dir, 'README.md'), '# fixture')
      await writeFile(join(dir, '.env'), 'SECRET=do-not-upload')

      return createSandbox({
        provider: 'vercel',
        sourcePath: dir,
        network: { mode: 'none' },
        commandTimeoutMs: 30_000,
      }, {
        vercel: createVercelProvider(),
      })
    })

    try {
      const echo = await sandbox.exec('echo hello')
      expect(echo.exitCode).toBe(0)
      expect(echo.stdout.trim()).toBe('hello')

      const readme = await sandbox.readFile('README.md')
      expect(readme).toBe('# fixture')

      const envFile = await sandbox.exec('test ! -f .env')
      expect(envFile.exitCode).toBe(0)

      const hostSecret = await sandbox.exec(`printenv ${HOST_SECRET_NAME}`)
      expect(hostSecret.exitCode).not.toBe(0)

      const network = await sandbox.exec(
        'node -e "fetch(\'https://example.com\').then(() => process.exit(0), () => process.exit(1))"',
        { timeoutMs: 10_000 },
      )
      expect(network.exitCode === 0 && !network.timedOut).toBe(false)
    }
    finally {
      await sandbox.stop()
      if (previousSecret === undefined)
        delete process.env[HOST_SECRET_NAME]
      else
        process.env[HOST_SECRET_NAME] = previousSecret
    }
  }, 180_000)
})
