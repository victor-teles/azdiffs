// `azdiffs setup`: the interactive wizard and the non-interactive path. Besides
// credentials.ts, this is the only module that knows the two sign-in methods apart.
import {
  createAzureDevOpsClient,
  type FetchLike,
  getAuthenticatedUser,
  isAzureDevOpsError,
  listProjects,
  looksLikePersonalAccessToken,
  type Project,
} from '@azdiffs/azure-devops'
import { type AzCliToken, isValidTenant } from '@azdiffs/azure-devops/az-cli'
import type { AuthMethodChoice, SetupOptions } from './args.ts'
import { azureCliFailureLine, type Credentials, createCredentials } from './credentials.ts'
import { isPromptCancelled, type Prompts, sanitizeTerminalText } from './prompts/index.ts'
import {
  type AuthSettings,
  findOrganization,
  isSettingsFileError,
  parseOrganizationInput,
  type Settings,
  type SettingsStore,
  withOrganization,
} from './settings.ts'

export interface SetupDependencies {
  /** Prompts bound to the terminal, or null when there is no interactive terminal. */
  prompts: Prompts | null
  stdout(line: string): void
  stderr(line: string): void
  /** Read for `AZDIFFS_PAT`. */
  env: Readonly<Record<string, string | undefined>>
  store: SettingsStore
  getAzCliToken(tenant: string | null): Promise<AzCliToken>
  fetch?: FetchLike
}

export type SetupResult =
  | { kind: 'saved'; settings: Settings; organization: string }
  | { kind: 'exit'; code: number }

export const PAT_ENV = 'AZDIFFS_PAT'
export const CANCELLED_EXIT_CODE = 130

export const PAT_SCOPES = [
  'Code: Read & write (to comment, vote, edit and complete pull requests)',
  'Code: Read (enough for read-only use)',
  'Work Items: Read & write (optional: shows work item titles and lets you link work items)',
] as const

const METHOD_NAMES: Record<AuthMethodChoice, string> = {
  'azure-cli': 'Azure CLI',
  pat: 'Personal Access Token',
}

export function tokenPageUrl(organization: string): string {
  return `https://dev.azure.com/${encodeURIComponent(organization)}/_usersSettings/tokens`
}

export function patRefusedMessage(organization: string): string {
  return `That token was not accepted. Check that it belongs to ${organization}, has not expired, and includes Code (Read).`
}

/** Runs setup. Nothing is saved unless sign-in was verified and every step was answered. */
export async function runSetup(
  options: SetupOptions,
  deps: SetupDependencies,
): Promise<SetupResult> {
  const prompts = deps.prompts !== null && !hasEveryValue(options, deps.env) ? deps.prompts : null
  try {
    return prompts === null
      ? await nonInteractiveSetup(options, deps)
      : await wizard(options, deps, prompts)
  } catch (error) {
    if (!isPromptCancelled(error)) throw error
    deps.stderr('Setup cancelled. Nothing was saved.')
    return { kind: 'exit', code: CANCELLED_EXIT_CODE }
  }
}

function patFromEnv(env: SetupDependencies['env']): string | null {
  const value = env[PAT_ENV]?.trim()
  return value === undefined || value.length === 0 ? null : value
}

function hasEveryValue(options: SetupOptions, env: SetupDependencies['env']): boolean {
  return (
    options.organization !== null &&
    options.auth !== null &&
    options.project !== undefined &&
    (options.auth !== 'pat' || patFromEnv(env) !== null)
  )
}

/** Loads the saved settings; an invalid file is reported and only replaced when the user agrees. */
async function loadForSetup(
  deps: SetupDependencies,
  prompts: Prompts | null,
): Promise<Settings | null> {
  try {
    return await deps.store.load()
  } catch (error) {
    if (!isSettingsFileError(error)) throw error
    deps.stderr(`${error.message}.`)
    if (prompts === null) {
      deps.stderr('Fix or delete it, or run azdiffs setup in a terminal to replace it.')
      return null
    }
    const replace = await prompts.select({
      message: 'Replace it with the settings you enter now?',
      items: [
        { label: 'Replace it', value: true },
        { label: 'Cancel', value: false },
      ],
    })
    if (!replace) {
      deps.stderr('Nothing was changed.')
      return null
    }
    return deps.store.load({ replaceInvalid: true })
  }
}

