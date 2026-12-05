import type { ExecOptions, Sandbox } from '../sandbox/types'
import { errorMessage } from '../core/errors'

export type VerificationStatus = 'passed' | 'failed' | 'error'

/**
 * The independent result of running the user's verification command. A failed
 * command is still a usable verification result; only `error` means the
 * sandbox could not run the command at all.
 */
export interface VerificationResult {
  command: string
  status: VerificationStatus
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  stdoutTruncated: boolean
  stderrTruncated: boolean
  error?: string
}

export type VerificationOptions = ExecOptions

/**
 * Runs the user-supplied verification command in the sandbox. A non-zero exit
 * or timeout is a failed verification, not a sandbox error; only a thrown
 * sandbox error is an infrastructure failure that makes the run inconclusive.
 */
export async function runVerification(
  sandbox: Sandbox,
  command: string,
  options: VerificationOptions = {},
): Promise<VerificationResult> {
  try {
    const result = await sandbox.exec(command, options)

    return {
      command,
      status: result.timedOut || result.exitCode !== 0
        ? 'failed'
        : 'passed',
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      stdoutTruncated: result.stdoutTruncated,
      stderrTruncated: result.stderrTruncated,
    }
  }
  catch (error) {
    return {
      command,
      status: 'error',
      exitCode: null,
      stdout: '',
      stderr: '',
      durationMs: 0,
      timedOut: false,
      stdoutTruncated: false,
      stderrTruncated: false,
      error: errorMessage(error),
    }
  }
}
