import { homedir } from 'node:os'
import { getAzCliAccessToken } from '@azdiffs/azure-devops/az-cli'
import packageJson from '../package.json' with { type: 'json' }
import { createSummarizer, runVersion } from './ai/run-tool.ts'
import { createToolDetector } from './ai/tools.ts'
import { configDirectory } from './config-dir.ts'
import { readRepository } from './git-repository.ts'
import { loadOrCreateLaunchKey } from './launch-key.ts'
import { openBrowser } from './open-browser.ts'
import { run } from './run.ts'
import { createSettingsStore } from './settings.ts'

export interface MainOptions {
  argv: readonly string[]
  /** Directory holding the built interface, or null to serve only `/api` (development). */
  webRoot: string | null
  /** The origin to print and open instead of the server's own (development: the Vite server). */
  publicOrigin?: string
}

/** Runs the CLI as a process: prints, sets the exit code, and stops cleanly on Ctrl+C. */
export async function main(options: MainOptions): Promise<void> {
  const env = process.env
  const azPath = env.AZDIFFS_AZ_PATH
  const configDir = configDirectory(env, process.platform, homedir())
  const interactive = process.stdin.isTTY === true && process.stdout.isTTY === true
  const result = await run(options.argv, {
    version: packageJson.version,
    webRoot: options.webRoot,
    stdout: (line) => process.stdout.write(`${line}\n`),
    stderr: (line) => process.stderr.write(`${line}\n`),
    openBrowser: (url) => openBrowser(url),
    env,
    getAzCliToken: (tenant) =>
      getAzCliAccessToken({
        tenant,
        executable: azPath !== undefined && azPath.length > 0 ? azPath : null,
      }),
    loadLaunchKey: () => loadOrCreateLaunchKey(configDir),
    settings: createSettingsStore(configDir),
    terminal: interactive ? { input: process.stdin, output: process.stdout } : null,
    statusOutput: process.stdout.isTTY === true ? process.stdout : null,
    publicOrigin: options.publicOrigin ?? null,
    readRepository: () => readRepository({ cwd: process.cwd() }),
    ai: {
      detectTools: createToolDetector({
        env,
        platform: process.platform,
        runVersion: runVersion(env),
      }),
      summarize: createSummarizer({
        env,
        log: (line) => process.stderr.write(`${line}\n`),
      }),
    },
  })

  if (result.kind === 'exit') {
    process.exitCode = result.code
    return
  }

  const stop = (): void => {
    void result.server.close().then(() => process.exit(0))
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