interface Verified {
  displayName: string
  projects: Project[]
}

type Attempt =
  | { kind: 'ok'; verified: Verified }
  /** The Azure CLI could not produce a token. */
  | { kind: 'az-failed'; line: string }
  /** Azure DevOps refused the credential for this organization. */
  | { kind: 'refused' }
  | { kind: 'failed'; line: string }

/**
 * Validates a credential through `credentialSourceFor`, as every other caller gets it:
 * `connectionData` must name a non-anonymous user and the project list must be readable.
 */
async function attemptSignIn(
  organization: string,
  candidate: Settings,
  credentials: Credentials,
  fetch: FetchLike | undefined,
): Promise<Attempt> {
  const source = credentials.credentialSourceFor(organization, candidate)
  if (source.method === 'azure-cli') {
    try {
      await source.getToken()
    } catch (error) {
      return { kind: 'az-failed', line: azureCliFailureLine(error) }
    }
  }
  try {
    const { authorization } = await source.getAuthorization()
    const client = createAzureDevOpsClient({
      organization,
      getAuthorization: () => authorization,
      ...(fetch === undefined ? {} : { fetch }),
    })
    const user = await getAuthenticatedUser(client)
    const projects = await listProjects(client)
    return { kind: 'ok', verified: { displayName: user.displayName, projects } }
  } catch (error) {
    if (isAzureDevOpsError(error, 'unauthorized')) return { kind: 'refused' }
    const reason = error instanceof Error ? sanitizeTerminalText(error.message) : 'unknown error'
    return { kind: 'failed', line: `Could not sign in to ${organization}: ${reason}` }
  }
}

function candidateSettings(
  settings: Settings,
  organization: string,
  auth: AuthSettings,
  token: string | null,
): Settings {
  return withOrganization(
    settings,
    organization,
    { project: null, auth },
    { token, makeDefault: false },
  )
}

interface SignedIn {
  auth: AuthSettings
  token: string | null
  verified: Verified
}

