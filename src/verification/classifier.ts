import type { RunOutcome } from '../core/outcome'
import type { VerificationResult, VerificationStatus } from './verifier'

/**
 * The final outcome plus enough context to explain why verification did or did
 * not agree with the agent's self-reported outcome.
 */
export interface OutcomeClassification {
  outcome: RunOutcome
  agentOutcome: RunOutcome
  verificationStatus: VerificationStatus
  /**
   * True when the agent's claim and the verification result disagree. The
   * verification result still wins; this flag only preserves that the agent
   * was wrong about its own work.
   */
  inconsistent: boolean
  reason: string
}

function classify(
  outcome: RunOutcome,
  agentOutcome: RunOutcome,
  verificationStatus: VerificationStatus,
  inconsistent: boolean,
  reason: string,
): OutcomeClassification {
  return {
    outcome,
    agentOutcome,
    verificationStatus,
    inconsistent,
    reason,
  }
}

/**
 * Applies the truth table:
 *
 * - Verification passed: the run succeeded, even if the agent gave up.
 * - Verification failed: the agent's success claim is overridden to `failed`;
 *   a genuine give-up stays `gave_up`.
 * - Verification infrastructure failed: the result is `inconclusive`.
 */
export function classifyOutcome(
  agentOutcome: RunOutcome,
  verification: VerificationResult,
): OutcomeClassification {
  if (verification.status === 'error') {
    return classify(
      'inconclusive',
      agentOutcome,
      verification.status,
      false,
      verification.error
        ? `Verification could not run: ${verification.error}`
        : 'Verification could not run.',
    )
  }

  if (verification.status === 'passed') {
    if (agentOutcome === 'success') {
      return classify(
        'success',
        agentOutcome,
        verification.status,
        false,
        'The agent claimed success and verification passed.',
      )
    }

    return classify(
      'success',
      agentOutcome,
      verification.status,
      true,
      `The agent claimed "${agentOutcome}" but verification passed.`,
    )
  }

  if (agentOutcome === 'success') {
    return classify(
      'failed',
      agentOutcome,
      verification.status,
      true,
      'The agent claimed success but verification failed.',
    )
  }

  if (agentOutcome === 'gave_up') {
    return classify(
      'gave_up',
      agentOutcome,
      verification.status,
      false,
      'The agent gave up and verification failed.',
    )
  }

  return classify(
    'failed',
    agentOutcome,
    verification.status,
    false,
    'Verification failed.',
  )
}
