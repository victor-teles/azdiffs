import {
  createAzureDevOpsClient,
  type FetchLike,
  pullRequestWebUrl,
  type RepositoryRef,
  toAppPath,
} from '@azdiffs/azure-devops'
import { type AzCliToken, isValidTenant } from '@azdiffs/azure-devops/az-cli'
import type { Summarizer } from './ai/run-tool.ts'
import { createAiRoutes } from './ai/summary-endpoint.ts'
import type { DetectedTool } from './ai/tools.ts'
import {
  type Command,
  type PickOptions,
  parseArgs,
  type ServeByIdOptions,
  type ServeOptions,
  USAGE,
} from './args.ts'
import { runConfig } from './config-command.ts'
import { type Credentials, checkSignIn, createCredentials } from './credentials.ts'
import type { RepositoryContext } from './git-repository.ts'
import type { QueueItem } from './picker/format.ts'
import { runPicker } from './picker/picker.ts'
import { type PromptIO, sanitizeTerminalText, terminalPrompts } from './prompts/index.ts'
import {
  type LoadedReviewQueue,
  loadReviewQueue,
  type ReviewTarget,
  repositoryTarget,
  resolveTargets,
} from './review-queue-loader.ts'
import { APP_NAME, HOST, type RunningServer, startServer } from './server.ts'
import {
  findOrganization,
  isSettingsFileError,
  type Settings,
  type SettingsStore,
} from './settings.ts'
import { createSettingsRoute } from './settings-endpoint.ts'
import { runSetup, type SetupDependencies } from './setup.ts'
import { createTokenRoute } from './token-endpoint.ts'

export interface RunDependencies {
  version: string
  webRoot: string | null
  stdout(line: string): void
  stderr(line: string): void
  openBrowser(url: string): Promise<boolean>
  /** Environment variables azdiffs reads (`AZDIFFS_TENANT`, `AZDIFFS_PAT`). */
  env: Readonly<Record<string, string | undefined>>
  /** Requests an Azure DevOps token from the Azure CLI for the tenant (null: az's current one). */
  getAzCliToken(tenant: string | null): Promise<AzCliToken>
  /** Reads or creates the per-user launch key. */
  loadLaunchKey(): Promise<string>
  /** Saved settings (config.json, credentials.json). */
  settings: SettingsStore
  /** The terminal for prompts, or null when stdin/stdout is not an interactive terminal. */
  terminal: PromptIO | null
  /** Used for Azure DevOps calls the CLI makes itself (setup, the PAT start-up check). */
  fetch?: FetchLike
  /** The origin the browser should open instead of the server's own (development: Vite). */
  publicOrigin?: string | null
  /** stdout when it is a terminal, for the transient `Loading pull requests…` line; else null. */
  statusOutput?: { write(text: string): unknown } | null
  /** Clock for pull request ages in the picker. */
  now?: () => number
  /**
   * The Azure Repos repository the current directory is a clone of, for the list without a
   * URL. Omitted: no detection (tests never run git).
   */
  readRepository?: () => Promise<RepositoryContext | null>
  /** AI summaries: the installed tools and how to run one. Omitted: no tool is offered. */
  ai?: AiDependencies
}

export interface AiDependencies {
  detectTools(): Promise<readonly DetectedTool[]>
  summarize: Summarizer
}

const NO_AI: AiDependencies = {
  detectTools: async () => [],
  summarize: async () => ({ kind: 'error', error: 'tool-missing' }),
}

export type RunResult = { kind: 'exit'; code: number } | { kind: 'serving'; server: RunningServer }

const HEALTH_TIMEOUT_MS = 2000

/** Executes one invocation. A `serving` result leaves the server running for the caller to stop. */
export async function run(argv: readonly string[], deps: RunDependencies): Promise<RunResult> {
  const command: Command = parseArgs(argv)
  switch (command.kind) {
    case 'help':
      deps.stdout(USAGE)
      return exit(0)
    case 'version':
      deps.stdout(deps.version)
      return exit(0)
    case 'invalid':
      deps.stderr(command.message)
      return exit(command.exitCode)
    case 'setup': {
      const result = await runSetup(command.options, setupDependencies(deps))
      return exit(result.kind === 'saved' ? 0 : result.code)
    }
    case 'config':
      return exit(await runConfig(command.remove, { ...deps, store: deps.settings }))
    case 'serve':
      return serve(command.options, deps)
    case 'serve-id':
      return serveById(command.options, deps)
    case 'pick':
      return pick(command.options, deps)
  }
}

