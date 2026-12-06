import type { Finding } from '../friction/schema'
import type { ReportData, ReportSuggestion } from './index'
import type { TimelineEntry, TimelineLevel } from './timeline'
import { FRICTION_CATEGORY_INFO } from '../friction/taxonomy'
import { formatDuration } from '../utils/time'

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function text(value: string): string {
  return value.replace(/\r?\n+/g, ' ').trim()
}

function levelClass(level: TimelineLevel): string {
  return `level-${level}`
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

  const parts: string[] = [verification.status]

  if (verification.exitCode !== null)
    parts.push(`exit code ${verification.exitCode}`)

  if (verification.durationMs !== null)
    parts.push(formatDuration(verification.durationMs))

  if (verification.timedOut)
    parts.push('timed out')

  if (verification.error)
    parts.push(verification.error)

  return parts.join(', ')
}

function renderTable(rows: readonly [string, string][]): string {
  return `<table><thead><tr><th>Item</th><th>Value</th></tr></thead><tbody>${
    rows.map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${value}</td></tr>`).join('')
  }</tbody></table>`
}

function renderTimeline(entries: readonly TimelineEntry[]): string {
  if (entries.length === 0)
    return '<p>No events were recorded.</p>'

  return `<table class="timeline"><thead><tr><th>Time</th><th>Event</th><th>Type</th><th>Detail</th></tr></thead><tbody>${
    entries.map(entry => `<tr class="${levelClass(entry.level)}"><td>${escapeHtml(formatDuration(entry.offsetMs))}</td><td><span class="seq">#${entry.seq}</span> ${escapeHtml(entry.label)}</td><td><code>${escapeHtml(entry.type)}</code></td><td>${escapeHtml(entry.detail ?? '')}</td></tr>`).join('')
  }</tbody></table>`
}

function renderEvidence(
  finding: Finding,
  timelineBySeq: ReadonlyMap<number, TimelineEntry>,
): string {
  return `<ul class="evidence">${
    finding.evidence.map((reference) => {
      const entry = timelineBySeq.get(reference.seq)
      const description = reference.description
        ?? entry?.detail
        ?? entry?.label
        ?? 'No description recorded.'
      return `<li><strong>#${reference.seq}</strong> <code>${escapeHtml(reference.eventType)}</code> ${escapeHtml(description)}</li>`
    }).join('')
  }</ul>`
}

function renderFinding(
  finding: Finding,
  index: number,
  timelineBySeq: ReadonlyMap<number, TimelineEntry>,
): string {
  const category = FRICTION_CATEGORY_INFO[finding.category].label
  const source = finding.signal
    ? `${finding.source} (<code>${escapeHtml(finding.signal)}</code>)`
    : finding.source

  return `<article class="finding severity-${finding.severity}">
    <h3>${index + 1}. ${escapeHtml(text(finding.title))}</h3>
    <dl>
      <dt>Category</dt><dd>${escapeHtml(category)}</dd>
      <dt>Severity</dt><dd>${escapeHtml(finding.severity)}</dd>
      <dt>Confidence</dt><dd>${Math.round(finding.confidence * 100)}%</dd>
      <dt>Source</dt><dd>${source}</dd>
    </dl>
    <p>${escapeHtml(text(finding.detail))}</p>
    ${finding.suggestion
      ? `<p class="fix"><strong>Suggested documentation fix:</strong> ${escapeHtml(text(finding.suggestion))}</p>`
      : ''}
    <h4>Evidence</h4>
    ${renderEvidence(finding, timelineBySeq)}
  </article>`
}

function renderSuggestions(suggestions: readonly ReportSuggestion[]): string {
  if (suggestions.length === 0)
    return '<p>No documentation changes were suggested by the recorded findings.</p>'

  return `<ul class="fixes">${
    suggestions.map(suggestion => `<li><strong>${escapeHtml(text(suggestion.title))}</strong> <span class="muted">(${escapeHtml(FRICTION_CATEGORY_INFO[suggestion.category].label)})</span>: ${escapeHtml(text(suggestion.suggestion))}</li>`).join('')
  }</ul>`
}

const STYLES = `
:root { color-scheme: light dark; --bg: #ffffff; --fg: #1f2328; --muted: #656d76; --border: #d0d7de; --panel: #f6f8fa; --success: #1a7f37; --warning: #9a6700; --error: #cf222e; --info: #0969da; }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --fg: #e6edf3; --muted: #8d96a0; --border: #30363d; --panel: #161b22; --success: #3fb950; --warning: #d29922; --error: #f85149; --info: #4493f8; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
header { border-bottom: 1px solid var(--border); margin-bottom: 2rem; padding-bottom: 1rem; }
h1 { margin: 0 0 .35rem; font-size: 1.9rem; }
h2 { margin-top: 2.5rem; border-bottom: 1px solid var(--border); padding-bottom: .35rem; font-size: 1.35rem; }
h3 { font-size: 1.08rem; }
code { background: var(--panel); border-radius: 4px; padding: .1em .35em; font-size: .9em; }
.meta, .muted { color: var(--muted); }
table { border-collapse: collapse; width: 100%; margin: .75rem 0 1.25rem; }
th, td { border: 1px solid var(--border); padding: .45rem .6rem; text-align: left; vertical-align: top; }
thead th { background: var(--panel); }
tbody th { width: 28%; white-space: nowrap; }
.timeline td { font-size: .92rem; }
.timeline .level-success td:nth-child(2) { color: var(--success); }
.timeline .level-warning td:nth-child(2) { color: var(--warning); }
.timeline .level-error td:nth-child(2) { color: var(--error); }
.seq { color: var(--muted); font-variant-numeric: tabular-nums; }
.finding { border: 1px solid var(--border); border-left: 4px solid var(--muted); border-radius: 6px; padding: 1rem 1.1rem; margin: 1rem 0; }
.finding.severity-high { border-left-color: var(--error); }
.finding.severity-medium { border-left-color: var(--warning); }
.finding.severity-low { border-left-color: var(--info); }
.finding dl { display: grid; grid-template-columns: max-content 1fr; gap: .15rem .75rem; margin: .5rem 0; }
.finding dt { color: var(--muted); }
.finding dd { margin: 0; }
.fix { background: var(--panel); border-radius: 4px; padding: .6rem .75rem; }
.evidence { padding-left: 1.25rem; }
.fixes li { margin: .4rem 0; }
footer { margin-top: 3rem; border-top: 1px solid var(--border); padding-top: 1rem; color: var(--muted); font-size: .9rem; }
`.trim()

/**
 * Renders a fully self-contained static HTML report. Inline styles and no
 * scripts mean the file can be opened from disk or attached to an issue.
 */
export function renderHtmlReport(data: ReportData): string {
  const timelineBySeq = new Map(data.timeline.map(entry => [entry.seq, entry]))
  const environmentRows: [string, string][] = Object.entries(data.environment)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => [label, `<code>${escapeHtml(value)}</code>`])

  const resultTable = renderTable([
    ['Outcome', `<strong>${escapeHtml(outcomeLabel(data.run.outcome))}</strong>`],
    [
      'Agent outcome',
      escapeHtml(outcomeLabel(data.run.agentOutcome)),
    ],
    [
      'Agent stop reason',
      data.run.stopReason
        ? `<code>${escapeHtml(data.run.stopReason)}</code>`
        : 'Not recorded',
    ],
    [
      'Verification',
      escapeHtml(verificationLine(data.verification)),
    ],
    [
      'Agent claim vs verification',
      data.run.inconsistent ? 'Inconsistent' : 'Consistent',
    ],
    [
      'Total duration',
      escapeHtml(formatDuration(data.metrics.durationMs)),
    ],
    [
      'Time to first success',
      data.metrics.timeToFirstSuccessMs === null
        ? 'Not reached'
        : `${escapeHtml(formatDuration(data.metrics.timeToFirstSuccessMs))}${data.metrics.firstSuccessSeq === null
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
  ])

  const configurationTable = renderTable([
    [
      'Goal',
      escapeHtml(text(data.spec.goal)),
    ],
    ['Documentation', `<code>${escapeHtml(data.spec.docsPath)}</code>`],
    ['Verification command', `<code>${escapeHtml(data.spec.verifyCommand)}</code>`],
    [
      'Maximum steps',
      String(data.spec.maxSteps),
    ],
    [
      'Timeout',
      escapeHtml(formatDuration(data.spec.timeoutMs)),
    ],
    ['Cost cap', `$${data.spec.maxCostUsd.toFixed(2)}`],
  ])

  const modelTable = renderTable([
    [
      'Model provider',
      data.model.provider
        ? `<code>${escapeHtml(data.model.provider)}</code>`
        : 'Not recorded',
    ],
    [
      'Model',
      data.model.name
        ? `<code>${escapeHtml(data.model.name)}</code>`
        : 'Not recorded',
    ],
    [
      'Model version',
      data.model.version
        ? `<code>${escapeHtml(data.model.version)}</code>`
        : 'Not recorded',
    ],
    [
      'Prompt version',
      data.model.promptVersion
        ? `<code>${escapeHtml(data.model.promptVersion)}</code>`
        : 'Not recorded',
    ],
    ...environmentRows,
  ])

  const friction = data.frictionFindings.length === 0
    ? '<p>No documentation friction was recorded.</p>'
    : data.frictionFindings
        .map((finding, index) => renderFinding(finding, index, timelineBySeq))
        .join('')

  const infrastructure = data.infrastructureFindings.length === 0
    ? ''
    : `<section><h2>Infrastructure findings</h2><p>These events describe the harness rather than the project documentation and should not be counted as documentation problems.</p>${
      data.infrastructureFindings
        .map((finding, index) => renderFinding(finding, index, timelineBySeq))
        .join('')
    }</section>`

  const dropped = data.droppedFindings.length === 0
    ? ''
    : `<section><h2>Dropped findings</h2><p>The following model findings were rejected because their evidence did not match the trace.</p><ul>${
      data.droppedFindings.map(finding => `<li>${escapeHtml(text(finding.title))}</li>`).join('')
    }</ul></section>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Greenhorn report: ${escapeHtml(data.runId)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<header>
<h1>Greenhorn run report</h1>
<p class="meta">Run <code>${escapeHtml(data.runId)}</code> · generated ${escapeHtml(data.generatedAt)}</p>
</header>
${data.run.summary
  ? `<blockquote>${escapeHtml(text(data.run.summary))}</blockquote>`
  : ''}
${data.run.reason
  ? `<blockquote>${escapeHtml(text(data.run.reason))}</blockquote>`
  : ''}
<section><h2>Result</h2>${resultTable}</section>
<section><h2>Run configuration</h2>${configurationTable}</section>
<section><h2>Model and environment</h2>${modelTable}</section>
<section><h2>Timeline</h2>${renderTimeline(data.timeline)}</section>
<section><h2>Friction points</h2>${friction}</section>
${infrastructure}
<section><h2>Suggested documentation fixes</h2>${renderSuggestions(data.suggestions)}</section>
${dropped}
<footer>Generated by Greenhorn from the recorded trace and validated findings.</footer>
</main>
</body>
</html>
`
}
