import type { CopyEntry } from '../../../src/sandbox/filter'
import { Buffer } from 'node:buffer'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copyProject, filterProject } from '../../../src/sandbox/filter'
import { withTempDir } from '../../helpers/temp-dir'

async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, contents] of Object.entries(files)) {
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, contents)
  }
}

describe('filterProject', () => {
  it('includes project files and excludes dependencies, git, env files, and keys', async () => {
    await withTempDir(async (dir) => {
      await writeFiles(dir, {
        'README.md': '# project',
        'docs/setup.md': 'setup',
        'src/app.ts': 'export {}',
        'node_modules/pkg/index.js': 'module.exports = {}',
        'nested/node_modules/pkg/index.js': 'module.exports = {}',
        '.git/config': '[core]',
        '.gitignore': 'dist',
        '.env': 'SECRET=1',
        '.env.local': 'SECRET=2',
        '.env.example': 'SECRET=',
        '.npmrc': '//registry:_authToken=secret',
        'keys/id_rsa': 'private',
        'keys/id_rsa.pub': 'public',
        'deploy/server.PEM': 'private',
        'deploy/service.key': 'private',
        'deploy/cert.p12': 'private',
        'deploy/app.keystore': 'private',
      })

      const result = await filterProject(dir)

      expect(result.root).toBe(dir)
      expect(result.files.map(file => file.path)).toEqual([
        '.gitignore',
        'README.md',
        'docs/setup.md',
        'keys/id_rsa.pub',
        'src/app.ts',
      ])

      const excluded = result.skipped
        .filter(entry => entry.reason === 'excluded')
        .map(entry => entry.path)
        .sort()

      expect(excluded).toEqual([
        '.env',
        '.env.example',
        '.env.local',
        '.git',
        '.npmrc',
        'deploy/app.keystore',
        'deploy/cert.p12',
        'deploy/server.PEM',
        'deploy/service.key',
        'keys/id_rsa',
        'nested/node_modules',
        'node_modules',
      ])
    })
  })

  it('supports a single-file source', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, 'README.md'), '# project')

      const result = await filterProject(join(dir, 'README.md'))

      expect(result.root).toBe(dir)
      expect(result.files.map(file => file.path)).toEqual(['README.md'])
      expect(result.skipped).toEqual([])
    })
  })

  it('rejects an excluded single-file source', async () => {
    await withTempDir(async (dir) => {
      await writeFile(join(dir, '.env'), 'SECRET=1')

      const result = await filterProject(join(dir, '.env'))

      expect(result.files).toEqual([])
      expect(result.skipped).toEqual([
        { path: '.env', reason: 'excluded' },
      ])
    })
  })

  it('does not follow symbolic links', async () => {
    await withTempDir(async (dir) => {
      await withTempDir(async (outsideDir) => {
        await writeFile(join(dir, 'README.md'), '# project')
        await writeFile(join(outsideDir, 'outside.txt'), 'host secret')

        try {
          await symlink(join(outsideDir, 'outside.txt'), join(dir, 'link.txt'), 'file')
        }
        catch {
          // Creating symlinks may require elevated permissions on Windows.
          return
        }

        const result = await filterProject(dir)

        expect(result.files.map(file => file.path)).toEqual(['README.md'])
        expect(result.skipped).toContainEqual({ path: 'link.txt', reason: 'symlink' })
      })
    })
  })
})

describe('copyProject', () => {
  it('passes only filtered files to the target and reports the transfer', async () => {
    await withTempDir(async (dir) => {
      await writeFiles(dir, {
        'README.md': '# project',
        'docs/setup.md': 'setup',
        'node_modules/pkg/index.js': 'module.exports = {}',
        '.env': 'SECRET=1',
      })

      const entries: CopyEntry[] = []
      const report = await copyProject(dir, '/workspace', {
        async write(files) {
          entries.push(...files)
        },
      })

      expect(entries.map(entry => entry.path)).toEqual(['README.md', 'docs/setup.md'])
      expect(new TextDecoder().decode(entries[0]?.contents)).toBe('# project')
      expect(report).toMatchObject({
        source: dir,
        destination: '/workspace',
        copied: ['README.md', 'docs/setup.md'],
        bytesCopied: Buffer.byteLength('# project') + Buffer.byteLength('setup'),
      })
      expect(report.skipped).toEqual([
        { path: '.env', reason: 'excluded' },
        { path: 'node_modules', reason: 'excluded' },
      ])
    })
  })

  it('reports a filtered copy as an empty transfer', async () => {
    await withTempDir(async (dir) => {
      await writeFiles(dir, {
        '.env': 'SECRET=1',
        '.npmrc': 'token',
      })

      const report = await copyProject(dir, '/workspace', {
        async write() {},
      })

      expect(report.copied).toEqual([])
      expect(report.bytesCopied).toBe(0)
      expect(report.skipped).toHaveLength(2)
    })
  })
})
