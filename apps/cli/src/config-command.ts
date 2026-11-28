// `azdiffs config`: shows saved settings (never secrets) and `--remove <org>`.
import { describeSignIn } from './credentials.ts'
import { sanitizeTerminalText } from './prompts/sanitize.ts'
import {
  isSettingsFileError,
  type Settings,
  type SettingsStore,
  withoutOrganization,
} from './settings.ts'

export interface ConfigDependencies {
  store: SettingsStore
  stdout(line: string): void
  stderr(line: string): void
}

/** Runs `azdiffs config [--remove <org>]` and returns the exit code. */
export async function runConfig(remove: string | null, deps: ConfigDependencies): Promise<number> {
  let settings: Settings
  try {
    settings = await deps.store.load()
  } catch (error) {
    if (!isSettingsFileError(error)) throw error
    deps.stderr(`${error.message}. Run azdiffs setup in a terminal to replace it.`)
    return 1
  }

  if (remove !== null) return removeOrganization(settings, remove, deps)

  for (const warning of await deps.store.permissionWarnings()) deps.stderr(`Warning: ${warning}`)
  for (const line of describeSettings(settings, deps.store)) deps.stdout(line)
  return 0
}

async function removeOrganization(
  settings: Settings,
  organization: string,
  deps: ConfigDependencies,
): Promise<number> {
  const name = organization.toLowerCase()
  if (!settings.organizations.has(name) && !settings.tokens.has(name)) {
    deps.stderr(`${name} is not saved. Run azdiffs config to see what is.`)
    return 1
  }
  const hadToken = settings.tokens.has(name)
  const next = withoutOrganization(settings, name)
  for (const warning of await deps.store.save(next)) deps.stderr(`Warning: ${warning}`)
  deps.stdout(`Removed ${name}${hadToken ? ' and its stored token' : ''}.`)
  deps.stdout(
    next.defaultOrganization === null
      ? 'No organization is saved now. Run: npx azdiffs setup'
      : `Default organization: ${next.defaultOrganization}`,
  )
  return 0
}

/** What `azdiffs config` prints. Tokens appear only as the word `stored` or `missing`. */
export function describeSettings(
  settings: Settings,
  paths: Pick<SettingsStore, 'configPath' | 'credentialsPath'>,
): string[] {
  const lines = [`Settings: ${paths.configPath}`, `Tokens:   ${paths.credentialsPath}`]
  if (settings.organizations.size === 0) {
    lines.push('', 'Nothing is saved yet. Run: npx azdiffs setup')
    return lines
  }
  lines.push(`Default organization: ${settings.defaultOrganization ?? '(none)'}`)
  const entries = [...settings.organizations.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [name, entry] of entries) {
    lines.push('', `${name}${name === settings.defaultOrganization ? ' (default)' : ''}`)
    lines.push(
      `  project: ${entry.project === null ? 'all projects' : sanitizeTerminalText(entry.project)}`,
    )
    lines.push(`  sign-in: ${describeSignIn(entry, settings.tokens.has(name))}`)
  }
  return lines
}
