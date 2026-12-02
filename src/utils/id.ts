import { randomUUID } from 'node:crypto'

/**
 * Stable prefixes make ids easy to recognize in logs and traces.
 */
export function createRunId(): string {
  return `run_${randomUUID()}`
}

export function createSandboxId(): string {
  return `sbx_${randomUUID()}`
}
