import { describe, expect, it } from 'vitest'
import { builtinProfiles } from '../../../src/profiles/builtin'
import { applyEnvironmentProfile, commandName } from '../../../src/profiles/sandbox'
import { commandResult, createFakeSandbox } from '../../helpers/fake-sandbox'

const noPnpm = builtinProfiles.find(profile => profile.id === 'node-no-pnpm')

if (!noPnpm)
  throw new Error('Expected the node-no-pnpm profile to exist.')

describe('applyEnvironmentProfile', () => {
  it('fails commands the profile declares missing without calling the sandbox', async () => {
    const sandbox = createFakeSandbox()
    const profileSandbox = applyEnvironmentProfile(sandbox, noPnpm)

    const result = await profileSandbox.exec('pnpm install')

    expect(result).toMatchObject({
      exitCode: 127,
      stderr: 'pnpm: command not found',
    })
    expect(sandbox.execCalls).toEqual([])
  })

  it('exposes the profile environment to commands', async () => {
    const sandbox = createFakeSandbox({
      exec: (command, options) => commandResult(command, {
        stdout: options?.env?.GREENHORN_PROFILE ?? '',
      }),
    })
    const profileSandbox = applyEnvironmentProfile(sandbox, noPnpm)

    const result = await profileSandbox.exec('node --version', {
      env: { EXTRA: 'yes' },
    })

    expect(result.stdout).toBe('node-no-pnpm')
    expect(sandbox.execCalls[0]?.options?.env).toEqual({
      GREENHORN_PROFILE: 'node-no-pnpm',
      GREENHORN_CAPABILITIES: 'node',
      EXTRA: 'yes',
    })
  })

  it('lets per-command environment values override profile defaults', async () => {
    const sandbox = createFakeSandbox()
    const profileSandbox = applyEnvironmentProfile(sandbox, noPnpm)

    await profileSandbox.exec('npm test', {
      env: { GREENHORN_PROFILE: 'override' },
    })

    expect(sandbox.execCalls[0]?.options?.env?.GREENHORN_PROFILE).toBe('override')
  })

  it('extracts command names from paths and leading assignments', () => {
    expect(commandName('/usr/bin/pnpm install')).toBe('pnpm')
    expect(commandName('CI=1 npm test')).toBe('npm')
    expect(commandName('  echo hi')).toBe('echo')
  })
})
