import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const noteIndex = fileURLToPath(new URL('../nitro-note-index/src/', import.meta.url))

export default defineConfig({
  resolve: {
    // The playground's Search screen uses the note index from its source. Its
    // `effect` import must be this package's copy, or there are two Effects.
    alias: [{ find: /^nitro-note-index\/(.*)$/, replacement: `${noteIndex}$1` }],
    dedupe: ['effect'],
  },
  test: {
    // Plain Node: no DOM. The fake phone installs `nitroLayout` before any test imports the host.
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
  },
})