async function wizard(
  options: SetupOptions,
  deps: SetupDependencies,
  prompts: Prompts,
): Promise<SetupResult> {
  const settings = await loadForSetup(deps, prompts)
  if (settings === null) return { kind: 'exit', code: 1 }
  const credentials = createCredentials({ getAzCliToken: deps.getAzCliToken })

  // 1. Organization.
  const organization =
    options.organization ??
    parseOrganizationInput(
      await prompts.text({
        message: 'Organization',
        initial: settings.defaultOrganization ?? '',
        validate: (value) =>
          parseOrganizationInput(value) === null
            ? 'Enter an organization name, https://dev.azure.com/<name>, or <name>.visualstudio.com.'
            : null,
      }),
    )
  // The validator above guarantees a name.
  if (organization === null) return { kind: 'exit', code: 1 }
  const existing = findOrganization(settings, organization)

  // 2–3. Sign-in method and verification. A failure returns to the method question.
  let presetMethod = options.auth
  let envToken = patFromEnv(deps.env)
  let tenant =
    options.tenant ?? (existing?.auth.method === 'azure-cli' ? existing.auth.tenant : null)
  let signedIn: SignedIn | null = null
  while (signedIn === null) {
    const method: AuthMethodChoice =
      presetMethod ??
      (await prompts.select<AuthMethodChoice>({
        message: 'Sign-in method',
        items: [
          {
            label: 'Azure CLI (uses your "az login" session; nothing is stored)',
            value: 'azure-cli',
          },
          { label: 'Personal Access Token (stored on this computer)', value: 'pat' },
        ],
        initial: (value) => value === (existing?.auth.method ?? 'azure-cli'),
        summary: (item) => METHOD_NAMES[item.value],
      }))
    presetMethod = null

    if (method === 'azure-cli') {
      const result = await azureCliStep(organization, tenant, settings, credentials, deps, prompts)
      if (result !== null) {
        signedIn = result
        tenant = result.auth.method === 'azure-cli' ? result.auth.tenant : null
      }
    } else {
      deps.stdout(`Create a token at ${tokenPageUrl(organization)} with these scopes:`)
      for (const scope of PAT_SCOPES) deps.stdout(`  - ${scope}`)
      let token = envToken
      envToken = null
      if (token !== null) {
        deps.stdout(`Using the token from ${PAT_ENV}.`)
      } else {
        token = await prompts.secret({
          message: 'Personal Access Token',
          validate: (value) =>
            value.length === 0 ? 'Paste the token, or press Ctrl+C to cancel.' : null,
        })
      }
      if (!looksLikePersonalAccessToken(token)) {
        deps.stdout('Note: this does not look like a current Azure DevOps token; trying it anyway.')
      }
      const attempt = await attemptSignIn(
        organization,
        candidateSettings(settings, organization, { method: 'pat' }, token),
        credentials,
        deps.fetch,
      )
      if (attempt.kind === 'ok') {
        signedIn = { auth: { method: 'pat' }, token, verified: attempt.verified }
      } else {
        deps.stderr(attempt.kind === 'refused' ? patRefusedMessage(organization) : attempt.line)
      }
    }
  }
  deps.stdout(
    `Signed in to ${organization} as ${sanitizeTerminalText(signedIn.verified.displayName)}`,
  )

  // 4. Default project.
  const projects = signedIn.verified.projects
  let project: string | null | undefined
  if (options.project === null) {
    project = null
  } else if (options.project !== undefined) {
    project = matchProject(projects, options.project)
    if (project === undefined) {
      deps.stderr(`${organization} has no project named ${sanitizeTerminalText(options.project)}.`)
    }
  }
  if (project === undefined) {
    const saved = existing === null ? null : matchProject(projects, existing.project ?? '')
    project = await prompts.select<string | null>({
      message: 'Default project',
      filter: true,
      items: [
        { label: 'All projects', value: null, pinned: true },
        ...projects.map((item) => ({ label: item.name, value: item.name })),
      ],
      initial: (value) => value === (saved ?? null),
    })
  }

  // 5. Default organization, then save.
  const others = [...settings.organizations.keys()].filter((name) => name !== organization)
  let makeDefault = true
  if (others.length > 0 && settings.defaultOrganization !== organization) {
    makeDefault = await prompts.select({
      message: `Make ${organization} the default organization?`,
      items: [
        { label: 'Yes', value: true },
        { label: `No, keep ${settings.defaultOrganization ?? others[0]}`, value: false },
      ],
    })
  }

  return save(settings, organization, project, signedIn, makeDefault, deps)
}

/** Azure CLI sign-in with Retry/Back on `az` failures and a tenant prompt when refused. Null: Back. */
async function azureCliStep(
  organization: string,
  initialTenant: string | null,
  settings: Settings,
  credentials: Credentials,
  deps: SetupDependencies,
  prompts: Prompts,
): Promise<SignedIn | null> {
  let tenant = initialTenant
  for (;;) {
    const auth: AuthSettings = { method: 'azure-cli', tenant }
    const attempt = await attemptSignIn(
      organization,
      candidateSettings(settings, organization, auth, null),
      credentials,
      deps.fetch,
    )
    if (attempt.kind === 'ok') return { auth, token: null, verified: attempt.verified }

    if (attempt.kind === 'refused') {
      deps.stderr(
        `Azure DevOps did not accept your Azure CLI sign-in for ${organization}${tenant === null ? '' : ` (tenant ${tenant})`}. If the organization belongs to another Microsoft Entra tenant, enter that tenant.`,
      )
      const next = await prompts.select({
        message: 'What next?',
        items: [
          { label: 'Enter a tenant (GUID or domain)', value: 'tenant' as const },
          { label: 'Back', value: 'back' as const },
        ],
      })
      if (next === 'back') return null
      tenant = await prompts.text({
        message: 'Tenant',
        initial: tenant ?? '',
        validate: (value) =>
          isValidTenant(value)
            ? null
            : 'Enter a tenant GUID or a domain such as contoso.onmicrosoft.com.',
      })
      continue
    }

    deps.stderr(attempt.line)
    const next = await prompts.select({
      message: 'What next?',
      items: [
        { label: 'Retry', value: 'retry' as const },
        { label: 'Back', value: 'back' as const },
      ],
    })
    if (next === 'back') return null
  }
}

