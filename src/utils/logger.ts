import pc from 'picocolors'

const label = pc.dim('[greenhorn]')

/**
 * Human-readable logs go to stderr so stdout stays machine-readable.
 */
export const logger = {
  info(message: string): void {
    console.error(`${label} ${message}`)
  },
  warn(message: string): void {
    console.error(`${label} ${pc.yellow('warn')} ${message}`)
  },
  error(message: string): void {
    console.error(`${label} ${pc.red('error')} ${message}`)
  },
}
