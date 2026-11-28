import { availableParallelism } from 'node:os'
import { defineConfig, devices } from '@playwright/test'
import { prepareServerFiles } from './e2e/support/env.ts'

/** A port that is not the default 4747, so tests never collide with a running azdiffs. */
const PORT = 4799

// The shared server signs in through the fake Azure CLI (e2e/support/fake-az) and keeps
// its launch key in a temporary config directory, so tests never touch the machine's
// real `az login` session or ~/.config. Every worker re-evaluates this file; the setup
// is idempotent.
const server = prepareServerFiles(`shared-${PORT}`)

/**
 * One test keeps about four threads busy while a pull request loads: the page's main
 * thread plus the diff engine's highlighter pool (min(3, cores - 1) workers, each
 * starting Shiki), next to the azdiffs server and the browser's own processes.
 * Playwright's default (half the cores) oversubscribed an 8-core machine: first renders
 * took over 5 s and readiness checks timed out at random. A quarter of the cores keeps
 * the same wall time (measured: 35 s with 2 workers, 35 s with 3, 41 s with 4) with
 * per-test times well inside the timeouts. `--workers` still overrides it.
 */
const WORKERS = Math.max(1, Math.floor(availableParallelism() / 4))

// Runs against the built CLI under plain Node. `bun run e2e` at the repository root
// first runs the build:e2e tasks (VITE_E2E=1, output in dist-e2e/) so the /dev/diff
// fixture page is included without touching the published dist/.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers: WORKERS,
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // The page follows the browser's language; the specs read English unless they set one.
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'en-US' } }],
  webServer: {
    command: `node ../cli/dist-e2e/cli.js --web --no-open --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    env: server.env,
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
