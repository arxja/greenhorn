import { describe, expect, it } from 'vitest'
import {
  capOutput,
  classifyCommandResult,
  DEFAULT_MAX_OUTPUT_BYTES,
  isTimedOut,
} from '../../../src/sandbox/limits'

describe('capOutput', () => {
  it('leaves small output untouched', () => {
    expect(capOutput('hello', 10)).toEqual({
      text: 'hello',
      truncated: false,
      originalBytes: 5,
    })
  })

  it('caps output at the configured byte length', () => {
    expect(capOutput('hello world', 5)).toEqual({
      text: 'hello',
      truncated: true,
      originalBytes: 11,
    })
  })

  it('has a sensible default cap', () => {
    const result = capOutput('hello')

    expect(result.truncated).toBe(false)
    expect(result.originalBytes).toBe(5)
    expect(DEFAULT_MAX_OUTPUT_BYTES).toBeGreaterThan(0)
  })
})

describe('classifyCommandResult', () => {
  it('distinguishes success, failure, and timeouts', () => {
    expect(classifyCommandResult({ exitCode: 0, timedOut: false })).toBe('success')
    expect(classifyCommandResult({ exitCode: 1, timedOut: false })).toBe('failed')
    expect(classifyCommandResult({ exitCode: null, timedOut: true })).toBe('timed_out')
    expect(classifyCommandResult({ exitCode: 0, timedOut: true })).toBe('timed_out')
  })

  it('exposes the timeout flag', () => {
    expect(isTimedOut({ timedOut: true })).toBe(true)
    expect(isTimedOut({ timedOut: false })).toBe(false)
  })
})
