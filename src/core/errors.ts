import type { ZodError } from 'zod'

export interface ValidationIssue {
  path: string
  message: string
}

function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0)
    return '(root)'
  return path.map(String).join('.')
}

export function toValidationIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map(issue => ({
    path: formatPath(issue.path),
    message: issue.message,
  }))
}

export function formatValidationIssues(issues: readonly ValidationIssue[]): string {
  return issues
    .map(issue => `  - ${issue.path}: ${issue.message}`)
    .join('\n')
}

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

/**
 * Base class for errors Greenhorn can explain to a user without a stack trace.
 */
export class GreenhornError extends Error {
  readonly code: string

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = new.target.name
    this.code = code
  }
}

/**
 * The user-supplied run specification is missing or invalid.
 */
export class RunSpecError extends GreenhornError {
  readonly issues: readonly ValidationIssue[]

  constructor(issues: readonly ValidationIssue[], options?: ErrorOptions) {
    super('RUN_SPEC_INVALID', `Invalid run specification:\n${formatValidationIssues(issues)}`, options)
    this.issues = issues
  }
}

/**
 * A `greenhorn.config.json` file exists but cannot be used.
 */
export class ConfigError extends GreenhornError {
  readonly filePath: string
  readonly issues: readonly ValidationIssue[]

  constructor(filePath: string, issues: readonly ValidationIssue[], options?: ErrorOptions) {
    super('CONFIG_INVALID', `Invalid configuration in ${filePath}:\n${formatValidationIssues(issues)}`, options)
    this.filePath = filePath
    this.issues = issues
  }
}
