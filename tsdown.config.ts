import { defineConfig } from 'tsdown'
import { StaleGuardRecorder } from 'tsdown-stale-guard'

export default defineConfig({
  entry: ['src/index.ts'],
  dts: true,
  exports: {
    bin: {
      greenhorn: 'src/index.ts',
      gn: 'src/index.ts',
    },
  },
  publint: true,
  plugins: [
    StaleGuardRecorder(),
  ],
})
