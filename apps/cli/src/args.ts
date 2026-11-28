import { type PullRequestRef, parsePullRequestUrl } from '@azdiffs/azure-devops'
import { isValidTenant } from '@azdiffs/azure-devops/az-cli'
import { parseOrganizationInput } from './settings.ts'

export const DEFAULT_PORT = 4747

export interface ServeOptions {
  port: number
  open: boolean
  pullRequest: PullRequestRef | null
  /** Microsoft Entra tenant from `--tenant`, already validated; null when not given. */
  tenant: string | null
}

/** `azdiffs` without a URL: list the pull requests waiting for review and pick one. */
export interface PickOptions {
  port: number
  open: boolean
  tenant: string | null
  /** `--org` values, lower-cased, in order, without repeats; empty: the default organization. */
  organizations: string[]
  /** `--project` name, null for `--all-projects`, undefined for the saved default. */
  project: string | null | undefined
  /** `--list`: print the list and exit (also what happens without an interactive terminal). */
  list: boolean
  /**
   * Look in the repository the current directory is a clone of. Off with `--no-repo`,
   * `--org`, `--project` or `--all-projects`.
   */
  useRepository: boolean
}

export type AuthMethodChoice = 'azure-cli' | 'pat'

export interface SetupOptions {
  /** Lower-cased organization name from `--org`, or null when not given. */
  organization: string | null
  /** `--project` name, null for `--all-projects`, undefined when neither was given. */
  project: string | null | undefined
  auth: AuthMethodChoice | null
  /** `--tenant` for the Azure CLI method, validated; null when not given. */
  tenant: string | null
}

export type Command =
  | { kind: 'help' }
  | { kind: 'version' }
  /** A pull request URL, or `--web` (pullRequest null: the home page). */
  | { kind: 'serve'; options: ServeOptions }
  | { kind: 'pick'; options: PickOptions }
  | { kind: 'setup'; options: SetupOptions }
  | { kind: 'config'; remove: string | null }
  | { kind: 'invalid'; message: string; exitCode: 2 }

export const USAGE = `Usage: azdiffs [pull-request-url] [options]
       azdiffs setup [--org <name|url>] [--project <name> | --all-projects] [--auth <azure-cli|pat>] [--tenant <t>]
       azdiffs config [--remove <org>]

Review Azure DevOps pull requests in your browser.

Arguments:
  pull-request-url     Open this pull request directly, for example
                       https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}
  (no url)             List pull requests waiting for your review and pick one. Inside an
                       Azure Repos clone: that repository's, the current branch's first

Options:
      --org <name>     Look in this saved organization instead of the default (repeatable)
      --project <name> Look in this project instead of the saved default
      --all-projects   Look across the whole organization
      --no-repo        Inside a clone, list every repository's pull requests, as outside one
      --list           Print the list and exit, without the interactive picker
      --web            Skip the list and open azdiffs' home page in the browser
      --tenant <t>     Microsoft Entra tenant (GUID or domain) to request the token for
                       (default: the saved tenant, else $AZDIFFS_TENANT, else the Azure CLI's)
  -p, --port <n>       Port to listen on (default ${DEFAULT_PORT})
      --no-open        Do not open the browser; print the URL only
  -h, --help           Show this help
  -v, --version        Show the version

Commands:
  setup                Save an organization, default project and sign-in method
      --org <name|url>         Organization (name, https://dev.azure.com/<name>, or <name>.visualstudio.com)
      --project <name>         Default project
      --all-projects           No default project
      --auth <azure-cli|pat>   Sign-in method. A PAT is read from a hidden prompt or $AZDIFFS_PAT,
                               never from the command line
      --tenant <t>             Microsoft Entra tenant for Azure CLI sign-in
  config               Show saved settings (never secrets) and where they are stored
      --remove <org>           Forget an organization and delete its stored PAT

Without a terminal (piped output), and with --list, the list is printed one pull request
per line (URL, title, author; tab-separated) and nothing is started.
Sign-in uses the method saved by "azdiffs setup", else your Azure CLI session ("az login").`

