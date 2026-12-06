import type { ArgsDef, ParsedArgs } from 'citty'
import type { Finding } from '../../friction/schema'
import type { ReportFormat } from '../../report'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { defineCommand, parseArgs } from 'citty'
import { errorMessage, GreenhornError } from '../../core/errors'
import { readTrace } from '../../events/reader'
import { parseFrictionFindings, parseFrictionReport } from '../../friction/schema'
import { buildReport, REPORT_FORMATS, ReportError, writeReport } from '../../report'
import { logger } from '../../utils/logger'

export const reportArgsDef = {
  trace: {
    type: 'positional',
    description: 'Recorded JSONL trace to render',
    valueHint: 'trace.jsonl',
    required: false,
  },
  findings: {
    type: 'string',
    description: 'Friction report JSON from an earlier analysis pass',
    valueHint: 'path',
  },
  out: {
    type: 'string',
    description: 'Directory for the generated reports',
    valueHint: 'dir',
    default: 'greenhorn-report',
  },
  format: {
    type: 'string',
    description: 'Output formats: markdown, html, or both',
    valueHint: 'format',
    default: 'both',
  },
} satisfies ArgsDef

export interface ReportCommandOptions {
  tracePath: string
  findingsPath?: string
  outDir: string
  formats: ReportFormat[]
}

function parseFormats(raw: string): ReportFormat[] {
  if (raw.trim() === '' || raw === 'both')
    return [...REPORT_FORMATS]

  const formats: ReportFormat[] = []

  for (const value of raw.split(',').map(part => part.trim()).filter(Boolean)) {
    if (value === 'markdown' || value === 'md') {
      if (!formats.includes('markdown'))
        formats.push('markdown')
      continue
    }

    if (value === 'html') {
      if (!formats.includes('html'))
        formats.push('html')
      continue
    }

    throw new ReportError(`Unknown report format "${value}". Use markdown, html, or both.`)
  }

  if (formats.length === 0)
    throw new ReportError('At least one report format must be requested.')

  return formats
}

/**
 * `greenhorn report <trace>` regenerates human-readable reports without
 * re-running the agent. Findings can come from a prior friction analysis;
 * otherwise the deterministic rule signals are used.
 */
export function parseReportArgs(rawArgs: string[], cwd = process.cwd()): ReportCommandOptions {
  const args: ParsedArgs<typeof reportArgsDef> = parseArgs(rawArgs, reportArgsDef)

  if (!args.trace)
    throw new ReportError('A trace file is required: greenhorn report <trace.jsonl>')

  return {
    tracePath: resolve(cwd, args.trace),
    ...(args.findings
      ? {
          findingsPath: resolve(cwd, args.findings),
        }
      : {}),
    outDir: resolve(cwd, args.out),
    formats: parseFormats(args.format),
  }
}

async function loadFindings(filePath: string): Promise<Finding[]> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(filePath, 'utf8'))
  }
  catch (error) {
    throw new ReportError(`Could not read findings from ${filePath}: ${errorMessage(error)}`, { cause: error })
  }

  if (Array.isArray(raw))
    return parseFrictionFindings(raw)

  return [
    ...parseFrictionReport(raw).findings,
  ]
}

function defaultEnvironment(): Record<string, string> {
  return {
    Node: process.version,
    Platform: `${process.platform} ${process.arch}`,
  }
}

export const reportCommand = defineCommand({
  meta: {
    name: 'report',
    description: 'Generate a Markdown and static HTML report from a recorded trace',
  },
  args: reportArgsDef,
  async run({ rawArgs }) {
    try {
      const options = parseReportArgs(rawArgs)
      const trace = await readTrace(options.tracePath)
      const findings = options.findingsPath
        ? await loadFindings(options.findingsPath)
        : undefined
      const data = buildReport({
        trace,
        ...(findings
          ? { findings }
          : {}),
        environment: defaultEnvironment(),
      })
      const written = await writeReport(data, {
        outDir: options.outDir,
        formats: options.formats,
      })

      if (written.markdownPath)
        logger.info(`Markdown report: ${written.markdownPath}`)
      if (written.htmlPath)
        logger.info(`HTML report: ${written.htmlPath}`)
    }
    catch (error) {
      if (!(error instanceof GreenhornError))
        throw error
      logger.error(error.message)
      process.exitCode = 1
    }
  },
})
