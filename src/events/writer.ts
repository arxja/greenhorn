import type { TraceEvent } from './schema'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { parseTraceEvent } from './schema'

export interface TraceWriterOptions {
  /**
   * Append to an existing file instead of replacing it on the first flush.
   * Defaults to false so each run starts with a fresh trace.
   */
  append?: boolean
}

/**
 * Buffered JSONL trace writer. The agent loop records events synchronously, so
 * writes are queued and flushed explicitly instead of blocking on disk I/O.
 */
export interface TraceWriter {
  readonly filePath: string
  /** Validates and queues one event for persistence. */
  write: (event: TraceEvent) => void
  flush: () => Promise<void>
  close: () => Promise<void>
}

export function createTraceWriter(
  filePath: string,
  options: TraceWriterOptions = {},
): TraceWriter {
  let pending: string[] = []
  let writes: Promise<void> = Promise.resolve()
  let writtenOnce = false
  let closed = false

  const flush = async (): Promise<void> => {
    if (pending.length === 0)
      return

    const payload = `${pending.join('\n')}\n`
    pending = []

    const append = options.append === true || writtenOnce
    writtenOnce = true

    writes = writes.then(async () => {
      await mkdir(dirname(filePath), { recursive: true })
      if (append)
        await appendFile(filePath, payload, 'utf8')
      else
        await writeFile(filePath, payload, 'utf8')
    })

    await writes
  }

  return {
    filePath,
    write(event) {
      if (closed)
        throw new Error('Cannot write to a closed trace writer.')
      pending.push(JSON.stringify(parseTraceEvent(event)))
    },
    flush,
    async close() {
      if (closed)
        return
      closed = true
      await flush()
    },
  }
}
