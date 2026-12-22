// Shared e2e constants and the on-disk setup for an azdiffs server under test: a private
// config directory holding a known launch key, and a state file steering the fake `az`.
import { chmodSync, mkdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A valid-looking (43 characters, base64url) but obviously fake launch key. */
export const E2E_LAUNCH_KEY = `e2e-fake-launch-key-${'x'.repeat(23)}`
/** What the fake `az` prints as the access token. */
export const FAKE_ACCESS_TOKEN = 'fake-e2e-access-token'
export const FAKE_AUTHORIZATION = `Bearer ${FAKE_ACCESS_TOKEN}`

/** An obviously fake Personal Access Token, stored for the PAT organization. */
export const FAKE_PAT = 'fake-e2e-personal-access-token'
export const FAKE_PAT_AUTHORIZATION = `Basic ${Buffer.from(`:${FAKE_PAT}`).toString('base64')}`
/** The organization the PAT scenario saves with the PAT method. */
export const PAT_ORGANIZATION = 'fixture-pat-org'

export const FAKE_AZ = join(import.meta.dirname, 'fake-az')
/** Preloaded into a PAT server: answers the CLI's own Azure DevOps calls (`node --import`). */
export const FAKE_AZURE_DEVOPS_PRELOAD = join(import.meta.dirname, 'fake-azure-devops-fetch.mjs')
export const CLI = join(import.meta.dirname, '..', '..', '..', 'cli', 'dist-e2e', 'cli.js')
/** Holds the fake `claude`; on a server's PATH only when it is started with AI tools. */
export const FAKE_AI_TOOLS = join(import.meta.dirname, 'fake-ai')

export type FakeAzMode = 'ok' | 'not-logged-in' | 'failed'

/** What the server's config directory has saved. */
export type SavedSettings = 'azure-cli' | 'pat'

export interface ServerFiles {
  configHome: string
  azState: string
  /** Steers the fake `claude` (see fake-ai/claude). */
  claude: FakeClaudeFiles
  env: Record<string, string>
}

export interface FakeClaudeFiles {
  state: string
  /** One line per summary run. */
  runs: string
  /** The last prompt received. */
  prompt: string
  /** The process id of a slow run. */
  pid: string
}

export type FakeClaudeMode = 'ok' | 'slow'

/**
 * Writes the config directory (0700) with the launch key, the saved settings (all 0600)
 * and the fake `az` state. Idempotent, so every Playwright worker may run it.
 * `azure-cli`: fixture-org (default) and second-fixture-org sign in through the (fake) Azure CLI. `pat`: the PAT
 * organization is the default and has the fake PAT stored.
 *
 * The server's PATH holds only Node (and the system directories), so AI tools installed
 * on the machine never show up; with `aiTools` the fake `claude` is on it too.
 */
export function prepareServerFiles(
  name: string,
  expiresInSeconds = 3600,
  saved: SavedSettings = 'azure-cli',
  aiTools = false,
): ServerFiles {
  const root = join(tmpdir(), `azdiffs-e2e-${name}`)
  const configHome = join(root, 'config')
  const configDir = join(configHome, 'azdiffs')
  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  chmodSync(configDir, 0o700)
  const keyFile = join(configDir, 'launch-key')
  writeFileSync(keyFile, `${E2E_LAUNCH_KEY}\n`, { mode: 0o600 })
  chmodSync(keyFile, 0o600)
  writePrivate(join(configDir, 'config.json'), JSON.stringify(settingsFor(saved)))
  if (saved === 'pat') {
    writePrivate(
      join(configDir, 'credentials.json'),
      JSON.stringify({ version: 1, pats: { [PAT_ORGANIZATION]: FAKE_PAT } }),
    )
  }
  const azState = join(root, 'az-state.json')
  setFakeAz(azState, 'ok', expiresInSeconds)
  const claude: FakeClaudeFiles = {
    state: join(root, 'claude-state.json'),
    runs: join(root, 'claude-runs'),
    prompt: join(root, 'claude-prompt'),
    pid: join(root, 'claude-pid'),
  }
  setFakeClaude(claude, 'ok')
  return {
    configHome,
    azState,
    claude,
    env: {
      XDG_CONFIG_HOME: configHome,
      AZDIFFS_AZ_PATH: FAKE_AZ,
      AZDIFFS_FAKE_AZ_STATE: azState,
      FAKE_CLAUDE_STATE: claude.state,
      ...serverPath(root, aiTools),
    },
  }
}

/** A PATH with Node and the system directories only (plus the fake AI tools). */
function serverPath(root: string, aiTools: boolean): { PATH?: string } {
  if (process.platform === 'win32') return {}
  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  // Every Playwright worker runs this for the shared server: keep a correct link.
  const node = join(bin, 'node')
  if (readlinkOrNull(node) !== process.execPath) {
    rmSync(node, { force: true })
    try {
      symlinkSync(process.execPath, node)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
    }
  }
  return { PATH: [...(aiTools ? [FAKE_AI_TOOLS] : []), bin, '/usr/bin', '/bin'].join(':') }
}

function readlinkOrNull(path: string): string | null {
  try {
    return readlinkSync(path)
  } catch {
    return null
  }
}

/**
 * Sets the fake `claude`'s mode and its answer to "Analyze changes" (JSON unless it is a
 * text), and clears its run count and the last slow run's id.
 */
export function setFakeClaude(files: FakeClaudeFiles, mode: FakeClaudeMode, guide?: unknown): void {
  const { runs, prompt, pid } = files
  const answer = typeof guide === 'string' ? guide : JSON.stringify(guide)
  writeFileSync(files.state, JSON.stringify({ mode, runs, prompt, pid, guide: answer ?? null }))
  writeFileSync(files.runs, '')
  rmSync(files.pid, { force: true })
}

function writePrivate(path: string, contents: string): void {
  writeFileSync(path, contents, { mode: 0o600 })
  chmodSync(path, 0o600)
}

function settingsFor(saved: SavedSettings): unknown {
  return saved === 'azure-cli'
    ? {
        version: 1,
        defaultOrganization: 'fixture-org',
        organizations: {
          'fixture-org': { project: null, auth: { method: 'azure-cli', tenant: null } },
          // The inbox shows both; this one starts on its default project.
          'second-fixture-org': {
            project: 'Second Project',
            auth: { method: 'azure-cli', tenant: null },
          },
        },
      }
    : {
        version: 1,
        defaultOrganization: PAT_ORGANIZATION,
        organizations: { [PAT_ORGANIZATION]: { project: null, auth: { method: 'pat' } } },
      }
}

export function setFakeAz(azState: string, mode: FakeAzMode, expiresInSeconds = 3600): void {
  writeFileSync(azState, JSON.stringify({ mode, expiresInSeconds }))
}
