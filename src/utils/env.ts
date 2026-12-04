import { resolve } from 'node:path'
import { readTextFileIfExists } from './fs'

const ENV_LOCAL_FILE = '.env.local'

/**
 * Loads the small subset of dotenv syntax that local tooling writes. Values
 * never modify `process.env`; callers decide how to merge them.
 */
export function parseEnvFile(contents: string): Record<string, string> {
  const values: Record<string, string> = {}

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#'))
      continue

    const normalized = trimmed.replace(/^export\s+/i, '')
    const separator = normalized.indexOf('=')
    if (separator <= 0)
      continue

    const key = normalized.slice(0, separator).trim()
    if (!/^[A-Z_]\w*$/i.test(key))
      continue

    let value = normalized.slice(separator + 1).trim()

    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith('\'') && value.endsWith('\''))
    ) {
      value = value.slice(1, -1)
    }

    values[key] = value
  }

  return values
}

export async function loadEnvLocal(cwd: string): Promise<Record<string, string>> {
  const contents = await readTextFileIfExists(resolve(cwd, ENV_LOCAL_FILE))
  return contents === undefined
    ? {}
    : parseEnvFile(contents)
}
