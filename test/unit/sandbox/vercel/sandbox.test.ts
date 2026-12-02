import type { VercelClient } from '../../../../src/sandbox/vercel/client'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SANDBOX_LABEL_KEYS } from '../../../../src/sandbox/cleanup'
import {
  SandboxCreateError,
  SandboxExecError,
  SandboxReadError,
  SandboxStopError,
} from '../../../../src/sandbox/errors'
import { createSandbox } from '../../../../src/sandbox/factory'
import { DEFAULT_COMMAND_TIMEOUT_MS } from '../../../../src/sandbox/limits'
import {
  createVercelProvider,
  createVercelSandbox,
  VERCEL_SANDBOX_TIMEOUT_MARGIN_MS,
  VERCEL_TIMEOUT_GRACE_MS,
  VERCEL_WORKSPACE_DIR,
} from '../../../../src/sandbox/vercel/sandbox'
import { FakeVercelClient } from '../../../helpers/fake-vercel'
import { withTempDir } from '../../../helpers/temp-dir'

const credentials = {
  token: 'token_123',
  teamId: 'team_123',
  projectId: 'project_123',
}

function createSandboxOptions() {
  return {
    provider: 'vercel' as const,
    runId: 'run_123',
    commandTimeoutMs: 1234,
    network: { mode: 'none' as const },
  }
}

afterEach(() => {
  delete process.env.GREENHORN_TEST_HOST_SECRET
})

describe('createVercelSandbox', () => {
  it('boots the managed Node image with deny-all networking and discovery tags', async () => {
    const client = new FakeVercelClient()
    const sandbox = await createVercelSandbox(createSandboxOptions(), {
      client,
      credentials,
    })

    expect(sandbox.id).toBe('fake-sandbox-1')
    expect(sandbox.provider).toBe('vercel')

    const createParams = client.creates[0]
    expect(createParams).toMatchObject({
      image: 'vercel/sandbox/node:24',
      timeoutMs: 1234 + VERCEL_SANDBOX_TIMEOUT_MARGIN_MS,
      networkPolicy: 'deny-all',
      persistent: false,
      credentials,
    })
    expect(createParams?.env).toBeUndefined()
    expect(createParams?.tags).toMatchObject({
      [SANDBOX_LABEL_KEYS.managed]: 'true',
      [SANDBOX_LABEL_KEYS.provider]: 'vercel',
      [SANDBOX_LABEL_KEYS.run]: 'run_123',
    })
    expect(createParams?.tags?.[SANDBOX_LABEL_KEYS.sandbox]).toMatch(/^sbx_/)
  })

  it('never forwards the host environment', async () => {
    process.env.GREENHORN_TEST_HOST_SECRET = 'host-secret'
    const client = new FakeVercelClient()

    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })
    await sandbox.exec('env')

    expect(client.creates[0]?.env).toBeUndefined()
    expect(client.sandboxes[0]?.runCalls[0]?.env).toBeUndefined()
  })

  it('forwards only explicitly provided environment variables', async () => {
    const client = new FakeVercelClient()

    await createVercelSandbox({
      ...createSandboxOptions(),
      env: { NODE_ENV: 'test' },
    }, { client, credentials })

    expect(client.creates[0]?.env).toEqual({ NODE_ENV: 'test' })
  })

  it('allows an image override', async () => {
    const client = new FakeVercelClient()

    await createVercelSandbox({
      ...createSandboxOptions(),
      image: 'vercel/sandbox/node:22',
    }, { client, credentials })

    expect(client.creates[0]?.image).toBe('vercel/sandbox/node:22')
  })

  it('wraps creation failures', async () => {
    const client = new FakeVercelClient({
      createError: new Error('no quota'),
    })

    await expect(createVercelSandbox(createSandboxOptions(), {
      client,
      credentials,
    })).rejects.toBeInstanceOf(SandboxCreateError)
  })

  it('uploads the filtered source during creation', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, 'README.md'), '# project')
      await writeFile(join(dir, '.env'), 'SECRET=1')

      const client = new FakeVercelClient()
      const sandbox = await createVercelSandbox({
        ...createSandboxOptions(),
        sourcePath: dir,
      }, { client, credentials })

      expect(client.sandboxes[0]?.writes.map(file => file.path)).toEqual([
        `${VERCEL_WORKSPACE_DIR}/README.md`,
      ])
      await expect(sandbox.readFile('README.md')).resolves.toBe('# project')
    })
  })

  it('tears the sandbox down when the initial upload fails', async () => {
    await withTempDir(async (dir) => {
      const client = new FakeVercelClient()

      await expect(createVercelSandbox({
        ...createSandboxOptions(),
        sourcePath: join(dir, 'missing'),
      }, { client, credentials })).rejects.toBeDefined()

      expect(client.sandboxes[0]?.stops).toHaveLength(1)
    })
  })

  it('registers with the provider factory and enforces allowlists', async () => {
    const client = new FakeVercelClient()

    await createSandbox({
      provider: 'vercel',
      network: {
        mode: 'allowlist',
        domains: ['registry.npmjs.org'],
      },
    }, {
      vercel: createVercelProvider({ client, credentials }),
    })

    expect(client.creates[0]?.networkPolicy).toEqual({
      allow: ['registry.npmjs.org'],
    })
  })
})

