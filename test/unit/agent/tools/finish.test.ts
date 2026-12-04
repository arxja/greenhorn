import { describe, expect, it } from 'vitest'
import { createFinishTool } from '../../../../src/agent/tools/finish'
import { createFakeSandbox } from '../../../helpers/fake-sandbox'

describe('finish tool', () => {
  it('returns the agent claim', async () => {
    const result = await createFinishTool().execute(
      { outcome: 'success', summary: 'tests pass' },
      {
        sandbox: createFakeSandbox(),
      },
    )

    expect(result.isError).toBe(false)
    expect(result.finish).toEqual({
      outcome: 'success',
      summary: 'tests pass',
    })
  })

  it('allows the agent to give up', async () => {
    const result = await createFinishTool().execute(
      { outcome: 'gave_up', summary: 'missing credentials' },
      {
        sandbox: createFakeSandbox(),
      },
    )

    expect(result.finish).toEqual({
      outcome: 'gave_up',
      summary: 'missing credentials',
    })
  })

  it('rejects an unknown outcome', async () => {
    const result = await createFinishTool().execute(
      { outcome: 'failed', summary: 'nope' },
      {
        sandbox: createFakeSandbox(),
      },
    )

    expect(result.isError).toBe(true)
    expect(result.content).toContain('Invalid input')
    expect(result.finish).toBeUndefined()
  })
})
