import type { SandboxSignalSource } from '../../../src/sandbox/cleanup'
import type { Sandbox } from '../../../src/sandbox/types'
import { describe, expect, it, vi } from 'vitest'
import {
  createSandboxLabels,
  discoverOrphans,
  installSandboxSignalHandlers,
  isManagedSandbox,
  SANDBOX_LABEL_KEYS,
  withSandbox,
} from '../../../src/sandbox/cleanup'
import { SandboxOrphanDiscoveryError } from '../../../src/sandbox/errors'

function createSandbox(overrides: Partial<Sandbox> = {}): Sandbox {
  return {
    id: 'sbx_test',
    provider: 'docker',
    async exec() {
      throw new Error('exec is not used in this test')
    },
    async copyIn() {
      throw new Error('copyIn is not used in this test')
    },
    async readFile() {
      throw new Error('readFile is not used in this test')
    },
    async stop() {},
    ...overrides,
  }
}

function createSignalSource(): {
  source: SandboxSignalSource
  emit: (signal: NodeJS.Signals) => void
  listenerCount: () => number
} {
  const listeners = new Map<NodeJS.Signals, Set<(signal: NodeJS.Signals) => void>>()

  return {
    source: {
      on(signal, listener) {
        const set = listeners.get(signal) ?? new Set()
        set.add(listener)
        listeners.set(signal, set)
      },
      off(signal, listener) {
        listeners.get(signal)?.delete(listener)
      },
    },
    emit(signal) {
      for (const listener of [
        ...(listeners.get(signal) ?? []),
      ])
        listener(signal)
    },
    listenerCount() {
      return [
        ...listeners.values(),
      ].reduce((total, set) => total + set.size, 0)
    },
  }
}

describe('withSandbox', () => {
  it('returns the work result and always tears the sandbox down', async () => {
    const stop = vi.fn(async () => {})
    const sandbox = createSandbox({ stop })

    await expect(withSandbox(sandbox, async () => 42)).resolves.toBe(42)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('tears down the sandbox and preserves the original failure', async () => {
    const stop = vi.fn(async () => {})
    const sandbox = createSandbox({ stop })

    await expect(withSandbox(sandbox, async () => {
      throw new Error('work failed')
    })).rejects.toThrow('work failed')

    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('combines work and teardown failures when there is no handler', async () => {
    const workError = new Error('work failed')
    const teardownError = new Error('teardown failed')
    const sandbox = createSandbox({
      async stop() {
        throw teardownError
      },
    })

    const error = await withSandbox(sandbox, async () => {
      throw workError
    }).catch(caught => caught)

    expect(error).toBeInstanceOf(AggregateError)
    expect((error as AggregateError).errors).toEqual([workError, teardownError])
  })

  it('reports teardown failures without replacing the work failure', async () => {
    const onTeardownError = vi.fn()
    const teardownError = new Error('teardown failed')
    const sandbox = createSandbox({
      async stop() {
        throw teardownError
      },
    })

    await expect(withSandbox(sandbox, async () => {
      throw new Error('work failed')
    }, { onTeardownError })).rejects.toThrow('work failed')

    expect(onTeardownError).toHaveBeenCalledWith(teardownError)
  })

  it('throws a teardown failure when the work succeeded', async () => {
    const sandbox = createSandbox({
      async stop() {
        throw new Error('teardown failed')
      },
    })

    await expect(withSandbox(sandbox, async () => 'done')).rejects.toThrow('teardown failed')
  })

  it('can report a teardown failure while keeping a successful result', async () => {
    const onTeardownError = vi.fn()
    const sandbox = createSandbox({
      async stop() {
        throw new Error('teardown failed')
      },
    })

    await expect(withSandbox(sandbox, async () => 'done', { onTeardownError }))
      .resolves
      .toBe('done')
    expect(onTeardownError).toHaveBeenCalledTimes(1)
  })
})

describe('installSandboxSignalHandlers', () => {
  it('stops the sandbox and exits with the signal code', async () => {
    const stop = vi.fn(async () => {})
    const exit = vi.fn()
    const { source, emit } = createSignalSource()

    installSandboxSignalHandlers(createSandbox({ stop }), { source, exit })
    emit('SIGINT')

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(130))
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('removes its listeners when disposed', () => {
    const { source, emit, listenerCount } = createSignalSource()

    const dispose = installSandboxSignalHandlers(createSandbox(), {
      source,
      exit: vi.fn(),
    })
    expect(listenerCount()).toBe(2)

    dispose()
    expect(listenerCount()).toBe(0)

    emit('SIGTERM')
    expect(listenerCount()).toBe(0)
  })

  it('still exits when stopping fails, and only handles the first signal', async () => {
    const stopError = new Error('cannot stop')
    const stop = vi.fn(async () => {
      throw stopError
    })
    const onError = vi.fn()
    const exit = vi.fn()
    const { source, emit } = createSignalSource()

    installSandboxSignalHandlers(createSandbox({ stop }), { source, exit, onError })

    emit('SIGTERM')
    emit('SIGTERM')

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(143))
    expect(stop).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(stopError)
  })
})

describe('orphan discovery', () => {
  it('combines and de-duplicates provider listings deterministically', async () => {
    const orphans = await discoverOrphans([
      {
        provider: 'vercel',
        async listOrphans() {
          return [
            { id: 'v2', provider: 'vercel' as const },
          ]
        },
      },
      {
        provider: 'docker',
        async listOrphans() {
          return [
            { id: 'd2', provider: 'docker' as const },
            { id: 'd1', provider: 'docker' as const },
            { id: 'd1', provider: 'docker' as const },
          ]
        },
      },
    ])

    expect(orphans.map(orphan => `${orphan.provider}:${orphan.id}`)).toEqual([
      'docker:d1',
      'docker:d2',
      'vercel:v2',
    ])
  })

  it('reports which provider could not be queried', async () => {
    const error = new Error('docker is not running')

    try {
      await discoverOrphans([
        {
          provider: 'docker',
          async listOrphans() {
            throw error
          },
        },
      ])
      throw new Error('expected discoverOrphans to throw')
    }
    catch (caught) {
      expect(caught).toBeInstanceOf(SandboxOrphanDiscoveryError)
      expect((caught as SandboxOrphanDiscoveryError).provider).toBe('docker')
      expect((caught as SandboxOrphanDiscoveryError).cause).toBe(error)
    }
  })
})

describe('sandbox labels', () => {
  it('tags managed sandboxes for orphan discovery', () => {
    const labels = createSandboxLabels({
      sandboxId: 'sbx_1',
      provider: 'vercel',
      runId: 'run_1',
    })

    expect(labels).toEqual({
      [SANDBOX_LABEL_KEYS.managed]: 'true',
      [SANDBOX_LABEL_KEYS.provider]: 'vercel',
      [SANDBOX_LABEL_KEYS.sandbox]: 'sbx_1',
      [SANDBOX_LABEL_KEYS.run]: 'run_1',
    })
    expect(isManagedSandbox(labels)).toBe(true)
    expect(isManagedSandbox({})).toBe(false)
  })

  it('omits the run label when no run is associated', () => {
    const labels = createSandboxLabels({ sandboxId: 'sbx_1', provider: 'docker' })

    expect(labels).not.toHaveProperty(SANDBOX_LABEL_KEYS.run)
  })
})
