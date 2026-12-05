import type { RunOutcome } from '../core/outcome'
import type { TraceEventSink } from '../events/schema'
import type { CostTracker, TokenUsage } from './cost'
import type { AgentLimits, LimitStopReason, LimitTracker } from './limits'
import type { AgentMessage, ToolCall } from './message'
import type { ModelProvider, ModelResponse } from './providers/types'
import type { ToolRegistry } from './tools/registry'
import type { ToolContext, ToolDefinition, ToolResult } from './tools/types'
import { errorMessage } from '../core/errors'
import { createCostTracker } from './cost'
import { AgentTimeoutError, createLimitTracker, withAbort } from './limits'
import { createToolCallId } from './message'
import { buildAgentTaskMessage } from './prompts/system'
import { AGENT_PROMPT_VERSION } from './prompts/versions'

export type AgentStopReason
  = | 'finished'
    | 'max_steps'
    | 'timeout'
    | 'cost_limit'
    | 'no_tool_call'
    | 'error'

export interface AgentLoopResult {
  /** The agent's claim. Independent verification decides the final outcome. */
  outcome: RunOutcome
  stopReason: AgentStopReason
  summary: string
  steps: number
  usage: TokenUsage
  costUsd: number
}

export interface AgentLoopOptions {
  provider: ModelProvider
  tools: ToolRegistry
  toolContext: ToolContext
  systemPrompt: string
  goal: string
  docsPath: string
  docs: string
  limits: AgentLimits
  maxCostUsd: number
  record?: TraceEventSink
  now?: () => number
}

type ModelStep
  = | { kind: 'response', response: ModelResponse }
    | { kind: 'timeout' }
    | { kind: 'error', error: unknown }

type ToolStep
  = | { kind: 'result', result: ToolResult }
    | { kind: 'timeout' }

function normalizeToolCalls(step: number, calls: readonly ToolCall[]): ToolCall[] {
  return calls.map((call, index) => ({
    ...call,
    id: call.id || createToolCallId(step, index),
  }))
}

function resultFrom(
  outcome: RunOutcome,
  stopReason: AgentStopReason,
  summary: string,
  steps: number,
  cost: CostTracker,
): AgentLoopResult {
  return {
    outcome,
    stopReason,
    summary,
    steps,
    usage: cost.usage,
    costUsd: cost.costUsd,
  }
}

function limitResult(
  reason: LimitStopReason | 'cost_limit',
  options: AgentLoopOptions,
  steps: number,
  cost: CostTracker,
): AgentLoopResult {
  let summary: string

  if (reason === 'max_steps') {
    summary = `Reached the maximum of ${options.limits.maxSteps} steps without finishing.`
  }
  else if (reason === 'timeout') {
    summary = `Exceeded the ${options.limits.timeoutMs} ms run timeout without finishing.`
  }
  else {
    summary = `Exceeded the $${options.maxCostUsd} model cost cap without finishing.`
  }

  return resultFrom('gave_up', reason, summary, steps, cost)
}

async function requestModel(
  options: AgentLoopOptions,
  tracker: LimitTracker,
  messages: readonly AgentMessage[],
  definitions: readonly ToolDefinition[],
): Promise<ModelStep> {
  try {
    const response = await withAbort(options.provider.complete({
      system: options.systemPrompt,
      messages: [...messages],
      tools: definitions,
      signal: tracker.signal,
    }), tracker.signal)

    return { kind: 'response', response }
  }
  catch (error) {
    if (error instanceof AgentTimeoutError || tracker.signal.aborted)
      return { kind: 'timeout' }
    return { kind: 'error', error }
  }
}

async function executeTool(
  options: AgentLoopOptions,
  tracker: LimitTracker,
  call: ToolCall,
): Promise<ToolStep> {
  try {
    const result = await withAbort(
      options.tools.execute(call, {
        ...options.toolContext,
        signal: tracker.signal,
      }),
      tracker.signal,
    )

    return { kind: 'result', result }
  }
  catch (error) {
    if (error instanceof AgentTimeoutError || tracker.signal.aborted)
      return { kind: 'timeout' }

    return {
      kind: 'result',
      result: {
        content: errorMessage(error),
        isError: true,
      },
    }
  }
}

