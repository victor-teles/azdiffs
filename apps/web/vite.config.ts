import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const GRAMMARS = fileURLToPath(new URL('./src/lib/diffs/grammars.ts', import.meta.url))

/**
 * The diff engine can load every Shiki grammar and theme, a second highlighter, and a
 * WebAssembly regex engine, each as its own chunks (about 17 MB). azdiffs uses the
 * Shiki JavaScript engine with the themes of lib/diffs/syntax-themes.ts (each its own lazy
 * chunk, registered in lib/diffs/worker-pool.tsx) and the grammars in grammars.ts, so the
 * engine's other entry points get stubs that are never called. The worker never resolves grammars (they arrive pre-resolved), so it
 * gets an empty grammar map.
 */
const STUBS: Readonly<Record<string, string>> = {
  'shiki/langs#worker': 'export const bundledLanguages = {}',
  '@pierre/theming/themes': 'export const themes = { getTheme: () => undefined }',
  '@pierre/highlights/themes/loader': 'export const themes = {}',
  'shiki/wasm': `export default () => { throw new Error('azdiffs ships the JavaScript regex engine only') }`,
  '@pierre/highlights': `const unavailable = () => { throw new Error('azdiffs ships the Shiki highlighter only') }
export const codeToTokens = unavailable
export const isSupportedLanguage = () => false
export const registerLanguages = unavailable
export class LiveTokenizer { constructor() { unavailable() } }`,
}
const STUB_PREFIX = '\0azdiffs-stub:'

function shippedHighlighting(): Plugin {
  return {
    name: 'azdiffs:shipped-highlighting',
    enforce: 'pre',
    resolveId(source, importer) {
      if (importer === undefined || !importer.includes('@pierre/diffs')) return null
      if (source === 'shiki/langs') {
        return importer.includes('/worker/') ? `${STUB_PREFIX}shiki/langs#worker` : GRAMMARS
      }
      return source in STUBS ? `${STUB_PREFIX}${source}` : null
    },
    load(id) {
      return id.startsWith(STUB_PREFIX) ? (STUBS[id.slice(STUB_PREFIX.length)] ?? null) : null
    },
  }
}

/** Must match DEV_API_PORT in apps/cli/src/dev.ts. */
const DEV_API_PORT = 4748

export default defineConfig(({ mode }) => {
  // The diff fixture page ships only in development and in e2e builds (VITE_E2E=1).
  const fixtures = mode === 'development' || process.env.VITE_E2E === '1'

  return {
    plugins: [
      shippedHighlighting(),
      tanstackRouter({ target: 'react', autoCodeSplitting: true }),
      react(),
      tailwindcss(),
    ],
    define: {
      __AZDIFFS_FIXTURES__: JSON.stringify(fixtures),
    },
    worker: {
      format: 'es',
      plugins: () => [shippedHighlighting()],
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        // changeOrigin: false keeps the browser's Host header, which the CLI server checks.
        '/api': { target: `http://127.0.0.1:${DEV_API_PORT}`, changeOrigin: false },
      },
    },
    build: {
      sourcemap: false,
    },
  }
})
