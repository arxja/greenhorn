import type { Sandbox } from '../../../src/sandbox/types'
import { describe, expect, it, vi } from 'vitest'
import {
  SandboxCapabilityError,
  SandboxProviderUnavailableError,
} from '../../../src/sandbox/errors'
import {
  createSandbox,
  DEFAULT_SANDBOX_PROVIDER,
  resolveSandboxProvider,
} from '../../../src/sandbox/factory'

function createSandboxStub(provider: 'docker' | 'vercel' = 'docker'): Sandbox {
  return {
    id: 'sbx_test',
    provider,
    async exec() {
      throw new Error('not used')
    },
    async copyIn() {
      throw new Error('not used')
    },
    async readFile() {
      throw new Error('not used')
    },
    async stop() {},
  }
}

describe('createSandbox', () => {
  it('defaults to Docker and applies the default deny-all network policy', async () => {
    const sandbox = createSandboxStub()
    const create = vi.fn(async () => sandbox)

    const result = await createSandbox({ sourcePath: './README.md' }, {
      docker: {
        name: 'docker',
        networkModes: ['none', 'all'],
        create,
      },
    })

    expect(result).toBe(sandbox)
    expect(create).toHaveBeenCalledWith({
      sourcePath: './README.md',
      provider: 'docker',
      network: { mode: 'none' },
    })
  })

  it('selects an explicit provider', async () => {
    const sandbox = createSandboxStub('vercel')
    const create = vi.fn(async () => sandbox)

    await createSandbox({
      provider: 'vercel',
      network: {
        mode: 'allowlist',
        domains: ['registry.npmjs.org'],
      },
    }, {
      vercel: {
        name: 'vercel',
        networkModes: ['none', 'all', 'allowlist'],
        create,
      },
    })

    expect(create).toHaveBeenCalledWith({
      provider: 'vercel',
      network: {
        mode: 'allowlist',
        domains: ['registry.npmjs.org'],
      },
    })
  })

  it('fails clearly when the selected provider is unavailable', async () => {
    await expect(createSandbox({ provider: 'vercel' }, {}))
      .rejects
      .toBeInstanceOf(SandboxProviderUnavailableError)
  })

  it('rejects network policies the provider cannot enforce', async () => {
    const create = vi.fn(async () => createSandboxStub())

    await expect(createSandbox({
      network: {
        mode: 'allowlist',
        domains: ['registry.npmjs.org'],
      },
    }, {
      docker: {
        name: 'docker',
        networkModes: ['none', 'all'],
        create,
      },
    })).rejects.toBeInstanceOf(SandboxCapabilityError)

    expect(create).not.toHaveBeenCalled()
  })
})

describe('resolveSandboxProvider', () => {
  it('returns a registered provider', () => {
    const provider = {
      name: 'docker' as const,
      networkModes: ['none'] as const,
      create: vi.fn(async () => createSandboxStub()),
    }

    expect(resolveSandboxProvider('docker', { docker: provider })).toBe(provider)
  })

  it('has Docker as the default provider', () => {
    expect(DEFAULT_SANDBOX_PROVIDER).toBe('docker')
  })
})
