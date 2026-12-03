  import { GreenhornError } from '../core/errors'

  export interface AgentLimits {
    maxSteps: number
    timeoutMs: number
  }

  export type LimitStopReason = 'max_steps' | 'timeout'

  export class AgentTimeoutError extends GreenhornError {
    constructor() {
      super('AGENT_TIMEOUT', 'The agent run exceeded its overall timeout.')
    }
  }

  export interface LimitTracker {
    readonly maxSteps: number
    readonly timeoutMs: number
    readonly step: number
    readonly deadline: number
    readonly signal: AbortSignal
    readonly remainingMs: number
    /** Returns why the next step may not start, or `undefined` when it can. */
    check: () => LimitStopReason | undefined
    startStep: () => void
    dispose: () => void
  }

  export interface CreateLimitTrackerOptions {
    now?: () => number
  }

  /**
   * Tracks the two limits that apply to the whole run: step count and wall-clock
   * time. The signal aborts in-flight provider and tool calls at the deadline.
   */
  export function createLimitTracker(
    limits: AgentLimits,
    options: CreateLimitTrackerOptions = {},
  ): LimitTracker {
    const now = options.now ?? Date.now
    const deadline = now() + limits.timeoutMs
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new AgentTimeoutError()), limits.timeoutMs)
    timer.unref?.()

    let step = 0

    return {
      maxSteps: limits.maxSteps,
      timeoutMs: limits.timeoutMs,
      get step() {
        return step
      },
      deadline,
      signal: controller.signal,
      get remainingMs() {
        return Math.max(0, deadline - now())
      },
      check() {
        if (now() >= deadline)
          return 'timeout'
        if (step >= limits.maxSteps)
          return 'max_steps'
        return undefined
      },
      startStep() {
        step += 1
      },
      dispose() {
        clearTimeout(timer)
      },
    }
  }

  /**
   * Rejects with `AgentTimeoutError` as soon as the run signal aborts, even if
   * the wrapped provider or tool ignores the signal.
   */
  export async function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted)
      throw new AgentTimeoutError()

    return await new Promise<T>((resolve, reject) => {
      const onAbort = (): void => reject(new AgentTimeoutError())

      signal.addEventListener('abort', onAbort, { once: true })
      promise
        .then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', onAbort))
    })
  }