export const TENANT_MESSAGE =
  '--tenant needs a Microsoft Entra tenant: a GUID or a domain such as contoso.onmicrosoft.com.'

const EXPECTED_URL =
  'Expected an Azure DevOps pull request URL such as https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}'

/** Turns command-line arguments (without the node and script paths) into a command. */
export function parseArgs(argv: readonly string[]): Command {
  if (argv[0] === 'setup') return parseSetup(argv.slice(1))
  if (argv[0] === 'config') return parseConfig(argv.slice(1))
  return parseServe(argv)
}

const ORG_MESSAGE =
  '--org needs an organization: a name, https://dev.azure.com/<name>, or <name>.visualstudio.com.'

function parseServe(argv: readonly string[]): Command {
  let port = DEFAULT_PORT
  let open = true
  let tenant: string | null = null
  let target: string | null = null
  const organizations: string[] = []
  let projectName: string | null = null
  let allProjects = false
  let list = false
  let noRepo = false
  let web = false
  /** The first option that only applies to the pull request list, for error messages. */
  let listOption: string | null = null

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] ?? ''
    const [flag, inlineValue] = splitInlineValue(arg)

    switch (flag) {
      case '-h':
      case '--help':
        return { kind: 'help' }
      case '-v':
      case '--version':
        return { kind: 'version' }
      case '--no-open':
        open = false
        continue
      case '-p':
      case '--port': {
        const value = inlineValue ?? argv[++index]
        const parsed = value === undefined ? null : parsePort(value)
        if (parsed === null) {
          return invalid(`${flag} needs a port number between 1 and 65535.`)
        }
        port = parsed
        continue
      }
      case '--tenant': {
        const value = inlineValue ?? argv[++index]
        if (value === undefined || !isValidTenant(value)) {
          return invalid(
            `${TENANT_MESSAGE} Got ${value === undefined ? 'nothing' : JSON.stringify(value)}.`,
          )
        }
        tenant = value
        continue
      }
      case '--org': {
        const given = inlineValue ?? argv[++index]
        const organization = given === undefined ? null : parseOrganizationInput(given)
        if (organization === null) return invalid(ORG_MESSAGE)
        if (!organizations.includes(organization)) organizations.push(organization)
        listOption ??= flag
        continue
      }
      case '--project': {
        const given = (inlineValue ?? argv[++index])?.trim()
        const looksLikeFlag = inlineValue === undefined && given?.startsWith('-') === true
        if (given === undefined || given.length === 0 || looksLikeFlag) {
          return invalid('--project needs a project name.')
        }
        projectName = given
        listOption ??= flag
        continue
      }
      case '--all-projects':
        allProjects = true
        listOption ??= flag
        continue
      case '--list':
        list = true
        listOption ??= flag
        continue
      case '--no-repo':
        noRepo = true
        listOption ??= flag
        continue
      case '--web':
        web = true
        continue
    }

    if (arg.startsWith('-') && arg !== '-') {
      return invalid(`Unknown option ${flag}. Run azdiffs --help for usage.`)
    }
    if (target !== null) {
      return invalid('Expected at most one pull request URL. Run azdiffs --help for usage.')
    }
    target = arg
  }

  if (allProjects && projectName !== null) {
    return invalid('Choose either --project or --all-projects, not both.')
  }

  if (target !== null) {
    if (web) return invalid('--web opens the home page; it does not take a pull request URL.')
    if (listOption !== null) {
      return invalid(`${listOption} applies to the pull request list, not to a pull request URL.`)
    }
    const pullRequest = parsePullRequestUrl(target)
    if (pullRequest === null) return invalid(`${EXPECTED_URL}.`)
    return { kind: 'serve', options: { port, open, pullRequest, tenant } }
  }

  if (web) {
    if (listOption !== null)
      return invalid(`--web skips the list; it cannot be combined with ${listOption}.`)
    return { kind: 'serve', options: { port, open, pullRequest: null, tenant } }
  }

  return {
    kind: 'pick',
    options: {
      port,
      open,
      tenant,
      organizations,
      project: allProjects ? null : (projectName ?? undefined),
      list,
      useRepository: !noRepo && organizations.length === 0 && projectName === null && !allProjects,
    },
  }
}

