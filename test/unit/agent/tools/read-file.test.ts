import { describe, expect, it } from 'vitest'
import { createReadFileTool, MAX_READ_FILE_BYTES } from '../../../../src/agent/tools/read-file'
import { ToolRegistry } from '../../../../src/agent/tools/registry'
import { createFakeSandbox } from '../../../helpers/fake-sandbox'

describe('read_file tool', () => {
  it('reads a file through the sandbox', async () => {
    const sandbox = createFakeSandbox({
      readFile: () => '# project\n',
    })

    const result = await createReadFileTool().execute({ path: 'README.md' }, { sandbox })

    expect(result).toEqual({ content: '# project\n', isError: false })
    expect(sandbox.readCalls).toEqual(['README.md'])
  })

  it('truncates a large file with a visible marker', async () => {
    const sandbox = createFakeSandbox({
      readFile: () => 'a'.repeat(MAX_READ_FILE_BYTES + 10),
    })

    const result = await createReadFileTool().execute({ path: 'big.txt' }, { sandbox })

    expect(result.isError).toBe(false)
    expect(result.content).toContain(`[truncated at ${MAX_READ_FILE_BYTES} bytes]`)
    expect(result.content.length).toBeLessThan(MAX_READ_FILE_BYTES + 100)
  })

  it('rejects an empty path', async () => {
    const sandbox = createFakeSandbox()

    const result = await createReadFileTool().execute({ path: '' }, { sandbox })

    expect(result.isError).toBe(true)
    expect(result.content).toContain('Invalid input')
    expect(sandbox.readCalls).toHaveLength(0)
  })

  it('turns a sandbox read failure into an error result through the registry', async () => {
    const registry = new ToolRegistry([
      createReadFileTool(),
    ])

    const result = await registry.execute(
      {
        id: 'call_1',
        name: 'read_file',
        input: { path: 'missing.txt' },
      },
      {
        sandbox: createFakeSandbox(),
      },
    )

    expect(result.isError).toBe(true)
    expect(result.content).toContain('No fake file')
  })
})
