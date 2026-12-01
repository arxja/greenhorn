import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseRunArgs } from '../../../src/cli/options/parse-run-args'
import { CONFIG_FILE_NAME, DEFAULT_CONFIG } from '../../../src/core/config'
import { RunSpecError } from '../../../src/core/errors'
import { withTempDir } from '../../helpers/temp-dir'

describe('parseRunArgs', () => {
  it('builds a run spec from CLI options and defaults', async () => {
    await withTempDir(async (dir) => {
      await expect(parseRunArgs([
        '--goal',
        'set up the project',
        '--verify',
        'pnpm test',
      ], { cwd: dir })).resolves.toEqual({
        goal: 'set up the project',
        docsPath: DEFAULT_CONFIG.docsPath,
        verifyCommand: 'pnpm test',
        maxSteps: DEFAULT_CONFIG.maxSteps,
        timeoutMs: DEFAULT_CONFIG.timeoutMs,
        maxCostUsd: DEFAULT_CONFIG.maxCostUsd,
      })
    })
  })

  it('converts numeric options to numbers', async () => {
    await withTempDir(async (dir) => {
      const spec = await parseRunArgs([
        '--goal',
        'set up',
        '--verify',
        'pnpm test',
        '--max-steps',
        '5',
        '--timeout-ms',
        '120000',
        '--max-cost-usd',
        '0.75',
      ], { cwd: dir })

      expect(spec).toMatchObject({
        maxSteps: 5,
        timeoutMs: 120_000,
        maxCostUsd: 0.75,
      })
    })
  })

  it('supports short aliases for goal and docs', async () => {
    await withTempDir(async (dir) => {
      const spec = await parseRunArgs([
        '-g',
        'set up',
        '-d',
        'docs/setup.md',
        '--verify',
        'pnpm test',
      ], { cwd: dir })

      expect(spec.goal).toBe('set up')
      expect(spec.docsPath).toBe('docs/setup.md')
    })
  })

  it('uses config values when CLI options are omitted', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), JSON.stringify({
        docsPath: 'docs/README.md',
        verifyCommand: 'pnpm verify',
        maxSteps: 7,
      }))

      const spec = await parseRunArgs(['--goal', 'set up'], { cwd: dir })

      expect(spec).toMatchObject({
        docsPath: 'docs/README.md',
        verifyCommand: 'pnpm verify',
        maxSteps: 7,
      })
    })
  })

  it('lets CLI options override config values', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), JSON.stringify({
        verifyCommand: 'pnpm verify',
        maxSteps: 7,
      }))

      const spec = await parseRunArgs([
        '--goal',
        'set up',
        '--verify',
        'pnpm test',
        '--max-steps',
        '3',
      ], { cwd: dir })

      expect(spec.verifyCommand).toBe('pnpm test')
      expect(spec.maxSteps).toBe(3)
    })
  })

  it('rejects a missing verification command', async () => {
    await withTempDir(async (dir) => {
      await expect(parseRunArgs(['--goal', 'set up'], { cwd: dir }))
        .rejects
        .toBeInstanceOf(RunSpecError)
    })
  })

  it('rejects non-numeric and empty limits', async () => {
    await withTempDir(async (dir) => {
      await expect(parseRunArgs([
        '--goal',
        'set up',
        '--verify',
        'pnpm test',
        '--max-steps',
        'many',
      ], { cwd: dir })).rejects.toBeInstanceOf(RunSpecError)

      await expect(parseRunArgs([
        '--goal',
        'set up',
        '--verify',
        'pnpm test',
        '--max-cost-usd',
        '',
      ], { cwd: dir })).rejects.toBeInstanceOf(RunSpecError)
    })
  })
})
