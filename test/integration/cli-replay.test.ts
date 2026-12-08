import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCommand } from 'citty'
import { describe, expect, it, vi } from 'vitest'
import { mainCommand } from '../../src/cli'
import { withTempDir } from '../helpers/temp-dir'

const sampleTrace = fileURLToPath(new URL('../fixtures/traces/sample-trace.jsonl', import.meta.url))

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

async function copySampleTrace(directory: string): Promise<string> {
  const tracePath = join(directory, 'trace.jsonl')
  await writeFile(tracePath, await readFile(sampleTrace, 'utf8'))
  return tracePath
}

describe('greenhorn replay', () => {
  it('prints a JSON replay summary for a recorded trace', async () => {
    await withTempDir(async (dir) => {
      const tracePath = await copySampleTrace(dir)

      const originalExitCode = process.exitCode
      process.exitCode = undefined
      const { output, restore } = captureProcessOutput()

      try {
        await runCommand(mainCommand, {
          rawArgs: ['replay', tracePath, '--json'],
        })

        expect(process.exitCode).toBeUndefined()
        expect(output.stderr).toEqual([])
        expect(JSON.parse(output.stdout.join(''))).toMatchObject({
          runId: 'run_fixture',
          recordedOutcome: 'failed',
          recomputedOutcome: 'gave_up',
          findings: expect.any(Number),
        })
      }
      finally {
        restore()
        process.exitCode = originalExitCode
      }
    })
  })

  it('writes regenerated reports when --out is provided', async () => {
    await withTempDir(async (dir) => {
      const tracePath = await copySampleTrace(dir)
      const outDir = join(dir, 'reports')

      const originalExitCode = process.exitCode
      process.exitCode = undefined
      const { restore } = captureProcessOutput()

      try {
        await runCommand(mainCommand, {
          rawArgs: [
            'replay',
            tracePath,
            '--out',
            outDir,
            '--format',
            'md',
          ],
        })

        expect(process.exitCode).toBeUndefined()
        const report = await stat(join(outDir, 'run_fixture.md'))
        expect(report.isFile()).toBe(true)
      }
      finally {
        restore()
        process.exitCode = originalExitCode
      }
    })
  })
})
