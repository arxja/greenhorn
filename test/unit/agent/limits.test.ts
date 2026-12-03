import { describe, expect, it } from 'vitest'
import { AgentTimeoutError, createLimitTracker, withAbort } from '../../../src/agent/limits'

describe('createLimitTracker', () => {
  it('enforces the step limit', () => {
    const tracker = createLimitTracker({ maxSteps: 2, timeoutMs: 10_000 }, {
      now: () => 0,
    })

    expect(tracker.check()).toBeUndefined()
    tracker.startStep()
    expect(tracker.check()).toBeUndefined()
    tracker.startStep()
    expect(tracker.check()).toBe('max_steps')

    tracker.dispose()
  })

  it('enforces the wall-clock timeout and reports remaining time', () => {
    let now = 100
    const tracker = createLimitTracker({ maxSteps: 10, timeoutMs: 100 }, {
      now: () => now,
    })

    expect(tracker.remainingMs).toBe(100)
    now = 150
    expect(tracker.remainingMs).toBe(50)
    now = 250
    expect(tracker.remainingMs).toBe(0)
    expect(tracker.check()).toBe('timeout')

    tracker.dispose()
  })

  it('reports timeout before the step limit when both are exhausted', () => {
    let now = 0
    const tracker = createLimitTracker({ maxSteps: 1, timeoutMs: 10 }, {
      now: () => now,
    })

    tracker.startStep() 
    now = 10

    expect(tracker.check()).toBe('timeout')
    tracker.dispose()
  })
})

describe('withAbort', () => {
  it('resolves the wrapped promise when it finishes first', async () => {
    const controller = new AbortController()

    await expect(withAbort(Promise.resolve(42), controller.signal)).resolves.toBe(42)
  })

  it('rejects with AgentTimeoutError when the signal aborts', async () => {
    const controller = new AbortController()
    const never = new Promise<string>(() => {})
    const result = withAbort(never, controller.signal)

    controller.abort()

    await expect(result).rejects.toBeInstanceOf(AgentTimeoutError)
  })

  it('rejects immediately when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(withAbort(Promise.resolve(1), controller.signal))
      .rejects
      .toBeInstanceOf(AgentTimeoutError)
  })
})
