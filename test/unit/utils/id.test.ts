import { describe, expect, it } from 'vitest'
import { createRunId, createSandboxId } from '../../../src/utils/id'

describe('ids', () => {
  it('creates prefixed run ids', () => {
    expect(createRunId()).toMatch(/^run_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('creates prefixed sandbox ids', () => {
    expect(createSandboxId()).toMatch(/^sbx_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it('creates unique ids', () => {
    expect(createRunId()).not.toBe(createRunId())
    expect(createSandboxId()).not.toBe(createSandboxId())
  })
})
