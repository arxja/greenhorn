#!/usr/bin/env node

import { runCli } from './cli'

export * from './cli'
export * from './cli/commands/run'
export * from './cli/options/parse-run-args'
export * from './core/config'
export * from './core/errors'
export * from './core/outcome'
export * from './core/run-spec'
export * from './events/schema'

// The package is both a library and the `greenhorn` / `gn` executable.
if (import.meta.main)
  void runCli()
