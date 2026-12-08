import type { CommandResult } from '../../src/sandbox/types'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { analyzeFriction } from '../../src/friction/analyzer'
import { runVerified } from '../../src/run/orchestrator'
import { createToolCall, FakeModelProvider, modelResponse } from '../helpers/fake-model'
import { commandResult, createFakeSandbox } from '../helpers/fake-sandbox'

interface FixtureDefinition {
  id: string
  root: string
  docsPath: string
  goal: string
  verifyCommand: string
  expectedCategory: string
  expectedSignals: string[]
  mustContain: string[]
  mustNotContain: string[]
}

interface FixtureScenario {
  commands: { command: string, result: Partial<CommandResult> }[]
  verify: Partial<CommandResult>
  finishOutcome: 'success' | 'gave_up'
  finishSummary: string
  profile?: string
  persona?: string
}

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const fixtures: FixtureDefinition[] = JSON.parse(
  await readFile(new URL('../fixtures/expected/fixtures.json', import.meta.url), 'utf8'),
)

const scenarios: Record<string, FixtureScenario> = {
  'missing-prereq': {
    commands: [
      {
        command: 'pnpm install',
        result: {
          exitCode: 127,
          stderr: 'pnpm: command not found',
        },
      },
      {
        command: 'pnpm install',
        result: {
          exitCode: 127,
          stderr: 'pnpm: command not found',
        },
      },
    ],
    verify: {
      exitCode: 127,
      stderr: 'pnpm: command not found',
    },
    finishOutcome: 'gave_up',
    finishSummary: 'pnpm is not installed in this environment.',
    profile: 'node-no-pnpm',
  },
  'incorrect-command': {
    commands: [
      {
        command: 'npm run instal',
        result: {
          exitCode: 1,
          stderr: 'Missing script: "instal"',
        },
      },
    ],
    verify: {
      exitCode: 1,
      stderr: 'tests failed',
    },
    finishOutcome: 'gave_up',
    finishSummary: 'The documented install command does not exist.',
    profile: 'node-npm-only',
  },
  'outdated-version': {
    commands: [
      {
        command: 'npm install',
        result: {
          exitCode: 1,
          stderr: 'Unsupported engine: wanted node 14.x',
        },
      },
      {
        command: 'npm install',
        result: {
          exitCode: 1,
          stderr: 'Unsupported engine: wanted node 14.x',
        },
      },
    ],
    verify: {
      exitCode: 1,
      stderr: 'Unsupported engine: wanted node 14.x',
    },
    finishOutcome: 'gave_up',
    finishSummary: 'The documented Node.js version is not supported.',
  },
  'ambiguous-instructions': {
    commands: [
      {
        command: 'npm install',
        result: { exitCode: 0 },
      },
      {
        command: 'npm install',
        result: { exitCode: 0 },
      },
      {
        command: 'npm install',
        result: { exitCode: 0 },
      },
    ],
    verify: {
      exitCode: 1,
      stderr: 'tests failed',
    },
    finishOutcome: 'gave_up',
    finishSummary: 'The instructions do not say how to verify the setup.',
    persona: 'minimal-node',
  },
}

function resultFor(
  command: string,
  scenario: FixtureScenario,
): CommandResult {
  const commandMatch = scenario.commands.find(entry => entry.command === command)
  if (commandMatch)
    return commandResult(command, commandMatch.result)

  return commandResult(command, scenario.verify)
}

async function runFixture(fixture: FixtureDefinition) {
  const scenario = scenarios[fixture.id]
  if (!scenario)
    throw new Error(`Missing scenario for fixture "${fixture.id}".`)

  const readme = await readFile(join(repoRoot, fixture.root, fixture.docsPath), 'utf8')
  const sandbox = createFakeSandbox({
    exec: command => resultFor(command, scenario),
  })
  const provider = new FakeModelProvider([
    modelResponse({
      toolCalls: scenario.commands.map((entry, index) => createToolCall(
        'bash',
        { command: entry.command },
        `call_1_${index}`,
      )),
    }),
    modelResponse({
      toolCalls: [
        createToolCall('finish', {
          outcome: scenario.finishOutcome,
          summary: scenario.finishSummary,
        }),
      ],
    }),
  ])

  const result = await runVerified({
    spec: {
      goal: fixture.goal,
      docsPath: fixture.docsPath,
      verifyCommand: fixture.verifyCommand,
      maxSteps: 10,
      timeoutMs: 5_000,
      maxCostUsd: 1,
      ...(scenario.profile
        ? { profile: scenario.profile }
        : {}),
      ...(scenario.persona
        ? { persona: scenario.persona }
        : {}),
    },
    sandbox,
    provider,
    docs: readme,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
    clock: () => 1_000,
  })

  return { result, sandbox, scenario }
}

function firstEvidenceEvent(result: Awaited<ReturnType<typeof runVerified>>) {
  return result.trace.events.find(event => event.type === 'tool.result')
    ?? result.trace.events.find(event => event.type === 'tool.call')
}

function analysisResponse(fixture: FixtureDefinition, event: { seq: number, type: string }) {
  return {
    findings: [
      {
        category: fixture.expectedCategory,
        severity: 'high',
        confidence: 0.9,
        title: `${fixture.id} fixture problem`,
        detail: `The ${fixture.id} fixture exposes the planted documentation problem.`,
        suggestion: 'Update the documented setup steps for this project.',
        evidence: [
          {
            seq: event.seq,
            eventType: event.type,
            description: 'Observed while following the fixture documentation.',
          },
        ],
      },
    ],
  }
}

describe('planted README fixtures', () => {
  it('ships four runnable fixture projects with broken READMEs', async () => {
    expect(fixtures.map(fixture => fixture.id).sort()).toEqual([
      'ambiguous-instructions',
      'incorrect-command',
      'missing-prereq',
      'outdated-version',
    ])

    for (const fixture of fixtures) {
      const readme = await readFile(join(repoRoot, fixture.root, fixture.docsPath), 'utf8')
      const packageJson = JSON.parse(
        await readFile(join(repoRoot, fixture.root, 'package.json'), 'utf8'),
      ) as { scripts?: Record<string, string> }

      for (const text of fixture.mustContain)
        expect(readme).toContain(text)
      for (const text of fixture.mustNotContain)
        expect(readme).not.toContain(text)

      expect(packageJson.scripts?.test).toBe('node test.js')
    }
  })

  for (const fixture of fixtures) {
    it(`detects the planted ${fixture.id} problem`, async () => {
      const { result } = await runFixture(fixture)
      const evidenceEvent = firstEvidenceEvent(result)
      if (!evidenceEvent)
        throw new Error(`Fixture "${fixture.id}" produced no tool events.`)

      const provider = new FakeModelProvider([
        modelResponse({
          content: JSON.stringify(analysisResponse(fixture, evidenceEvent)),
        }),
      ])
      const analysis = await analyzeFriction(result.trace, { provider })

      expect(analysis.droppedFindings).toEqual([])
      expect(analysis.findings.some(finding => finding.category === fixture.expectedCategory)).toBe(true)
      for (const signal of fixture.expectedSignals)
        expect(analysis.signalFindings.some(finding => finding.signal === signal)).toBe(true)

      const started = result.events.find(event => event.type === 'run.started')
      if (fixture.id === 'missing-prereq' || fixture.id === 'incorrect-command' || fixture.id === 'ambiguous-instructions') {
        expect(started?.data).toMatchObject({
          profile: {
            id: expect.any(String),
          },
        })
      }
    })
  }
})
