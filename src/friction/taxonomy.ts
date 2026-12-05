import { z } from 'zod'

/**
 * The fixed friction vocabulary. Findings may only use one of these
 * categories, so reports stay comparable across runs and models.
 */
export const FRICTION_CATEGORIES = [
  'missing_prerequisite',
  'incorrect_command',
  'ambiguous_instruction',
  'undocumented_step',
  'environment_mismatch',
  'agent_misunderstanding',
  'infrastructure_failure',
] as const

export type FrictionCategory = (typeof FRICTION_CATEGORIES)[number]

export const frictionCategorySchema = z.enum(FRICTION_CATEGORIES)

export interface FrictionCategoryInfo {
  label: string
  description: string
}

export const FRICTION_CATEGORY_INFO: Record<FrictionCategory, FrictionCategoryInfo> = {
  missing_prerequisite: {
    label: 'Missing prerequisite',
    description: 'The documentation assumes a tool, service, or permission that the environment does not have.',
  },
  incorrect_command: {
    label: 'Incorrect or outdated command',
    description: 'A documented command fails, or its flags, package name, or version are out of date.',
  },
  ambiguous_instruction: {
    label: 'Ambiguous instruction',
    description: 'The documentation leaves a choice or ordering unclear, so the same step is retried or interpreted differently.',
  },
  undocumented_step: {
    label: 'Undocumented step',
    description: 'A required step is missing from the documentation, forcing discovery from errors or source files.',
  },
  environment_mismatch: {
    label: 'Environment mismatch',
    description: 'The instructions assume an OS, shell, runtime version, or network condition that differs from the run.',
  },
  agent_misunderstanding: {
    label: 'Agent misunderstanding',
    description: 'The agent misread clear documentation or ignored an available instruction.',
  },
  infrastructure_failure: {
    label: 'Sandbox or infrastructure failure',
    description: 'The sandbox, model provider, or harness failed before the documentation could be evaluated.',
  },
}

/**
 * Infrastructure failures are tracked alongside friction but must not be
 * counted as documentation problems.
 */
export function isInfrastructureCategory(category: FrictionCategory): boolean {
  return category === 'infrastructure_failure'
}

export function describeCategoriesForPrompt(): string {
  return FRICTION_CATEGORIES
    .map(category => `- ${category}: ${FRICTION_CATEGORY_INFO[category].description}`)
    .join('\n')
}
