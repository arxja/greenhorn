import type { CommandResult } from './types'
import { Buffer } from 'node:buffer'

export const DEFAULT_COMMAND_TIMEOUT_MS = 10 * 60 * 1000
export const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024

export type CommandOutcome = 'success' | 'failed' | 'timed_out'

export interface CappedOutput {
  text: string
  truncated: boolean
  originalBytes: number
}

/**
 * Caps a decoded output stream by byte length. Truncation is reported so the
 * caller can surface it instead of silently hiding output.
 */
export function capOutput(text: string, maxBytes = DEFAULT_MAX_OUTPUT_BYTES): CappedOutput {
  const buffer = Buffer.from(text, 'utf8')

  if (buffer.byteLength <= maxBytes)
    return { text, truncated: false, originalBytes: buffer.byteLength }

  return {
    text: buffer.subarray(0, maxBytes).toString('utf8'),
    truncated: true,
    originalBytes: buffer.byteLength,
  }
}

/**
 * Classifies a command result so timeouts are never confused with ordinary
 * non-zero exits.
 */
export function classifyCommandResult(result: Pick<CommandResult, 'exitCode' | 'timedOut'>): CommandOutcome {
  if (result.timedOut)
    return 'timed_out'
  return result.exitCode === 0
    ? 'success'
    : 'failed'
}

export function isTimedOut(result: Pick<CommandResult, 'timedOut'>): boolean {
  return result.timedOut
}
