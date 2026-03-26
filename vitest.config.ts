import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      // Only track coverage for source files, not entry-point scripts or type-only files
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/index.ts',           // entry-point scripts (start servers/processes)
        'src/adapters/provider.ts',  // interface declaration only — no executable code
        'src/shared/logger.ts',      // interface declaration only — no executable code
      ],
    },
  },
})
