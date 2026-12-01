#!/usr/bin/env node
import { defineCommand, runMain } from 'citty'
import { runCommand } from './commands/run'

export const mainCommand = defineCommand({
  meta: {
    name: 'greenhorn',
    description: 'Measure how hard it is to follow your project documentation',
  },
  subCommands: {
    run: runCommand,
  },
})

export async function runCli(rawArgs?: string[]): Promise<void> {
  await runMain(mainCommand, { rawArgs })
}
