import type { CopyReport } from '../types'
import type { VercelFileWrite, VercelSandboxHandle } from './client'
import { posix } from 'node:path'
import { copyProject } from '../filter'

/**
 * `writeFiles` accepts an array, so several small files share one request
 * instead of paying the round-trip cost per file.
 */
export const VERCEL_COPY_BATCH_SIZE = 64

function remotePath(destination: string, relativePath: string): string {
  const normalized = posix.normalize(destination)
  return normalized === '.'
    ? relativePath
    : posix.join(normalized, relativePath)
}

async function writeBatches(
  sandbox: VercelSandboxHandle,
  files: readonly VercelFileWrite[],
): Promise<void> {
  for (let index = 0; index < files.length; index += VERCEL_COPY_BATCH_SIZE) {
    await sandbox.writeFiles(files.slice(index, index + VERCEL_COPY_BATCH_SIZE))
  }
}

/**
 * Copies a filtered local file or directory into a Vercel sandbox. Paths are
 * resolved relative to `destination`, so writing to the default workspace does
 * not depend on the SDK's current-directory behavior.
 */
export async function copyIntoVercelSandbox(
  sandbox: VercelSandboxHandle,
  source: string,
  destination: string,
): Promise<CopyReport> {
  return copyProject(source, destination, {
    async write(entries) {
      await writeBatches(sandbox, entries.map(entry => ({
        path: remotePath(destination, entry.path),
        content: entry.contents,
        mode: entry.mode,
      })))
    },
  })
}
