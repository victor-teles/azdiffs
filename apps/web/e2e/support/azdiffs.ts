// Starts a dedicated azdiffs server (the built CLI under Node) for tests that change the
// fake Azure CLI's behavior while it runs, so they cannot disturb the shared server.
import { type ChildProcess, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import {
  CLI,
  FAKE_AZURE_DEVOPS_PRELOAD,
  FAKE_PAT_AUTHORIZATION,
  type FakeAzMode,
  type FakeClaudeFiles,
  type FakeClaudeMode,
  prepareServerFiles,
  type SavedSettings,
  setFakeAz,
  setFakeClaude,
} from './env.ts'

export interface DedicatedServer {
  origin: string
  setAz(mode: FakeAzMode): void
  /** The fake `claude`'s files (on PATH only with `aiTools`). */
  claude: FakeClaudeFiles
  /** `guide`: what it answers to "Analyze changes". */
  setClaude(mode: FakeClaudeMode, guide?: unknown): void
  stop(): Promise<void>
}

export async function startAzdiffs(
  name: string,
  saved: SavedSettings = 'azure-cli',
  { aiTools = false }: { aiTools?: boolean } = {},
): Promise<DedicatedServer> {
  // Tokens that expire within the refresh window make the server ask `az` every time.
  const expiresInSeconds = 120
  const files = prepareServerFiles(name, expiresInSeconds, saved, aiTools)
  const port = await freePort()
  // A PAT server validates its token on start; the preload answers that call so the
  // test never reaches the network.
  const preload = saved === 'pat' ? ['--import', FAKE_AZURE_DEVOPS_PRELOAD] : []
  const child = spawn(
    process.execPath,
    [...preload, CLI, '--web', '--no-open', '--port', String(port)],
    {
      env: {
        ...process.env,
        ...files.env,
        AZDIFFS_E2E_EXPECTED_AUTHORIZATION: FAKE_PAT_AUTHORIZATION,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  await waitFor(child, 'azdiffs is serving')
  return {
    origin: `http://127.0.0.1:${port}`,
    setAz: (mode) => setFakeAz(files.azState, mode, expiresInSeconds),
    claude: files.claude,
    setClaude: (mode, guide) => setFakeClaude(files.claude, mode, guide),
    stop: () => stop(child),
  }
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function waitFor(child: ChildProcess, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`azdiffs did not start:\n${output}`)), 15_000)
    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8')
      if (output.includes(text)) {
        clearTimeout(timer)
        resolve()
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`azdiffs exited with ${code}:\n${output}`))
    })
  })
}

function stop(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve()
    child.once('exit', () => resolve())
    child.kill('SIGTERM')
  })
}
