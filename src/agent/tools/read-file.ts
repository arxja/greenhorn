import type { Tool } from './types'
import { Buffer } from 'node:buffer'
import { z } from 'zod'
import { defineTool } from './types'

export const MAX_READ_FILE_BYTES = 256 * 1024

export const readFileInputSchema = z.object({
  path: z.string().min(1).describe('File path relative to the project root.'),
})

export type ReadFileInput = z.infer<typeof readFileInputSchema>

/**
 * Reads a file through the sandbox so the agent never touches the host
 * filesystem directly. Oversized files are truncated with a visible marker.
 */
export function createReadFileTool(): Tool {
  return defineTool({
    name: 'read_file',
    description: 'Read a UTF-8 text file from the project sandbox.',
    inputSchema: readFileInputSchema,
    async execute(input, context) {
      const contents = await context.sandbox.readFile(input.path)
      const buffer = Buffer.from(contents, 'utf8')

      if (buffer.byteLength <= MAX_READ_FILE_BYTES)
        return { content: contents, isError: false }

      return {
        content: `${buffer.subarray(0, MAX_READ_FILE_BYTES).toString('utf8')}\n\n[truncated at ${MAX_READ_FILE_BYTES} bytes]`,
        isError: false,
      }
    },
  })
}
