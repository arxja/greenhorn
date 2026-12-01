import { readFile } from 'node:fs/promises'

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}

/**
 * Reads a UTF-8 text file, returning `undefined` when it does not exist.
 */
export async function readTextFileIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  }
  catch (error) {
    if (isErrnoException(error) && error.code === 'ENOENT')
      return undefined
    throw error
  }
}