function setupDependencies(deps: RunDependencies): SetupDependencies {
  return {
    prompts: deps.terminal === null ? null : terminalPrompts(deps.terminal),
    stdout: deps.stdout,
    stderr: deps.stderr,
    env: deps.env,
    store: deps.settings,
    getAzCliToken: deps.getAzCliToken,
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  }
}

interface Session {
  settings: Settings
  credentials: Credentials
}

/**
 * Validates `AZDIFFS_TENANT`, loads the settings and creates the credentials. With
 * `firstRun`, nothing saved means setup: the wizard in a terminal, else a hint and exit 1.
 * Inside a clone, setup starts with the clone's organization and project filled in.
 */
async function startSession(
  tenant: string | null,
  deps: RunDependencies,
  firstRun: boolean,
  repository: RepositoryRef | null = null,
): Promise<Session | RunResult> {
  const envTenant = deps.env.AZDIFFS_TENANT
  if (tenant === null && envTenant !== undefined && envTenant.length > 0) {
    if (!isValidTenant(envTenant)) {
      deps.stderr('AZDIFFS_TENANT must be a Microsoft Entra tenant GUID or domain name.')
      return exit(2)
    }
  }
  const fallbackTenant = envTenant !== undefined && envTenant.length > 0 ? envTenant : null

  let settings = await loadSettings(deps)
  if (settings === null) return exit(1)

  // First run: `azdiffs` alone has nowhere to look until something is saved.
  if (firstRun && settings.organizations.size === 0) {
    if (deps.terminal === null) {
      deps.stderr(
        repository === null
          ? 'Run: npx azdiffs setup'
          : `Run: npx azdiffs setup --org ${repository.organization} --project ${shellWord(repository.project)}`,
      )
      return exit(1)
    }
    const result = await runSetup(
      {
        organization: repository?.organization ?? null,
        project: repository?.project,
        auth: null,
        tenant,
      },
      setupDependencies(deps),
    )
    if (result.kind !== 'saved') return exit(result.code)
    settings = await loadSettings(deps)
    if (settings === null) return exit(1)
  }

  const credentials = createCredentials({
    getAzCliToken: deps.getAzCliToken,
    tenantOverride: tenant,
    fallbackTenant,
  })
  return { settings, credentials }
}

async function loadSettings(deps: RunDependencies): Promise<Settings | null> {
  try {
    return await deps.settings.load()
  } catch (error) {
    if (!isSettingsFileError(error)) throw error
    deps.stderr(`${error.message}. Run azdiffs setup in a terminal to replace it.`)
    return null
  }
}

function isSession(value: Session | RunResult): value is Session {
  return 'credentials' in value
}

async function serve(options: ServeOptions, deps: RunDependencies): Promise<RunResult> {
  const session = await startSession(options.tenant, deps, options.pullRequest === null)
  if (!isSession(session)) return session
  return openPage(options, deps, session)
}

/**
 * `azdiffs <id>` and `azdiffs <repo> <id>`. The organization is `--org`, else the clone's,
 * else the default; the project is `--project`, else the clone's (when its organization is
 * the one used), else the organization's saved default; the repository for a bare `<id>`
 * is the clone's.
 */
async function serveById(options: ServeByIdOptions, deps: RunDependencies): Promise<RunResult> {
  const context = (await deps.readRepository?.()) ?? null
  const remote = context?.remote ?? null
  const repository = options.repository ?? remote?.repository
  if (repository === undefined) {
    deps.stderr(
      'azdiffs <id> works inside a clone of an Azure Repos repository. Elsewhere, run: npx azdiffs <repo> <id>',
    )
    return exit(1)
  }

  // Nothing saved is fine when the clone (or --org) names the organization, as with a URL.
  const knowsOrganization = options.organization !== null || remote !== null
  const session = await startSession(options.tenant, deps, !knowsOrganization)
  if (!isSession(session)) return session
  const { settings } = session

  const organization =
    options.organization ??
    remote?.organization ??
    settings.defaultOrganization ??
    [...settings.organizations.keys()].sort()[0] ??
    null
  if (organization === null) {
    deps.stderr('Run: npx azdiffs setup')
    return exit(1)
  }
  // A bare `<id>` never takes --org (args.ts): its repository is always in this organization.
  const sameAsClone = remote !== null && remote.organization === organization
  const project =
    options.project ??
    (sameAsClone ? remote.project : null) ??
    findOrganization(settings, organization)?.project ??
    null
  if (project === null) {
    deps.stderr(
      `Which project is ${sanitizeTerminalText(repository)} in? Run: npx azdiffs ${shellWord(repository)} ${options.pullRequestId} --project <name>, or save a default project with npx azdiffs setup --org ${organization}`,
    )
    return exit(1)
  }

  const pullRequest = { organization, project, repository, pullRequestId: options.pullRequestId }
  const { port, open, tenant } = options
  return openPage({ port, open, tenant, pullRequest }, deps, session)
}

