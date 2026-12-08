/**
 * A concrete execution environment used by fixtures and replay/evaluation runs.
 *
 * Profiles model capabilities and environment differences, not prompt personas.
 */
export interface EnvironmentProfile {
  /** Stable identifier used in config/CLI. */
  id: string
  /** Human label shown in reports. */
  name: string
  description: string
  /** Commands expected to be available on PATH. */
  availableCommands: readonly string[]
  /** Commands intentionally missing from PATH. */
  missingCommands: readonly string[]
  /** Environment variables exposed inside the sandbox. */
  env: Readonly<Record<string, string>>
  /** Extra capability notes recorded with the run. */
  capabilities: readonly string[]
}

/**
 * A lightweight persona is a capability/environment selection, not a prompt
 * trick. It maps an evaluation scenario to a concrete environment profile.
 */
export interface Persona {
  id: string
  name: string
  description: string
  profileId: string
  capabilities: readonly string[]
}
