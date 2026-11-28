// The sign-in methods. The token endpoint, the start-up check, setup's verification and
// the pull request picker all get credentials through `credentialSourceFor`; only this
// module and the setup wizard know which method is which.
import {
  createAzureDevOpsClient,
  type FetchLike,
  getAuthenticatedUser,
  isAzureDevOpsError,
  patAuthorization,
} from '@azdiffs/azure-devops'
import { type AzCliToken, isAzCliError } from '@azdiffs/azure-devops/az-cli'
import { sanitizeTerminalText } from './prompts/sanitize.ts'
import { findOrganization, type OrganizationSettings, type Settings } from './settings.ts'

export type CredentialMethod = 'azure-cli' | 'pat'

export interface Credential {
  /** The full `Authorization` header value: `Bearer …` or `Basic …`. */
  authorization: string
  /** Epoch milliseconds, or null when the credential has no known expiry (a PAT). */
  expiresAt: number | null
}

/** One way of signing in to one organization. */
export interface CredentialSource {
  readonly method: CredentialMethod
  getAuthorization(): Promise<Credential>
}

export interface AzureCliSource extends CredentialSource {
  readonly method: 'azure-cli'
  /** The Microsoft Entra tenant the token is requested for (null: the Azure CLI's current one). */
  readonly tenant: string | null
  /** The cached token itself (with its tenant), refreshing it when needed. */
  getToken(): Promise<AzCliToken>
}

export interface PatSource extends CredentialSource {
  readonly method: 'pat'
  /** The only organization this token is ever used for. */
  readonly organization: string
}

export type ResolvedCredentialSource = AzureCliSource | PatSource

export type CredentialErrorKind =
  /** The organization is set up for a PAT but credentials.json has none for it. */
  | 'pat-missing'
  /** Account-level calls need the Azure CLI, and no saved organization uses it. */
  | 'account-unavailable'

/** A credential that cannot be produced. Never carries token material. */
export class CredentialError extends Error {
  override readonly name = 'CredentialError'
  readonly kind: CredentialErrorKind