/**
 * `azdiffs` without a URL: the review queue, then the picker or the plain list. Inside a
 * clone of a saved organization's repository, only that repository's, current branch first.
 */
async function pick(options: PickOptions, deps: RunDependencies): Promise<RunResult> {
  const context = options.useRepository ? ((await deps.readRepository?.()) ?? null) : null
  const session = await startSession(options.tenant, deps, true, context?.remote ?? null)
  if (!isSession(session)) return session
  const { settings, credentials } = session

  const inRepository = context === null ? null : repositoryTarget(settings, context)
  let targets: ReviewTarget[]
  if (inRepository !== null) {
    targets = [inRepository]
  } else {
    const resolution = resolveTargets(settings, options)
    if (resolution.kind === 'error') {
      deps.stderr(resolution.message)
      return exit(1)
    }
    targets = resolution.targets
    if (context !== null) {
      const { organization } = context.remote
      deps.stderr(
        `This repository is in ${organization}, which is not set up. Showing ${targets[0]?.organization}. Run: npx azdiffs setup --org ${organization}`,
      )
    }
  }
  const repository = inRepository?.repository ?? null

  const status = deps.statusOutput ?? null
  status?.write('Loading pull requests…')
  let loaded: LoadedReviewQueue
  try {
    loaded = await loadReviewQueue({
      targets,
      getClient: (organization) =>
        createAzureDevOpsClient({
          organization,
          getAuthorization: async () =>
            (await credentials.credentialSourceFor(organization, settings).getAuthorization())
              .authorization,
          ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
        }),
    })
  } finally {
    status?.write('\r\u001b[2K')
  }

  const failureLines = loaded.failures.map(
    (failure) => `${failure.organization}: could not load (${failure.reason})`,
  )
  const everyTargetFailed = loaded.failures.length === targets.length
  const terminal = options.list ? null : deps.terminal

  if (loaded.items.length === 0) {
    for (const line of [...failureLines, ...loaded.notes]) deps.stderr(line)
    if (everyTargetFailed) return exit(1)
    const say = terminal === null ? deps.stderr : deps.stdout
    if (repository === null) {
      say('Nothing is waiting for your review.')
      say('Open a pull request directly: npx azdiffs <url>')
    } else {
      say(`No active pull requests in ${sanitizeTerminalText(repository)}.`)
      say('Run npx azdiffs --no-repo to see your reviews in every repository.')
    }
    return exit(0)
  }

  if (terminal === null) {
    for (const item of loaded.items) deps.stdout(listLine(item))
    for (const line of [...failureLines, ...loaded.notes]) deps.stderr(line)
    return exit(0)
  }

  const choice = await runPicker({
    items: loaded.items,
    input: terminal.input,
    output: terminal.output,
    notes: [...failureLines, ...loaded.notes],
    repository,
    color: deps.env.NO_COLOR === undefined || deps.env.NO_COLOR === '',
    ...(deps.now === undefined ? {} : { now: deps.now }),
  })
  const serveOptions = { port: options.port, open: options.open, tenant: options.tenant }
  switch (choice.kind) {
    case 'quit':
      return exit(0)
    case 'home':
      return openPage({ ...serveOptions, pullRequest: null }, deps, session)
    case 'open':
      return openPage({ ...serveOptions, pullRequest: pullRequestRef(choice.item) }, deps, session)
  }
}

/** A name as one shell argument: double-quoted unless it is plain (names cannot hold `"`). */
function shellWord(value: string): string {
  const safe = sanitizeTerminalText(value)
  return /^[A-Za-z0-9._-]+$/.test(safe) ? safe : `"${safe}"`
}

function pullRequestRef(item: QueueItem) {
  const pr = item.entry.pullRequest
  return {
    organization: item.organization,
    project: pr.repository.projectName,
    repository: pr.repository.name,
    pullRequestId: pr.pullRequestId,
  }
}

/** `URL<TAB>title<TAB>author`; sanitizing also removes any tab or newline from the text. */
function listLine(item: QueueItem): string {
  const pr = item.entry.pullRequest
  return [
    pullRequestWebUrl(pullRequestRef(item)),
    sanitizeTerminalText(pr.title),
    sanitizeTerminalText(pr.author.displayName),
  ].join('\t')
}

