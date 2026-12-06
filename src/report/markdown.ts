import type { Finding } from '../friction/schema'
import type { ReportData, ReportSuggestion } from './index'
import type { TimelineEntry } from './timeline'
import { FRICTION_CATEGORY_INFO } from '../friction/taxonomy'
import { formatDuration } from '../utils/time'

function inlineCode(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' ').trim()
  const longestRun = Math.max(
    0,
    ...Array.from(normalized.matchAll(/`+/g), match => match[0].length),
  )
  const fence = '`'.repeat(longestRun + 1)
  return `${fence}${normalized}${fence}`
}

function text(value: string): string {
  return value.replace(/\r?\n+/g, ' ').trim()
}

function tableCell(value: string): string {
  return text(value)
    .replace(/\|/g, '\\|')
}

function codeCell(value: string): string {
  return tableCell(inlineCode(value))
}

function outcomeLabel(value: string | null): string {
  switch (value) {
    case 'success':
      return 'Success'
    case 'failed':
      return 'Failed'
    case 'gave_up':
      return 'Gave up'
    case 'inconclusive':
      return 'Inconclusive'
    default:
      return 'Not recorded'
  }
}

function verificationLine(verification: ReportData['verification']): string {
  if (!verification)
    return 'Not recorded'

  const code = verification.exitCode === null
    ? ''
    : `, exit code ${verification.exitCode}`
  const duration = verification.durationMs === null
    ? ''
    : `, ${formatDuration(verification.durationMs)}`
  const timedOut = verification.timedOut
    ? ', timed out'
    : ''
  const error = verification.error
    ? `: ${verification.error}`
    : ''
  return `${verification.status}${code}${duration}${timedOut}${error}`
}

function table(rows: readonly [string, string][]): string {
  return [
    '| Item | Value |',
    '| --- | --- |',
    ...rows.map(([label, value]) => `| ${tableCell(label)} | ${value} |`),
  ].join('\n')
}

function renderTimelineRow(entry: TimelineEntry): string {
  const detail = entry.detail
    ? tableCell(entry.detail)
    : ''
  return `| ${formatDuration(entry.offsetMs)} | ${entry.seq} | ${tableCell(entry.label)} | ${detail} |`
}

function renderEvidence(
  finding: Finding,
  timelineBySeq: ReadonlyMap<number, TimelineEntry>,
): string[] {
  return finding.evidence.map((reference) => {
    const entry = timelineBySeq.get(reference.seq)
    const description = reference.description
      ? tableCell(reference.description)
      : entry?.detail
        ? tableCell(entry.detail)
        : entry?.label
          ? tableCell(entry.label)
          : 'No description recorded.'
    return `- Event #${reference.seq} (${reference.eventType}): ${description}`
  })
}

function renderFinding(
  finding: Finding,
  index: number,
  timelineBySeq: ReadonlyMap<number, TimelineEntry>,
): string {
  const category = FRICTION_CATEGORY_INFO[finding.category].label
  const source = finding.signal
    ? `${finding.source} (\`${finding.signal}\`)`
    : finding.source
  const lines = [
    `### ${index + 1}. ${text(finding.title)}`,
    '',
    `- **Category:** ${category}`,
    `- **Severity:** ${finding.severity}`,
    `- **Confidence:** ${Math.round(finding.confidence * 100)}%`,
    `- **Source:** ${source}`,
    '',
    text(finding.detail),
    '',
  ]

  if (finding.suggestion)
    lines.push(`**Suggested documentation fix:** ${text(finding.suggestion)}`, '')

  lines.push('**Evidence**', '', ...renderEvidence(finding, timelineBySeq), '')
  return lines.join('\n')
}

function renderSuggestions(suggestions: readonly ReportSuggestion[]): string {
  if (suggestions.length === 0)
    return 'No documentation changes were suggested by the recorded findings.'

  return suggestions
    .map(suggestion => `- **${text(suggestion.title)}** (${FRICTION_CATEGORY_INFO[suggestion.category].label}): ${text(suggestion.suggestion)}`)
    .join('\n')
}

/**
 * Renders the human-facing Markdown report. Everything comes from the trace and
 * the validated findings; no raw event data is dumped into the output.
 */
export function renderMarkdownReport(data: ReportData): string {
  const timelineBySeq = new Map(data.timeline.map(entry => [entry.seq, entry]))

  const sections: string[] = [
    '# Greenhorn run report',
    '',
    `Run ${inlineCode(data.runId)}, generated ${data.generatedAt}.`,
    '',
    '## Result',
    '',
    table([
      ['Outcome', `**${outcomeLabel(data.run.outcome)}**`],
      [
        'Agent outcome',
        outcomeLabel(data.run.agentOutcome),
      ],
      [
        'Agent stop reason',
        codeCell(data.run.stopReason ?? 'Not recorded'),
      ],
      [
        'Verification',
        verificationLine(data.verification),
      ],
      [
        'Agent claim vs verification',
        data.run.inconsistent ? 'Inconsistent' : 'Consistent',
      ],
      [
        'Total duration',
        formatDuration(data.metrics.durationMs),
      ],
      [
        'Time to first success',
        data.metrics.timeToFirstSuccessMs === null
          ? 'Not reached'
          : `${formatDuration(data.metrics.timeToFirstSuccessMs)}${data.metrics.firstSuccessSeq === null
            ? ''
            : ` (event #${data.metrics.firstSuccessSeq})`}`,
      ],
      [
        'Steps',
        String(data.metrics.steps),
      ],
      [
        'Model requests',
        String(data.metrics.modelRequests),
      ],
      [
        'Tool calls',
        String(data.metrics.toolCalls),
      ],
      [
        'Failed tool calls',
        String(data.metrics.failedToolCalls),
      ],
      ['Model cost', `$${data.metrics.costUsd.toFixed(4)}`],
    ]),
    '',
  ]

  if (data.run.summary)
    sections.push(`> ${text(data.run.summary)}`, '')

  if (data.run.reason)
    sections.push(`> ${text(data.run.reason)}`, '')

  sections.push(
    '## Run configuration',
    '',
    table([
      [
        'Goal',
        tableCell(data.spec.goal),
      ],
      [
        'Documentation',
        codeCell(data.spec.docsPath),
      ],
      [
        'Verification command',
        codeCell(data.spec.verifyCommand),
      ],
      [
        'Maximum steps',
        String(data.spec.maxSteps),
      ],
      [
        'Timeout',
        formatDuration(data.spec.timeoutMs),
      ],
      ['Cost cap', `$${data.spec.maxCostUsd.toFixed(2)}`],
    ]),
    '',
    '## Model and environment',
    '',
    table([
      [
        'Model provider',
        codeCell(data.model.provider ?? 'Not recorded'),
      ],
      [
        'Model',
        codeCell(data.model.name ?? 'Not recorded'),
      ],
      [
        'Model version',
        codeCell(data.model.version ?? 'Not recorded'),
      ],
      [
        'Prompt version',
        codeCell(data.model.promptVersion ?? 'Not recorded'),
      ],
      ...Object.entries(data.environment)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([label, value]): [string, string] => [
          label,
          codeCell(value),
        ]),
    ]),
    '',
    '## Timeline',
    '',
    '| Time | Event | Type | Detail |',
    '| --- | --- | --- | --- |',
    ...data.timeline.map(entry => renderTimelineRow(entry)),
    '',
  )

  sections.push(
    '## Friction points',
    '',
    ...(data.frictionFindings.length === 0
      ? ['No documentation friction was recorded.', '']
      : data.frictionFindings.map((finding, index) => renderFinding(finding, index, timelineBySeq))),
  )

  if (data.infrastructureFindings.length > 0) {
    sections.push(
      '## Infrastructure findings',
      '',
      'These events describe the harness rather than the project documentation and should not be counted as documentation problems.',
      '',
      ...data.infrastructureFindings.map((finding, index) => renderFinding(finding, index, timelineBySeq)),
    )
  }

  sections.push(
    '## Suggested documentation fixes',
    '',
    renderSuggestions(data.suggestions),
    '',
  )

  if (data.droppedFindings.length > 0) {
    sections.push(
      '## Dropped findings',
      '',
      'The following model findings were rejected because their evidence did not match the trace.',
      '',
      ...data.droppedFindings.map(finding => `- ${text(finding.title)}`),
      '',
    )
  }

  return `${sections.join('\n').trimEnd()}\n`
}
