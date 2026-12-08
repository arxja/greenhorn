import type { EnvironmentProfile, Persona } from './types'

/**
 * Built-in profiles used by fixtures and local evaluation. They describe what
 * the environment can do; they do not inject persona prompting.
 */
export const builtinProfiles: readonly EnvironmentProfile[] = [
  {
    id: 'node-pnpm',
    name: 'Node.js with pnpm',
    description: 'Node.js and pnpm are available globally.',
    availableCommands: ['node', 'npm', 'pnpm'],
    missingCommands: [],
    env: {
      GREENHORN_PROFILE: 'node-pnpm',
      GREENHORN_CAPABILITIES: 'node,pnpm',
    },
    capabilities: ['node', 'pnpm'],
  },
  {
    id: 'node-no-pnpm',
    name: 'Node.js without pnpm',
    description: 'Node.js is available, but pnpm is not installed globally.',
    availableCommands: ['node', 'npm', 'npx'],
    missingCommands: ['pnpm', 'corepack'],
    env: {
      GREENHORN_PROFILE: 'node-no-pnpm',
      GREENHORN_CAPABILITIES: 'node',
    },
    capabilities: ['node'],
  },
  {
    id: 'node-npm-only',
    name: 'Node.js with npm only',
    description: 'A minimal Node.js setup with npm but no pnpm/yarn global tooling.',
    availableCommands: ['node', 'npm'],
    missingCommands: ['pnpm', 'yarn', 'corepack'],
    env: {
      GREENHORN_PROFILE: 'node-npm-only',
      GREENHORN_CAPABILITIES: 'node,npm',
    },
    capabilities: ['node', 'npm'],
  },
]

/**
 * Personas are capability selections. They deliberately avoid elaborate role
 * prompting; the evaluation difference comes from the environment profile.
 */
export const builtinPersonas: readonly Persona[] = [
  {
    id: 'baseline',
    name: 'Baseline developer',
    description: 'A developer on the default Node.js environment with pnpm available.',
    profileId: 'node-pnpm',
    capabilities: ['node', 'pnpm', 'generalist'],
  },
  {
    id: 'minimal-node',
    name: 'Developer on a minimal Node.js machine',
    description: 'A developer with Node.js and npm but no global pnpm or corepack.',
    profileId: 'node-no-pnpm',
    capabilities: ['node', 'npm', 'no-global-package-manager'],
  },
]

export function resolveBuiltinProfile(id: string): EnvironmentProfile | undefined {
  return builtinProfiles.find(profile => profile.id === id)
}

export function resolveBuiltinPersona(id: string): Persona | undefined {
  return builtinPersonas.find(persona => persona.id === id)
}

export interface ProfileSelection {
  profile?: EnvironmentProfile
  persona?: Persona
}

/**
 * Resolves an explicit profile or the profile implied by a persona. An
 * explicit profile wins over the persona's default profile.
 */
export function resolveProfileSelection(
  profileId: string | undefined,
  personaId: string | undefined,
): ProfileSelection {
  const persona = personaId
    ? resolveBuiltinPersona(personaId)
    : undefined
  const resolvedProfileId = profileId ?? persona?.profileId
  const profile = resolvedProfileId
    ? resolveBuiltinProfile(resolvedProfileId)
    : undefined

  return {
    ...(profile
      ? { profile }
      : {}),
    ...(persona
      ? { persona }
      : {}),
  }
}
