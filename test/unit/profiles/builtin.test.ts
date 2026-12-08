import { describe, expect, it } from 'vitest'
import { builtinProfiles, resolveBuiltinProfile } from '../../../src/profiles/builtin'

describe('builtin environment profiles', () => {
  it('includes the default Node+pnpm profile', () => {
    expect(resolveBuiltinProfile('node-pnpm')).toMatchObject({
      id: 'node-pnpm',
      availableCommands: expect.arrayContaining(['node', 'pnpm']),
    })
  })

  it('includes a profile where pnpm is intentionally missing', () => {
    const profile = resolveBuiltinProfile('node-no-pnpm')
    expect(profile).toBeDefined()
    expect(profile?.missingCommands).toContain('pnpm')
    expect(profile?.availableCommands).toContain('node')
  })

  it('has unique profile ids', () => {
    const ids = builtinProfiles.map(profile => profile.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
