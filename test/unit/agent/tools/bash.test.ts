import { describe, expect, it } from 'vitest'
import { createBashTool, formatCommandResult } from '../../../../src/agent/tools/bash'
import { commandResult, createFakeSandbox } from '../../../helpers/fake-sandbox'

describe('bash tool', () => {
  it('returns stdout, stderr, exit code, and duration', async () => {
    const sandbox = createFakeSandbox({
      exec: command => commandResult(command, {
        stdout: 'installed\n',
        stderr: 'warning\n',
        exitCode: 0,
        durationMs: 12,
      }),
    })

    const result = await createBashTool().execute({ command: 'pnpm install' }, { sandbox })

    expect(result.isError).toBe(false)
    expect(result.content).toContain('exitCode: 0')
    expect(result.content).toContain('durationMs: 12')
    expect(result.content).toContain('installed')
    expect(result.content).toContain('warning')
  })

  it('marks a non-zero exit as an error result', async () => {
    const sandbox = createFakeSandbox({
      exec: command => commandResult(command, {
        exitCode: 1,
        stderr: 'command not found',
      }),
    })

    const result = await createBashTool().execute({ command: 'pnpm install' }, { sandbox })

    expect(result.isError).toBe(true)
    expect(result.content).toContain('exitCode: 1')
    expect(result.content).toContain('command not found')
  })

  it('marks a timeout as an error result', async () => {
    const sandbox = createFakeSandbox({
      exec: command => commandResult(command, {
        exitCode: null,
        timedOut: true,
        stderr: 'killed',
      }),
    })

    const result = await createBashTool().execute({ command: 'sleep 100' }, { sandbox })

    expect(result.isError).toBe(true)
    expect(result.content).toContain('timedOut: true')
  })

  it('forwards cwd, timeout, and the abort signal', async () => {
    const controller = new AbortController()
    const sandbox = createFakeSandbox()

    await createBashTool().execute(
      { command: 'pwd', cwd: 'docs', timeoutMs: 10 },
      { sandbox, signal: controller.signal },
    )

    expect(sandbox.execCalls[0]).toEqual({
      command: 'pwd',
      options: {
        cwd: 'docs',
        timeoutMs: 10,
        signal: controller.signal,
      },
    })
  })

  it('rejects invalid input without calling the sandbox', async () => {
    const sandbox = createFakeSandbox()

    const result = await createBashTool().execute({ command: '' }, { sandbox })

    expect(result.isError).toBe(true)
    expect(result.content).toContain('Invalid input')
    expect(sandbox.execCalls).toHaveLength(0)
  })
})

describe('formatCommandResult', () => {
  it('notes truncated output streams', () => {
    const text = formatCommandResult(commandResult('cat big', {
      stdout: 'a',
      stderr: 'b',
      stdoutTruncated: true,
      stderrTruncated: true,
    }))

    expect(text).toContain('stdoutTruncated: true')
    expect(text).toContain('stderrTruncated: true')
  })
})
