import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runCommand } from 'citty'
import { describe, expect, it, vi } from 'vitest'
import { mainCommand } from '../../src/cli'
import { CONFIG_FILE_NAME } from '../../src/core/config'
import { withTempDir } from '../helpers/temp-dir'

interface CapturedOutput {
  stdout: string[]
  stderr: string[]
}

function captureProcessOutput(): { output: CapturedOutput, restore: () => void } {
  const output: CapturedOutput = { stdout: [], stderr: [] }

  const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
    output.stdout.push(String(chunk))
    return true
  }) as typeof process.stdout.write)

  const stderrSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    output.stderr.push(args.map(String).join(' '))
  })

  return {
    output,
    restore() {
      stdoutSpy.mockRestore()
      stderrSpy.mockRestore()
    },
  }
}

/**
 * Runs the real citty command tree in an isolated working directory.
 */
async function runInTempDir(
  rawArgs: string[],
  setup?: (dir: string) => Promise<void>,
): Promise<CapturedOutput & { exitCode: number | undefined }> {
  return withTempDir(async (dir) => {
    if (setup)
      await setup(dir)

    const originalCwd = process.cwd()
    const originalExitCode = process.exitCode
    process.exitCode = undefined
    process.chdir(dir)

    const { output, restore } = captureProcessOutput()

    try {
      await runCommand(mainCommand, { rawArgs })
      return { ...output, exitCode: process.exitCode }
    }
    finally {
      restore()
      process.exitCode = originalExitCode
      process.chdir(originalCwd)
    }
  })
}

describe('greenhorn run', () => {
  it('prints the validated run configuration as JSON', async () => {
    const result = await runInTempDir([
      'run',
      '--goal',
      'set up the project',
      '--docs',
      'docs/README.md',
      '--verify',
      'pnpm test',
      '--max-steps',
      '5',
      '--dry-run',
    ])

    expect(result.exitCode).toBeUndefined()
    expect(result.stderr).toEqual([])
    const parsed = JSON.parse(result.stdout.join(''))
    expect(parsed.spec).toEqual({
      goal: 'set up the project',
      docsPath: 'docs/README.md',
      verifyCommand: 'pnpm test',
      maxSteps: 5,
      timeoutMs: 10 * 60 * 1000,
      maxCostUsd: 2,
    })
    expect(parsed.runner).toMatchObject({
      sandbox: 'docker',
      network: { mode: 'none' },
      analyze: true,
      dryRun: true,
    })
  })

  it('uses values from greenhorn.config.json', async () => {
    const result = await runInTempDir(['run', '--goal', 'set up', '--dry-run'], async (dir) => {
      await writeFile(join(dir, CONFIG_FILE_NAME), JSON.stringify({
        verifyCommand: 'pnpm verify',
        maxSteps: 4,
      }))
    })

    expect(result.exitCode).toBeUndefined()
    expect(JSON.parse(result.stdout.join('')).spec).toMatchObject({
      verifyCommand: 'pnpm verify',
      maxSteps: 4,
    })
  })

  it('resolves sandbox, network, and source options', async () => {
    const result = await runInTempDir([
      'run',
      '--goal',
      'set up',
      '--verify',
      'npm test',
      '--sandbox',
      'vercel',
      '--network',
      'registry.npmjs.org,github.com',
      '--source',
      'project',
      '--out',
      'out',
      '--dry-run',
    ])

    expect(result.exitCode).toBeUndefined()
    expect(JSON.parse(result.stdout.join('')).runner).toMatchObject({
      sandbox: 'vercel',
      network: {
        mode: 'allowlist',
        domains: ['registry.npmjs.org', 'github.com'],
      },
      analyze: true,
      dryRun: true,
    })
  })

  it('rejects an incomplete run specification with a non-zero exit code', async () => {
    const result = await runInTempDir(['run', '--goal', 'set up'])

    expect(result.exitCode).toBe(1)
    expect(result.stdout).toEqual([])
    expect(result.stderr.join('\n')).toContain('Invalid run specification')
    expect(result.stderr.join('\n')).toContain('verifyCommand')
  })
})
