import type { VercelSandboxCreateParams } from '../../../../src/sandbox/vercel/client'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copyIntoVercelSandbox, VERCEL_COPY_BATCH_SIZE } from '../../../../src/sandbox/vercel/copy'
import { FakeVercelSandbox } from '../../../helpers/fake-vercel'
import { withTempDir } from '../../../helpers/temp-dir'

const createParams: VercelSandboxCreateParams = {
  image: 'vercel/sandbox/node:24',
  timeoutMs: 1000,
  networkPolicy: 'deny-all',
  credentials: {
    token: 'token',
    teamId: 'team',
    projectId: 'project',
  },
}

async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, contents] of Object.entries(files)) {
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, contents)
  }
}

function createFakeSandbox(): FakeVercelSandbox {
  return new FakeVercelSandbox('fake-sandbox', createParams, {})
}

describe('copyIntoVercelSandbox', () => {
  it('uploads only filtered files into the destination directory', async () => {
    await withTempDir(async (dir) => {
      await writeFiles(dir, {
        'README.md': '# project',
        'docs/setup.md': 'setup',
        '.env': 'SECRET=1',
        'node_modules/pkg/index.js': 'module.exports = {}',
      })

      const sandbox = createFakeSandbox()
      const report = await copyIntoVercelSandbox(sandbox, dir, '/workspace')

      expect(sandbox.writes.map(file => file.path)).toEqual([
        '/workspace/README.md',
        '/workspace/docs/setup.md',
      ])
      expect(sandbox.writes.map(file => file.content.toString('utf8'))).toEqual([
        '# project',
        'setup',
      ])
      expect(report).toMatchObject({
        source: dir,
        destination: '/workspace',
        copied: ['README.md', 'docs/setup.md'],
      })
      expect(report.skipped).toEqual([
        { path: '.env', reason: 'excluded' },
        { path: 'node_modules', reason: 'excluded' },
      ])
    })
  })

  it('batches large uploads into multiple writeFiles calls', async () => {
    await withTempDir(async (dir) => {
      const files: Record<string, string> = {}
      for (let index = 0; index < VERCEL_COPY_BATCH_SIZE + 3; index++)
        files[`file-${index}.txt`] = `contents ${index}`

      await writeFiles(dir, files)

      const sandbox = createFakeSandbox()
      await copyIntoVercelSandbox(sandbox, dir, '/workspace')

      expect(sandbox.writeBatches).toEqual([VERCEL_COPY_BATCH_SIZE, 3])
      expect(sandbox.writes).toHaveLength(VERCEL_COPY_BATCH_SIZE + 3)
    })
  })

  it('uses relative paths when the destination is the workspace itself', async () => {
    await withTempDir(async (dir) => {
      await writeFiles(dir, { 'README.md': '# project' })

      const sandbox = createFakeSandbox()
      await copyIntoVercelSandbox(sandbox, dir, '.')

      expect(sandbox.writes.map(file => file.path)).toEqual(['README.md'])
    })
  })
})
