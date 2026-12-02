import { describe, expect, it } from 'vitest'
import { discoverOrphans, SANDBOX_LABEL_KEYS } from '../../../../src/sandbox/cleanup'
import { createVercelOrphanSource } from '../../../../src/sandbox/vercel/cleanup'
import { FakeVercelClient } from '../../../helpers/fake-vercel'

const credentials = {
  token: 'token_123',
  teamId: 'team_123',
  projectId: 'project_123',
}

describe('createVercelOrphanSource', () => {
  it('lists only sandboxes tagged as managed and maps them to orphans', async () => {
    const client = new FakeVercelClient({
      listings: [
        {
          name: 'sandbox-managed',
          createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
          tags: {
            [SANDBOX_LABEL_KEYS.managed]: 'true',
            [SANDBOX_LABEL_KEYS.provider]: 'vercel',
          },
        },
        {
          name: 'sandbox-unmanaged',
          createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
          tags: {
            [SANDBOX_LABEL_KEYS.managed]: 'false',
          },
        },
      ],
    })

    const source = createVercelOrphanSource({ client, credentials })
    const orphans = await discoverOrphans([source])

    expect(client.listCalls).toEqual([
      {
        key: SANDBOX_LABEL_KEYS.managed,
        value: 'true',
      },
    ])
    expect(orphans).toEqual([
      {
        id: 'sandbox-managed',
        provider: 'vercel',
        createdAt: '2026-01-02T03:04:05.000Z',
        labels: {
          [SANDBOX_LABEL_KEYS.managed]: 'true',
          [SANDBOX_LABEL_KEYS.provider]: 'vercel',
        },
      },
    ])
  })
})
