import { main } from './main.ts'

/** Must match the `/api` proxy target in apps/web/vite.config.ts. */
export const DEV_API_PORT = 4748
/** The Vite dev server (apps/web/vite.config.ts), which serves the page and proxies /api here. */
const DEV_PAGE_ORIGIN = 'http://127.0.0.1:5173'

// Development: serve only /api from source and print the Vite page URL with the launch key.
// Without a pull request URL it opens the home page (`--web`), as before the picker existed.
const extra = process.argv.slice(2)
const hasUrl = extra.some((arg) => /^(https?:\/\/|\/)/i.test(arg))
await main({
  argv: ['--no-open', '--port', String(DEV_API_PORT), ...(hasUrl ? [] : ['--web']), ...extra],
  webRoot: null,
  publicOrigin: DEV_PAGE_ORIGIN,
})
