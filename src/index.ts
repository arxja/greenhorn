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
export * from './sandbox/cleanup'
export * from './sandbox/errors'
export * from './sandbox/factory'
export * from './sandbox/filter'
export * from './sandbox/limits'
export * from './sandbox/types'
export * from './utils/id'

// The package is both a library and the `greenhorn` / `gn` executable.
if (import.meta.main)
  void runCli()
