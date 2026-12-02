import type { CopyReport, SkippedPath } from './types'
import { lstat, readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { SandboxCopyError } from './errors'

/**
 * This is a deny-list style filter that excludes files and directories
 * Trade-offs
 * - Denylist is inherently incomplete: new secret file names can slip through.
 * - The safer long-term direction is an allowlist (e.g. only copy docs and explicitly approved files), or a .greenhornignore/.gitignore-style policy.
 */

/**
 * Directory names that are never useful inside a sandbox and can be huge.
 */
const EXCLUDED_DIRECTORY_NAMES = new Set(['node_modules', '.git'])

/**
 * Files that must never leave the host, regardless of where they appear.
 */
const EXCLUDED_FILE_NAMES = new Set(['.npmrc'])

const EXCLUDED_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env(\..*)?$/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)$/i,
  /\.(?:pem|key|p12|pfx|keystore|jks|ppk)$/i,
]

export interface ProjectFile {
  /** Path relative to the copy root, always using POSIX separators. */
  path: string
  absolutePath: string
  bytes: number
  /** Permission bits of the source file. */
  mode: number
}

export interface FilteredProject {
  /** Source directory. For a single-file source this is its parent directory. */
  root: string
  files: readonly ProjectFile[]
  skipped: readonly SkippedPath[]
}

function isExcluded(name: string): boolean {
  return EXCLUDED_DIRECTORY_NAMES.has(name)
    || EXCLUDED_FILE_NAMES.has(name)
    || EXCLUDED_FILE_PATTERNS.some(pattern => pattern.test(name))
}

function toPosixPath(path: string): string {
  return path.split(sep).join('/')
}

function compareByPath(a: { path: string }, b: { path: string }): number {
  if (a.path === b.path)
    return 0
  return a.path < b.path
    ? -1
    : 1
}

async function walkDirectory(
  root: string,
  directory: string,
  files: ProjectFile[],
  skipped: SkippedPath[],
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true })

  for (const entry of entries) {
    const absolutePath = join(directory, entry.name)
    const path = toPosixPath(relative(root, absolutePath))

    if (isExcluded(entry.name)) {
      skipped.push({ path, reason: 'excluded' })
      continue
    }

    // Never follow links: a link inside the project could point at host
    // secrets outside the selected source tree.
    if (entry.isSymbolicLink()) {
      skipped.push({ path, reason: 'symlink' })
      continue
    }

    if (entry.isDirectory()) {
      await walkDirectory(root, absolutePath, files, skipped)
      continue
    }

    if (!entry.isFile()) {
      skipped.push({ path, reason: 'unsupported' })
      continue
    }

    const info = await lstat(absolutePath)
    files.push({
      path,
      absolutePath,
      bytes: info.size,
      mode: info.mode & 0o777,
    })
  }
}

/**
 * Walks a local file or directory and returns the entries that are safe to
 * copy into a sandbox. Excluded directories are reported once, not walked.
 */
export async function filterProject(source: string): Promise<FilteredProject> {
  const absoluteSource = resolve(source)
  const info = await stat(absoluteSource)
  const skipped: SkippedPath[] = []

  if (info.isFile()) {
    const name = basename(absoluteSource)

    if (isExcluded(name)) {
      return {
        root: dirname(absoluteSource),
        files: [],
        skipped: [
          { path: name, reason: 'excluded' },
        ],
      }
    }

    return {
      root: dirname(absoluteSource),
      files: [
        {
          path: name,
          absolutePath: absoluteSource,
          bytes: info.size,
          mode: info.mode & 0o777,
        },
      ],
      skipped,
    }
  }

  if (!info.isDirectory()) {
    throw new SandboxCopyError(source, {
      cause: new Error('source must be a file or directory'),
    })
  }

  const files: ProjectFile[] = []
  await walkDirectory(absoluteSource, absoluteSource, files, skipped)

  files.sort(compareByPath)
  skipped.sort(compareByPath)

  return {
    root: absoluteSource,
    files,
    skipped,
  }
}

export interface CopyEntry {
  /** Path relative to the destination directory, using POSIX separators. */
  path: string
  contents: Uint8Array
  mode: number
}

/**
 * Provider-specific adapter that performs the actual transfer.
 */
export interface CopyTarget {
  write: (files: readonly CopyEntry[]) => Promise<void>
}

/**
 * Filters a local file or directory, reads the included files, and hands them
 * to a provider-specific target in one batch.
 */
export async function copyProject(
  source: string,
  destination: string,
  target: CopyTarget,
): Promise<CopyReport> {
  const filtered = await filterProject(source)
  const entries: CopyEntry[] = []
  let bytesCopied = 0

  for (const file of filtered.files) {
    let contents: Uint8Array
    try {
      contents = await readFile(file.absolutePath)
    }
    catch (error) {
      throw new SandboxCopyError(source, { cause: error })
    }

    entries.push({
      path: file.path,
      contents,
      mode: file.mode,
    })
    bytesCopied += contents.byteLength
  }

  try {
    await target.write(entries)
  }
  catch (error) {
    throw new SandboxCopyError(source, { cause: error })
  }

  return {
    source,
    destination,
    copied: entries.map(entry => entry.path),
    skipped: filtered.skipped,
    bytesCopied,
  }
}
