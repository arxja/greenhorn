import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONFIG_FILE_NAME, DEFAULT_CONFIG, loadConfig } from '../../../src/core/config'
import { ConfigError } from '../../../src/core/errors'
import { withTempDir } from '../../helpers/temp-dir'

describe('loadConfig', () => {
  it('falls back to sensible defaults when no config file exists', async () => {
    await withTempDir(async (dir) => {
      await expect(loadConfig(dir)).resolves.toEqual(DEFAULT_CONFIG)
    })
  })

  it('merges a partial config over the defaults', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), JSON.stringify({ maxSteps: 7, verifyCommand: 'pnpm verify' }))

      await expect(loadConfig(dir)).resolves.toEqual({
        ...DEFAULT_CONFIG,
        maxSteps: 7,
        verifyCommand: 'pnpm verify',
      })
    })
  })

  it('rejects malformed JSON', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), '{ nope')

      try {
        await loadConfig(dir)
        throw new Error('expected loadConfig to throw')
      }
      catch (error) {
        expect(error).toBeInstanceOf(ConfigError)
        expect((error as ConfigError).filePath).toBe(join(dir, CONFIG_FILE_NAME))
      }
    })
  })

  it('rejects invalid limit values', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), JSON.stringify({ maxSteps: 0, timeoutMs: 250 }))

      try {
        await loadConfig(dir)
        throw new Error('expected loadConfig to throw')
      }
      catch (error) {
        expect(error).toBeInstanceOf(ConfigError)
        expect((error as ConfigError).issues[0]?.path).toBe('maxSteps')
      }
    })
  })
})