function parseSetup(argv: readonly string[]): Command {
  const options: SetupOptions = { organization: null, project: undefined, auth: null, tenant: null }
  let allProjects = false
  let projectName: string | null = null

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] ?? ''
    const [flag, inlineValue] = splitInlineValue(arg)
    const value = (): string | undefined => inlineValue ?? argv[++index]
    switch (flag) {
      case '-h':
      case '--help':
        return { kind: 'help' }
      case '--org': {
        const given = value()
        const organization = given === undefined ? null : parseOrganizationInput(given)
        if (organization === null) return invalid(ORG_MESSAGE)
        options.organization = organization
        continue
      }
      case '--project': {
        const given = value()?.trim()
        const looksLikeFlag = inlineValue === undefined && given?.startsWith('-') === true
        if (given === undefined || given.length === 0 || looksLikeFlag) {
          return invalid('--project needs a project name.')
        }
        projectName = given
        continue
      }
      case '--all-projects':
        allProjects = true
        continue
      case '--auth': {
        const given = value()
        if (given !== 'azure-cli' && given !== 'pat') {
          return invalid('--auth needs azure-cli or pat.')
        }
        options.auth = given
        continue
      }
      case '--tenant': {
        const given = value()
        if (given === undefined || !isValidTenant(given)) {
          return invalid(TENANT_MESSAGE)
        }
        options.tenant = given
        continue
      }
    }
    // Never echo the argument: it might be a token pasted in the wrong place.
    if (arg.startsWith('-')) {
      return invalid(
        `Unknown option ${flag.startsWith('--') ? flag : 'given'} for azdiffs setup. A token is read from a hidden prompt or AZDIFFS_PAT, never from an argument.`,
      )
    }
    return invalid(
      'azdiffs setup takes no arguments besides its options. A token is read from a hidden prompt or AZDIFFS_PAT, never from an argument.',
    )
  }

  if (allProjects && projectName !== null) {
    return invalid('Choose either --project or --all-projects, not both.')
  }
  if (options.tenant !== null && options.auth === 'pat') {
    return invalid('--tenant applies to --auth azure-cli only.')
  }
  options.project = allProjects ? null : (projectName ?? undefined)
  return { kind: 'setup', options }
}

function parseConfig(argv: readonly string[]): Command {
  let remove: string | null = null
  for (let index = 0; index < argv.length; index++) {
    const [flag, inlineValue] = splitInlineValue(argv[index] ?? '')
    switch (flag) {
      case '-h':
      case '--help':
        return { kind: 'help' }
      case '--remove': {
        const given = inlineValue ?? argv[++index]
        const organization = given === undefined ? null : parseOrganizationInput(given)
        if (organization === null) return invalid('--remove needs an organization name.')
        remove = organization
        continue
      }
      default:
        return invalid('azdiffs config takes only --remove <org>. Run azdiffs --help for usage.')
    }
  }
  return { kind: 'config', remove }
}

function splitInlineValue(arg: string): [string, string | undefined] {
  if (!arg.startsWith('--')) return [arg, undefined]
  const equals = arg.indexOf('=')
  return equals === -1 ? [arg, undefined] : [arg.slice(0, equals), arg.slice(equals + 1)]
}

function parsePort(value: string): number | null {
  if (!/^[0-9]+$/.test(value)) return null
  const port = Number(value)
  return port >= 1 && port <= 65535 ? port : null
}

function invalid(message: string): Command {
  return { kind: 'invalid', message, exitCode: 2 }
}
