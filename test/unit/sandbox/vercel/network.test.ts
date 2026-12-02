import { describe, expect, it } from 'vitest'
import { toVercelNetworkPolicy, VERCEL_NETWORK_MODES } from '../../../../src/sandbox/vercel/network'

describe('toVercelNetworkPolicy', () => {
  it('maps provider-neutral modes onto the SDK policy names', () => {
    expect(toVercelNetworkPolicy({ mode: 'none' })).toBe('deny-all')
    expect(toVercelNetworkPolicy({ mode: 'all' })).toBe('allow-all')
  })

  it('turns an allowlist into a custom policy', () => {
    expect(toVercelNetworkPolicy({
      mode: 'allowlist',
      domains: [
        'registry.npmjs.org',
        ' github.com ',
        'registry.npmjs.org',
        '',
      ],
    })).toEqual({
      allow: ['registry.npmjs.org', 'github.com'],
    })
  })

  it('advertises every policy the hosted firewall can enforce', () => {
    expect(VERCEL_NETWORK_MODES).toEqual(['none', 'all', 'allowlist'])
  })
})
