import type { CommandResult, ExecOptions, Sandbox } from '../../src/sandbox/types'

export interface FakeSandboxOptions {
  exec?: (command: string, options?: ExecOptions) => CommandResult | Promise<CommandResult>
  readFile?: (path: string) => string | Promise<string>
}

export interface FakeSandbox extends Sandbox {
  readonly execCalls: { command: string, options?: ExecOptions }[]
  readonly readCalls: string[]
  readonly stopCalls: number
}

export function commandResult(
  command: string,
  overrides: Partial<CommandResult> = {},
): CommandResult {
  return {
    command,
    exitCode: 0,
    stdout: '',
    stderr: '',
    durationMs: 1,
    timedOut: false,
    stdoutTruncated: false,
    stderrTruncated: false,
    ...overrides,
  }
}

export function createFakeSandbox(options: FakeSandboxOptions = {}): FakeSandbox {
  const execCalls: { command: string, options?: ExecOptions }[] = []
  const readCalls: string[] = []
  let stopCalls = 0

  return {
    id: 'sbx_test',
    provider: 'docker',
    get execCalls() {
      return execCalls
    },
    get readCalls() {
      return readCalls
    },
    get stopCalls() {
      return stopCalls
    },
    async exec(command, execOptions) {
      execCalls.push({ command, options: execOptions })
      if (!options.exec)
        return commandResult(command)
      return options.exec(command, execOptions)
    },
    async copyIn() {
      throw new Error('copyIn is not used in this test')
    },
    async readFile(path) {
      readCalls.push(path)
      if (!options.readFile)
        throw new Error(`No fake file at "${path}".`)
      return options.readFile(path)
    },
    async stop() {
      stopCalls += 1
    },
  }
}
