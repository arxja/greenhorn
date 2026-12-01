import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Runs `fn` with a fresh temporary directory that is always removed afterwards.
 */
export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'greenhorn-test-'))
  try {
    return await fn(dir)
  }
  finally {
    await rm(dir, { recursive: true, force: true })
  }
}