/** The project's canonical name (any case in the input), or undefined when there is none. */
function matchProject(projects: readonly Project[], name: string): string | undefined {
  const wanted = name.toLowerCase()
  return projects.find((project) => project.name.toLowerCase() === wanted)?.name
}

async function nonInteractiveSetup(
  options: SetupOptions,
  deps: SetupDependencies,
): Promise<SetupResult> {
  const missing: string[] = []
  if (options.organization === null) missing.push('--org <name>')
  if (options.auth === null) missing.push('--auth <azure-cli|pat>')
  if (options.organization === null || options.auth === null) {
    deps.stderr(`azdiffs setup needs ${missing.join(' and ')} when it cannot ask in a terminal.`)
    return { kind: 'exit', code: 2 }
  }
  const { organization, auth: method } = options
  const token = method === 'pat' ? patFromEnv(deps.env) : null
  if (method === 'pat' && token === null) {
    deps.stderr(
      `--auth pat reads the token from the ${PAT_ENV} environment variable, which is not set.`,
    )
    return { kind: 'exit', code: 2 }
  }

  const settings = await loadForSetup(deps, null)
  if (settings === null) return { kind: 'exit', code: 1 }
  const existing = findOrganization(settings, organization)
  const auth: AuthSettings =
    method === 'pat'
      ? { method: 'pat' }
      : {
          method: 'azure-cli',
          tenant:
            options.tenant ?? (existing?.auth.method === 'azure-cli' ? existing.auth.tenant : null),
        }

  const attempt = await attemptSignIn(
    organization,
    candidateSettings(settings, organization, auth, token),
    createCredentials({ getAzCliToken: deps.getAzCliToken }),
    deps.fetch,
  )
  if (attempt.kind !== 'ok') {
    if (attempt.kind !== 'refused') deps.stderr(attempt.line)
    else if (method === 'pat') deps.stderr(patRefusedMessage(organization))
    else {
      deps.stderr(
        `Azure DevOps did not accept your Azure CLI sign-in for ${organization}. If it belongs to another Microsoft Entra tenant, add --tenant <guid-or-domain>.`,
      )
    }
    deps.stderr('Nothing was saved.')
    return { kind: 'exit', code: 1 }
  }
  deps.stdout(
    `Signed in to ${organization} as ${sanitizeTerminalText(attempt.verified.displayName)}`,
  )

  let project: string | null = null
  if (options.project !== undefined && options.project !== null) {
    const match = matchProject(attempt.verified.projects, options.project)
    if (match === undefined) {
      deps.stderr(
        `${organization} has no project named ${sanitizeTerminalText(options.project)}. Nothing was saved.`,
      )
      return { kind: 'exit', code: 1 }
    }
    project = match
  }

  return save(
    settings,
    organization,
    project,
    { auth, token, verified: attempt.verified },
    true,
    deps,
  )
}

async function save(
  settings: Settings,
  organization: string,
  project: string | null,
  signedIn: SignedIn,
  makeDefault: boolean,
  deps: SetupDependencies,
): Promise<SetupResult> {
  const next = withOrganization(
    settings,
    organization,
    { project, auth: signedIn.auth },
    // Switching to the Azure CLI deletes a previously stored token.
    { token: signedIn.token, makeDefault },
  )
  const warnings = await deps.store.save(next)
  for (const warning of warnings) deps.stderr(`Warning: ${warning}`)

  const isDefault = next.defaultOrganization === organization
  deps.stdout(
    `Saved ${organization}${isDefault ? ' (default)' : ''}: project ${project === null ? 'all projects' : sanitizeTerminalText(project)}, sign-in ${METHOD_NAMES[signedIn.auth.method]}${signedIn.auth.method === 'azure-cli' && signedIn.auth.tenant !== null ? ` (tenant ${signedIn.auth.tenant})` : ''}.`,
  )
  deps.stdout(`Settings: ${deps.store.configPath}`)
  if (signedIn.token !== null) {
    deps.stdout(`Token: ${deps.store.credentialsPath} (readable only by you)`)
  }
  deps.stdout('Next: npx azdiffs')
  return { kind: 'saved', settings: next, organization }
}