/** Starts (or reuses) the server and opens the page: a pull request, or the home page. */
async function openPage(
  options: ServeOptions,
  deps: RunDependencies,
  { settings, credentials }: Session,
): Promise<RunResult> {
  const path = options.pullRequest === null ? '/' : toAppPath(options.pullRequest)

  // A running azdiffs already holds a session: open the page against it, no sign-in check.
  const holder = await probe(`http://${HOST}:${options.port}`)
  if (holder === 'azdiffs') return reuseRunningInstance(options, path, deps)
  if (holder === 'other') return portInUse(options, deps)

  const organization = options.pullRequest?.organization ?? settings.defaultOrganization
  const signedIn = await checkSignIn(credentials.credentialSourceFor(organization, settings), {
    organization,
    settings,
    stdout: deps.stdout,
    stderr: deps.stderr,
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  })
  if (!signedIn) return exit(1)

  let launchKey: string
  try {
    launchKey = await deps.loadLaunchKey()
  } catch (error) {
    deps.stderr(
      `Could not create the launch key: ${error instanceof Error ? error.message : 'unknown error'}`,
    )
    return exit(1)
  }

  // Each token request reads the settings again, so `azdiffs setup` takes effect in a
  // running server. An unreadable file keeps the last good settings.
  let current = settings
  const currentSettings = async (): Promise<Settings> => {
    try {
      current = await deps.settings.load()
    } catch {
      // Keep the last good settings.
    }
    return current
  }

  let server: RunningServer
  try {
    server = await startServer(
      {
        version: deps.version,
        webRoot: deps.webRoot,
        apiRoutes: [
          createTokenRoute({
            launchKey,
            credentialSourceFor: async (requested) =>
              credentials.credentialSourceFor(requested, await currentSettings()),
          }),
          // Read-only: organization names, default projects and sign-in methods for the inbox.
          createSettingsRoute({ launchKey, loadSettings: currentSettings }),
          // Summaries run only when the page asks (a click), behind the same guard.
          ...createAiRoutes({ launchKey, ...(deps.ai ?? NO_AI) }),
        ],
      },
      options.port,
    )
  } catch (error) {
    if (!isAddressInUse(error)) throw error
    return reuseRunningInstance(options, path, deps)
  }

  const url = `${deps.publicOrigin ?? server.origin}${path}`
  const keyed = withKey(url, launchKey)
  // The browser gets the key in the fragment; print it only when the user must open the page.
  deps.stdout(`azdiffs is serving ${options.open ? url : keyed}`)
  await launch(keyed, options.open, deps)
  deps.stdout('Press Ctrl+C to stop.')
  return { kind: 'serving', server }
}

async function reuseRunningInstance(
  options: ServeOptions,
  path: string,
  deps: RunDependencies,
): Promise<RunResult> {
  const origin = `http://${HOST}:${options.port}`
  if ((await probe(origin)) !== 'azdiffs') return portInUse(options, deps)

  const url = `${deps.publicOrigin ?? origin}${path}`
  let keyed = url
  try {
    keyed = withKey(url, await deps.loadLaunchKey())
  } catch {
    deps.stderr('Could not read the launch key; the page may ask you to open it from the terminal.')
  }
  deps.stdout(`azdiffs is already running at ${origin}`)
  deps.stdout(`Opening ${options.open ? url : keyed}`)
  await launch(keyed, options.open, deps)
  return exit(0)
}

function portInUse(options: ServeOptions, deps: RunDependencies): RunResult {
  deps.stderr(`Port ${options.port} is in use by another program. Choose another with --port <n>.`)
  return exit(1)
}

function withKey(url: string, launchKey: string): string {
  return `${url}#key=${launchKey}`
}

async function launch(url: string, open: boolean, deps: RunDependencies): Promise<void> {
  if (!open) return
  const opened = await deps.openBrowser(url)
  if (!opened) deps.stdout(`Could not open a browser. Open ${url} yourself.`)
}

/**
 * Who answers HTTP on the port: a running azdiffs, some other HTTP server, or nobody.
 * A port held by something that does not speak HTTP reads as free here; listening then
 * fails with EADDRINUSE and the caller reports it.
 */
async function probe(origin: string): Promise<'azdiffs' | 'other' | 'free'> {
  let response: Response
  try {
    response = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })
  } catch {
    return 'free'
  }
  try {
    const body: unknown = response.ok ? await response.json() : null
    return typeof body === 'object' && body !== null && 'name' in body && body.name === APP_NAME
      ? 'azdiffs'
      : 'other'
  } catch {
    return 'other'
  }
}

function isAddressInUse(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE'
}

function exit(code: number): RunResult {
  return { kind: 'exit', code }
}
