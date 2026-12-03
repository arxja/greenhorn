/**
 * The Node image ships Node.js, pnpm, and the usual Linux command-line tools.
 * It is deliberately separate from the local Docker image so each provider can
 * be updated independently.
 */
export const DEFAULT_VERCEL_IMAGE = 'vercel/sandbox/node:24'

/**
 * Returns the managed image to boot, or the caller's explicit override.
 */
export function resolveVercelImage(image?: string): string {
  const override = image?.trim()
  return override || DEFAULT_VERCEL_IMAGE
}