describe('vercelSandbox.exec', () => {
  it('captures stdout, stderr, exit code, and duration', async () => {
    const client = new FakeVercelClient({
      command: () => ({
        stdout: 'hello\n',
        stderr: 'warning\n',
        exitCode: 3,
        durationMs: 42,
      }),
    })
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    const result = await sandbox.exec('node --version', {
      cwd: 'docs',
      env: { NODE_ENV: 'test' },
    })

    expect(result).toEqual({
      command: 'node --version',
      exitCode: 3,
      stdout: 'hello\n',
      stderr: 'warning\n',
      durationMs: 42,
      timedOut: false,
      stdoutTruncated: false,
      stderrTruncated: false,
    })

    expect(client.sandboxes[0]?.runCalls[0]).toMatchObject({
      cmd: 'bash',
      args: ['-lc', 'node --version'],
      cwd: `${VERCEL_WORKSPACE_DIR}/docs`,
      env: { NODE_ENV: 'test' },
      timeoutMs: 1234 + VERCEL_TIMEOUT_GRACE_MS,
    })
  })

  it('uses the default command timeout and workspace', async () => {
    const client = new FakeVercelClient()
    const sandbox = await createVercelSandbox({
      ...createSandboxOptions(),
      commandTimeoutMs: undefined,
    }, { client, credentials })

    await sandbox.exec('pwd')

    expect(client.sandboxes[0]?.runCalls[0]).toMatchObject({
      cwd: VERCEL_WORKSPACE_DIR,
      timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS + VERCEL_TIMEOUT_GRACE_MS,
    })
  })

  it('distinguishes a timeout from an ordinary non-zero exit', async () => {
    const client = new FakeVercelClient({
      command: () => ({
        stdout: 'partial\n',
        exitCode: 137,
        delayMs: 30,
      }),
    })
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    const result = await sandbox.exec('sleep 30', { timeoutMs: 5 })

    expect(result).toMatchObject({
      exitCode: null,
      stdout: 'partial\n',
      timedOut: true,
    })
    expect(client.sandboxes[0]?.runCalls[0]?.timeoutMs).toBe(5 + VERCEL_TIMEOUT_GRACE_MS)
  })

  it('caps output and reports truncation', async () => {
    const client = new FakeVercelClient({
      command: () => ({
        stdout: 'hello world',
        stderr: 'hello world',
      }),
    })
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    const result = await sandbox.exec('echo hello world', { maxOutputBytes: 5 })

    expect(result).toMatchObject({
      stdout: 'hello',
      stderr: 'hello',
      stdoutTruncated: true,
      stderrTruncated: true,
    })
  })

  it('wraps transport failures as sandbox errors', async () => {
    const client = new FakeVercelClient({
      command: () => ({
        error: new Error('connection reset'),
      }),
    })
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    await expect(sandbox.exec('ls')).rejects.toBeInstanceOf(SandboxExecError)
  })
})

describe('vercelSandbox files and teardown', () => {
  it('reports a missing file as a sandbox read error', async () => {
    const client = new FakeVercelClient()
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    await expect(sandbox.readFile('missing.txt')).rejects.toBeInstanceOf(SandboxReadError)
  })

  it('reads files relative to the workspace', async () => {
    const client = new FakeVercelClient({
      files: {
        [`${VERCEL_WORKSPACE_DIR}/docs/setup.md`]: 'setup',
      },
    })
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    await expect(sandbox.readFile('docs/setup.md')).resolves.toBe('setup')
  })

  it('stops once even when called repeatedly', async () => {
    const client = new FakeVercelClient()
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })

    await Promise.all([
      sandbox.stop(),
      sandbox.stop(),
    ])
    await sandbox.stop()

    expect(client.sandboxes[0]?.stops).toHaveLength(1)
  })

  it('wraps stop failures and allows a retry', async () => {
    const client = new FakeVercelClient()
    const sandbox = await createVercelSandbox(createSandboxOptions(), { client, credentials })
    const handle = client.sandboxes[0]!
    const originalStop = handle.stop.bind(handle)

    handle.stop = async () => {
      throw new Error('cannot stop')
    }

    await expect(sandbox.stop()).rejects.toBeInstanceOf(SandboxStopError)

    handle.stop = originalStop
    await expect(sandbox.stop()).resolves.toBeUndefined()
    expect(handle.stops).toHaveLength(1)
  })
})

describe('createVercelProvider', () => {
  it('declares every supported network mode', () => {
    const provider = createVercelProvider({
      credentials,
      client: new FakeVercelClient() as VercelClient,
    })

    expect(provider.name).toBe('vercel')
    expect(provider.networkModes).toEqual(['none', 'all', 'allowlist'])
  })
})
