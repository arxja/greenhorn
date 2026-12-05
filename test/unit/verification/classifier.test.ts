import type { VerificationResult } from '../../../src/verification/verifier'
import { describe, expect, it } from 'vitest'
import { classifyOutcome } from '../../../src/verification/classifier'

function verification(overrides: Partial<VerificationResult> = {}): VerificationResult {
  return {
    command: 'pnpm test',
    status: 'passed',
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

describe('classifyOutcome', () => {
  it('keeps a success claim when verification passes', () => {
    expect(classifyOutcome('success', verification())).toMatchObject({
      outcome: 'success',
      inconsistent: false,
    })
  })

  it('overrides a success claim when verification fails', () => {
    expect(classifyOutcome('success', verification({
      status: 'failed',
      exitCode: 1,
    }))).toMatchObject({
      outcome: 'failed',
      inconsistent: true,
    })
  })

  it('turns a give-up into a success when verification passes', () => {
    expect(classifyOutcome('gave_up', verification())).toMatchObject({
      outcome: 'success',
      inconsistent: true,
    })
  })

  it('keeps a give-up when verification also fails', () => {
    expect(classifyOutcome('gave_up', verification({
      status: 'failed',
      exitCode: 1,
    }))).toMatchObject({
      outcome: 'gave_up',
      inconsistent: false,
    })
  })

  it('treats verification infrastructure failure as inconclusive', () => {
    expect(classifyOutcome('success', verification({
      status: 'error',
      exitCode: null,
      error: 'sandbox unavailable',
    }))).toMatchObject({
      outcome: 'inconclusive',
      inconsistent: false,
      reason: expect.stringContaining('sandbox unavailable'),
    })
  })

  it('overrides a failed claim when verification passes', () => {
    expect(classifyOutcome('failed', verification())).toMatchObject({
      outcome: 'success',
      inconsistent: true,
    })
  })

  it('keeps a failed claim when verification fails', () => {
    expect(classifyOutcome('failed', verification({
      status: 'failed',
      exitCode: 2,
    }))).toMatchObject({
      outcome: 'failed',
      inconsistent: false,
    })
  })
})
