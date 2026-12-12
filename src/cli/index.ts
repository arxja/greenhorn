#!/usr/bin/env node
import { defineCommand, runMain } from 'citty'
import { ciCommand } from './commands/ci'
import { replayCommand } from './commands/replay'
import { reportCommand } from './commands/report'
import { runCommand } from './commands/run'

export const mainCommand = defineCommand({
  meta: {
    name: 'greenhorn',
    description: 'Measure how hard it is to follow your project documentation',
  },
  subCommands: {
    run: runCommand,
    report: reportCommand,
    replay: replayCommand,
    ci: ciCommand,
  },
})

export async function runCli(rawArgs?: string[]): Promise<void> {
  await runMain(mainCommand, { rawArgs })
}