  constructor(kind: CredentialErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export function isCredentialError(error: unknown): error is CredentialError {
  return error instanceof CredentialError
}

/** The error kind `POST /api/token` reports for a failed credential. */
export function credentialFailureKind(error: unknown): string {
  if (isAzCliError(error)) return error.kind
  if (isCredentialError(error)) return error.kind
  return 'failed'
}

/** A cached token is refreshed when it has less than this long to live. */
export const REFRESH_WINDOW_MS = 5 * 60_000

/**
 * The Azure CLI credential with a process-memory cache: `az` runs when the cache is
 * empty or within five minutes of expiry, and concurrent callers share one run.
 * Failures are not cached.
 */
export function createAzureCliSource(
  fetchToken: () => Promise<AzCliToken>,
  now: () => number = Date.now,
  tenant: string | null = null,
): AzureCliSource {
  let cached: AzCliToken | null = null
  let pending: Promise<AzCliToken> | null = null

  function getToken(): Promise<AzCliToken> {
    if (cached !== null && cached.expiresAt - now() > REFRESH_WINDOW_MS) {
      return Promise.resolve(cached)
    }
    if (pending === null) {
      pending = fetchToken()
        .then((token) => {
          cached = token
          return token
        })
        .finally(() => {
          pending = null
        })
    }
    return pending
  }

  return {
    method: 'azure-cli',
    tenant,
    getToken,
    async getAuthorization() {
      const token = await getToken()
      return { authorization: `Bearer ${token.accessToken}`, expiresAt: token.expiresAt }
    },
  }
}

/** A Personal Access Token for exactly one organization. `token` null: none is stored. */
export function createPatSource(organization: string, token: string | null): PatSource {
  return {
    method: 'pat',
    organization,
    async getAuthorization() {
      if (token === null) {
        throw new CredentialError(
          'pat-missing',
          `No Personal Access Token is stored for ${organization}`,
        )
      }
      return { authorization: patAuthorization(token), expiresAt: null }
    },
  }
}

export interface CredentialsOptions {
  /** Requests an Azure DevOps token from the Azure CLI for the tenant (null: az's current one). */
  getAzCliToken(tenant: string | null): Promise<AzCliToken>
  /** `--tenant` for this invocation: wins over saved tenants. */
  tenantOverride?: string | null
  /** `AZDIFFS_TENANT`: used when nothing more specific is saved. */
  fallbackTenant?: string | null
  now?: () => number
}

export interface Credentials {
  /**
   * The credential source for an organization (null: account-level calls such as the
   * profile). A saved organization uses its saved method; an unknown one, and account-level
   * calls, use the Azure CLI. A PAT is only ever returned for its own organization.
   */
  credentialSourceFor(organization: string | null, settings: Settings): ResolvedCredentialSource
}

/** Credential sources with one Azure CLI token cache per tenant, shared across calls. */
export function createCredentials(options: CredentialsOptions): Credentials {
  const azureCli = new Map<string, AzureCliSource>()
  const now = options.now ?? Date.now

  function azureCliSource(tenant: string | null): AzureCliSource {
    const key = tenant?.toLowerCase() ?? ''
    let source = azureCli.get(key)
    if (source === undefined) {
      source = createAzureCliSource(() => options.getAzCliToken(tenant), now, tenant)
      azureCli.set(key, source)
    }
    return source
  }

  const unavailable = createAzureCliSource(() =>
    Promise.reject(
      new CredentialError(
        'account-unavailable',
        'Account-level calls need the Azure CLI, and no saved organization uses it',
      ),
    ),
  )

  return {
    credentialSourceFor(organization, settings) {
      const override = options.tenantOverride ?? null
      const fallback = options.fallbackTenant ?? null
      if (organization === null) {
        const anyAzureCli = [...settings.organizations.values()].some(
          (entry) => entry.auth.method === 'azure-cli',
        )
        if (settings.organizations.size > 0 && !anyAzureCli) return unavailable
        return azureCliSource(override ?? fallback)
      }

      const entry = findOrganization(settings, organization)
      if (entry === null) return azureCliSource(override ?? fallback)
      switch (entry.auth.method) {
        case 'azure-cli':
          return azureCliSource(override ?? entry.auth.tenant ?? fallback)
        case 'pat': {
          const name = organization.toLowerCase()
          return createPatSource(name, settings.tokens.get(name))
        }
      }
    },
  }
}

/** How an organization signs in, for `azdiffs config`. A token shows only as stored or missing. */
export function describeSignIn(entry: OrganizationSettings, tokenStored: boolean): string {
  switch (entry.auth.method) {
    case 'azure-cli':
      return `Azure CLI (tenant: ${entry.auth.tenant ?? "the Azure CLI's current tenant"})`
    case 'pat':
      return `Personal Access Token (${tokenStored ? 'stored' : 'missing'})`
  }
}

export const SIGN_IN_GUIDANCE = {
  'not-installed': 'Azure CLI not found. Install it (https://aka.ms/azure-cli), then run: az login',
  'not-logged-in': 'Not signed in. Run: az login   (no subscription? add --allow-no-subscriptions)',
} as const

/** One line describing an Azure CLI failure, as the start-up check and setup print it. */
export function azureCliFailureLine(error: unknown): string {
  if (!isAzCliError(error)) return 'Azure CLI: could not request a token.'
  switch (error.kind) {
    case 'not-installed':
    case 'not-logged-in':
      return SIGN_IN_GUIDANCE[error.kind]
    case 'timeout':
    case 'failed':
      return `Azure CLI: ${error.message.replace(/\s+/g, ' ')}`
  }
}

export interface SignInCheckOptions {
  /** The organization about to be opened, or null for the home page with nothing saved. */
  organization: string | null
  settings: Settings
  stdout(line: string): void
  stderr(line: string): void
  fetch?: FetchLike
}

/**
 * The start-up check: one credential request with the organization's method before the
 * server starts. An Azure CLI token proves only that `az` issued one (the page checks
 * organization access); a saved PAT is validated with one `connectionData` call.
 * Prints the outcome and returns whether to continue.
 */
export async function checkSignIn(
  source: ResolvedCredentialSource,
  options: SignInCheckOptions,
): Promise<boolean> {
  const { organization } = options
  switch (source.method) {
    case 'azure-cli':
      try {
        const token = await source.getToken()
        options.stdout(`Signed in via Azure CLI (tenant ${token.tenantId})`)
        return true
      } catch (error) {
        options.stderr(azureCliFailureLine(error))
        if (organization !== null && findOrganization(options.settings, organization) === null) {
          options.stderr(
            `No sign-in for ${organization}. Run: npx azdiffs setup --org ${organization}`,
          )
        }
        return false
      }
    case 'pat': {
      const setupHint = `Run: npx azdiffs setup --org ${source.organization}`
      let credential: Credential
      try {
        credential = await source.getAuthorization()
      } catch {
        options.stderr(`No token is stored for ${source.organization}. ${setupHint}`)
        return false
      }
      try {
        const client = createAzureDevOpsClient({
          organization: source.organization,
          getAuthorization: () => credential.authorization,
          ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        })
        const user = await getAuthenticatedUser(client)
        options.stdout(
          `Signed in to ${source.organization} as ${sanitizeTerminalText(user.displayName)} via PAT`,
        )
        return true
      } catch (error) {
        if (isAzureDevOpsError(error, 'unauthorized')) {
          options.stderr(
            `The saved token for ${source.organization} was not accepted: it may have expired or been revoked. ${setupHint}`,
          )
        } else {
          const reason = error instanceof Error ? sanitizeTerminalText(error.message) : 'unknown'
          options.stderr(`Could not check the saved token for ${source.organization}: ${reason}`)
        }
        return false
      }
    }
  }
}