function recordModelRequest(
  options: AgentLoopOptions,
  messages: readonly AgentMessage[],
  definitions: readonly ToolDefinition[],
  step: number,
): void {
  options.record?.('model.request', {
    step,
    provider: options.provider.name,
    model: options.provider.model,
    modelVersion: options.provider.version,
    promptVersion: AGENT_PROMPT_VERSION,
    messageCount: messages.length,
    tools: definitions.map(tool => tool.name),
  })
}

function recordModelResponse(
  options: AgentLoopOptions,
  response: ModelResponse,
  toolCalls: readonly ToolCall[],
  step: number,
  cost: CostTracker,
): void {
  options.record?.('model.response', {
    step,
    model: response.model,
    modelVersion: response.modelVersion,
    text: response.message.content,
    toolCalls: toolCalls.map(call => ({
      id: call.id,
      name: call.name,
      input: call.input,
    })),
    usage: response.usage,
    costUsd: cost.costUsd,
    finishReason: response.finishReason,
  })
}

async function runToolCalls(
  options: AgentLoopOptions,
  tracker: LimitTracker,
  calls: readonly ToolCall[],
  step: number,
  messages: AgentMessage[],
  cost: CostTracker,
): Promise<AgentLoopResult | undefined> {
  for (const call of calls) {
    options.record?.('tool.call', {
      step,
      toolCallId: call.id,
      name: call.name,
      input: call.input,
    })

    const toolStep = await executeTool(options, tracker, call)
    if (toolStep.kind === 'timeout')
      return limitResult('timeout', options, step, cost)

    const { result } = toolStep
    options.record?.('tool.result', {
      step,
      toolCallId: call.id,
      name: call.name,
      isError: result.isError,
      content: result.content,
    })

    messages.push({
      role: 'tool',
      toolCallId: call.id,
      name: call.name,
      content: result.content,
      isError: result.isError,
    })

    if (result.finish) {
      options.record?.('step.finished', { step, toolCallCount: calls.length })
      return resultFrom(
        result.finish.outcome,
        'finished',
        result.finish.summary,
        step,
        cost,
      )
    }
  }

  options.record?.('step.finished', { step, toolCallCount: calls.length })
  return undefined
}

/**
 * Hand-rolled model/tool loop. Each step is one model request followed by the
 * tool calls it requested. The loop stops on `finish`, a limit, or a provider
 * failure; verification is a later phase.
 */
export async function runAgentLoop(options: AgentLoopOptions): Promise<AgentLoopResult> {
  const tracker = createLimitTracker(options.limits, options.now
    ? { now: options.now }
    : {})
  const cost = createCostTracker(options.maxCostUsd)
  const messages: AgentMessage[] = [
    {
      role: 'user',
      content: buildAgentTaskMessage({
        goal: options.goal,
        docsPath: options.docsPath,
        docs: options.docs,
      }),
    },
  ]

  try {
    while (true) {
      const limit = tracker.check()
      if (limit)
        return limitResult(limit, options, tracker.step, cost)

      tracker.startStep()
      const step = tracker.step
      options.record?.('step.started', { step })

      const definitions = options.tools.definitions()
      recordModelRequest(options, messages, definitions, step)

      const modelStep = await requestModel(options, tracker, messages, definitions)
      if (modelStep.kind === 'timeout')
        return limitResult('timeout', options, step, cost)
      if (modelStep.kind === 'error') {
        const message = errorMessage(modelStep.error)
        options.record?.('error', { step, message })
        return resultFrom('failed', 'error', message, step, cost)
      }

      const { response } = modelStep
      const toolCalls = normalizeToolCalls(step, response.message.toolCalls)
      messages.push({ ...response.message, toolCalls })
      cost.add(response.usage, options.provider.pricing)
      recordModelResponse(options, response, toolCalls, step, cost)

      if (cost.exceeded)
        return limitResult('cost_limit', options, step, cost)

      if (toolCalls.length === 0) {
        return resultFrom(
          'gave_up',
          'no_tool_call',
          response.message.content || 'The model returned no tool calls.',
          step,
          cost,
        )
      }

      const finished = await runToolCalls(options, tracker, toolCalls, step, messages, cost)
      if (finished)
        return finished
    }
  }
  finally {
    tracker.dispose()
  }
}
