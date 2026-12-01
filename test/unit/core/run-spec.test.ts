import { describe, expect, it } from 'vitest'
import { RunSpecError } from '../../../src/core/errors'
import { parseRunSpec } from '../../../src/core/run-spec'

const validSpec = {
  goal: '  set up the project  ',
  docsPath: ' ./README.md ',
  verifyCommand: ' pnpm test ',
  maxSteps: 10,
  timeoutMs: 60_000,
  maxCostUsd: 1.5,
}

describe('parseRunSpec', () => {
  it('returns a normalized run specification', () => {
    expect(parseRunSpec(validSpec)).toEqual({
      goal: 'set up the project',
      docsPath: './README.md',
      verifyCommand: 'pnpm test',
      maxSteps: 10,
      timeoutMs: 60_000,
      maxCostUsd: 1.5,
    })
  })

  it('reports a missing verification command', () => {
    expect(() => parseRunSpec({ ...validSpec, verifyCommand: '' }))
      .toThrowError(RunSpecError)
  })

  it('reports every invalid limit with its field path', () => {
    try {
      parseRunSpec({
        ...validSpec,
        maxSteps: 0,
        timeoutMs: 1.5,
        maxCostUsd: Number.NaN,
      })
      throw new Error('expected parseRunSpec to throw')
    }
    catch (error) {
      expect(error).toBeInstanceOf(RunSpecError)
      const paths = (error as RunSpecError).issues.map(issue => issue.path)
      expect(paths).toEqual(['maxSteps', 'timeoutMs', 'maxCostUsd'])
    }
  })

  it('rejects a non-object input', () => {
    expect(() => parseRunSpec(null)).toThrowError(RunSpecError)
  })
})
