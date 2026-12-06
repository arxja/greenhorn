/**
 * Formats a millisecond duration for humans. `null` and `undefined` are shown
 * as "n/a" so report tables stay aligned when a value was never recorded.
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms))
    return 'n/a'

  const value = Math.max(0, ms)

  if (value < 1000)
    return `${Math.round(value)} ms`

  if (value < 60_000)
    return `${(value / 1000).toFixed(1)} s`

  const minutes = Math.floor(value / 60_000)
  const seconds = Math.round((value % 60_000) / 1000)
  return seconds === 60
    ? `${minutes + 1}m`
    : `${minutes}m ${seconds}s`
}
