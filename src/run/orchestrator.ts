import type { AgentLoopResult } from '../agent/loop'
import type { ModelProvider } from '../agent/providers/types'
import type { RunOutcome } from '../core/outcome'
import type { RunSpec } from '../core/run-spec'
import type { Trace, TraceEvent } from '../events/schema'
import type { TraceWriter } from '../events/writer'
import type { EnvironmentProfile, Persona } from '../profiles/types'
import type { Sandbox } from '../sandbox/types'
import type { OutcomeClassification } from '../verification/classifier'
import type { VerificationResult } from '../verification/verifier'
import { runAgentLoop } from '../agent/loop'
import { AGENT_SYSTEM_PROMPT } from '../agent/prompts/system'
import { AGENT_PROMPT_VERSION } from '../agent/prompts/versions'
import { createBashTool } from '../agent/tools/bash'
import { createFinishTool } from '../agent/tools/finish'
import { createReadFileTool } from '../agent/tools/read-file'
import { ToolRegistry } from '../agent/tools/registry'
import { errorMessage } from '../core/errors'
import { traceFromEvents } from '../events/reader'
import { createTraceWriter } from '../events/writer'
import { resolveProfileSelection } from '../profiles/builtin'
import { applyEnvironmentProfile } from '../profiles/sandbox'
import { classifyOutcome } from '../verification/classifier'
import { runVerification } from '../verification/verifier'
import { createRunContext } from './run-context'

export interface VerifiedRunOptions {
  spec: RunSpec
  sandbox: Sandbox
  provider: ModelProvider
  /** Defaults to the bash, read_file, and finish tools. */
  tools?: ToolRegistry
  /** Defaults to the built-in agent system prompt. */
  systemPrompt?: string
  /**
   * Documentation text handed to the agent. When omitted, it is read from
   * `spec.docsPath` inside the sandbox.
   */
  docs?: string
  /** When set, events are streamed to this JSONL file. */
  tracePath?: string
  /** Overrides the profile selected by `spec.profile` or `spec.persona`. */
  profile?: EnvironmentProfile
  /** Overrides the persona selected by `spec.persona`. */
  persona?: Persona
  /** Reuses a caller-generated id so the trace and sandbox tags correlate. */
  runId?: string
  now?: () => Date
  clock?: () => number
}

export interface VerifiedRunResult {
  runId: string
  agent: AgentLoopResult
  verification: VerificationResult
  classification: OutcomeClassification
  outcome: RunOutcome
  events: readonly TraceEvent[]
  trace: Trace
  tracePath?: string
  durationMs: number
}

function defaultTools(): ToolRegistry {
  return new ToolRegistry([
    createBashTool(),
    createReadFileTool(),
    createFinishTool(),
  ])
}

/**
 * Runs one complete verified run: the agent works toward the goal, then the
 * user's verification command decides the outcome independently. Every event
 * is recorded and, when `tracePath` is set, streamed to a JSONL file.
 *
 * The sandbox is not stopped here; callers use `withSandbox` so teardown also
 * happens on signals and unexpected failures.
 */
export async function runVerified(options: VerifiedRunOptions): Promise<VerifiedRunResult> {
  const clock = options.clock ?? (() => Date.now())
  const startedAt = clock()
  const writer: TraceWriter | undefined = options.tracePath
    ? createTraceWriter(options.tracePath)
    : undefined

  const context = createRunContext({
    ...(options.runId
      ? { runId: options.runId }
      : {}),
    limits: {
      maxSteps: options.spec.maxSteps,
      timeoutMs: options.spec.timeoutMs,
      maxCostUsd: options.spec.maxCostUsd,
    },
    now: options.now,
    onEvent: writer?.write,
  })

  const selection = resolveProfileSelection(options.spec.profile, options.spec.persona)
  const profile = options.profile ?? selection.profile
  const persona = options.persona ?? selection.persona
  const sandbox = profile
    ? applyEnvironmentProfile(options.sandbox, profile)
    : options.sandbox

  context.record('run.started', {
    spec: options.spec,
    provider: options.provider.name,
    model: options.provider.model,
    modelVersion: options.provider.version,
    promptVersion: AGENT_PROMPT_VERSION,
    sandbox: {
      id: sandbox.id,
      provider: sandbox.provider,
    },
    ...(profile
      ? {
          profile: {
            id: profile.id,
            name: profile.name,
            capabilities: profile.capabilities,
            availableCommands: profile.availableCommands,
            missingCommands: profile.missingCommands,
          },
        }
      : {}),
    ...(persona
      ? {
          persona: {
            id: persona.id,
            name: persona.name,
            capabilities: persona.capabilities,
          },
        }
      : {}),
  })

  try {
    const docs = options.docs ?? await sandbox.readFile(options.spec.docsPath)

    const agent = await runAgentLoop({
      provider: options.provider,
      tools: options.tools ?? defaultTools(),
      toolContext: { sandbox },
      systemPrompt: options.systemPrompt ?? AGENT_SYSTEM_PROMPT,
      goal: options.spec.goal,
      docsPath: options.spec.docsPath,
      docs,
      limits: {
        maxSteps: options.spec.maxSteps,
        timeoutMs: options.spec.timeoutMs,
      },
      maxCostUsd: options.spec.maxCostUsd,
      record: context.record,
    })

    context.record('verification.started', { command: options.spec.verifyCommand })
    const verification = await runVerification(
      sandbox,
      options.spec.verifyCommand,
    )
    context.record('verification.finished', {
      command: verification.command,
      status: verification.status,
      exitCode: verification.exitCode,
      stdout: verification.stdout,
      stderr: verification.stderr,
      durationMs: verification.durationMs,
      timedOut: verification.timedOut,
      stdoutTruncated: verification.stdoutTruncated,
      stderrTruncated: verification.stderrTruncated,
      error: verification.error,
    })

    const classification = classifyOutcome(agent.outcome, verification)
    const durationMs = Math.max(0, clock() - startedAt)

    context.record('run.finished', {
      outcome: classification.outcome,
      agentOutcome: agent.outcome,
      stopReason: agent.stopReason,
      summary: agent.summary,
      steps: agent.steps,
      usage: agent.usage,
      costUsd: agent.costUsd,
      verification: {
        status: verification.status,
        exitCode: verification.exitCode,
        timedOut: verification.timedOut,
        durationMs: verification.durationMs,
      },
      inconsistent: classification.inconsistent,
      reason: classification.reason,
      durationMs,
    })

    return {
      runId: context.runId,
      agent,
      verification,
      classification,
      outcome: classification.outcome,
      events: context.events,
      trace: traceFromEvents(context.events),
      ...(writer
        ? { tracePath: writer.filePath }
        : {}),
      durationMs,
    }
  }
  catch (error) {
    const durationMs = Math.max(0, clock() - startedAt)
    const message = errorMessage(error)

    context.record('error', { message })
    context.record('run.finished', {
      outcome: 'inconclusive',
      error: message,
      durationMs,
    })

    throw error
  }
  finally {
    await writer?.close()
  }
}
