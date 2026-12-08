import type { CommandResult, ExecOptions, Sandbox } from '../sandbox/types'
import type { EnvironmentProfile } from './types'

/**
 * Returns the command name without leading environment assignments or an
 * absolute path, so `PATH=... /usr/bin/pnpm` is still recognized as `pnpm`.
 */
export function commandName(command: string): string {
  const match = /^\s*(?:[A-Z_]\w*=\S+\s+)*(\S+)/i.exec(command)
  const token = match?.[1] ?? ''
  return token.split('/').pop() ?? token
}

function missingCommandResult(command: string, name: string): CommandResult {
  return {
    command,
    exitCode: 127,
    stdout: '',
    stderr: `${name}: command not found`,
    durationMs: 0,
    timedOut: false,
    stdoutTruncated: false,
    stderrTruncated: false,
  }
}

/**
 * Applies an environment profile to a sandbox. Commands the profile declares
 * missing fail deterministically with exit code 127, and the profile's
 * environment variables are exposed to every command.
 */
export function applyEnvironmentProfile(
  sandbox: Sandbox,
  profile: EnvironmentProfile,
): Sandbox {
  const missing = new Set(profile.missingCommands)

  return {
    id: sandbox.id,
    provider: sandbox.provider,
    async exec(command: string, options: ExecOptions = {}): Promise<CommandResult> {
      const name = commandName(command)
      if (missing.has(name))
        return missingCommandResult(command, name)

      return sandbox.exec(command, {
        ...options,
        env: {
          ...profile.env,
          ...options.env,
        },
      })
    },
    copyIn: (source, destination) => sandbox.copyIn(source, destination),
    readFile: path => sandbox.readFile(path),
    stop: () => sandbox.stop(),
  }
}
