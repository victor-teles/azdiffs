import { main } from './main.ts'

/** Must match the `/api` proxy target in apps/web/vite.config.ts. */
export const DEV_API_PORT = 4748
/** The Vite dev server (apps/web/vite.config.ts), which serves the page and proxies /api here. */
const DEV_PAGE_ORIGIN = 'http://127.0.0.1:5173'

// Development: serve only /api from source and print the Vite page URL with the launch key.
// Without a pull request (a URL, `<repo> <id>` or `<id>`) it opens the home page (`--web`),
// as before the picker existed.
const extra = process.argv.slice(2)
const VALUE_FLAGS = new Set(['-p', '--port', '--tenant', '--org', '--project'])
const hasPullRequest = extra.some(
  (arg, index) => !arg.startsWith('-') && !VALUE_FLAGS.has(extra[index - 1] ?? ''),
)
await main({
  argv: [
    '--no-open',
    '--port',
    String(DEV_API_PORT),
    ...(hasPullRequest ? [] : ['--web']),
    ...extra,
  ],
  webRoot: null,
  publicOrigin: DEV_PAGE_ORIGIN,
})
