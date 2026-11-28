/** How the local server signs in to an organization. Only labels and messages depend on it. */
export type CredentialMethod = 'azure-cli' | 'pat'

/** What the local server's `POST /api/token` answers with. */
export interface TokenGrant {
  /** The full `Authorization` header value. */
  authorization: string
  /** Epoch milliseconds, or null when the credential has no known expiry. */
  expiresAt: number | null
  method: CredentialMethod
}

export type RequestToken = (organization: string | null) => Promise<TokenGrant>

export interface TokenHolder {
  /**
   * The `Authorization` header value for an organization (null: account-level calls).
   * Requests a new one when there is none or it expires within five minutes;
   * concurrent callers share one request.
   */
  getAuthorization(organization: string | null): Promise<string>
  /** Drops the value Azure DevOps rejected, so the next call fetches a fresh one. */
  discard(organization: string | null, authorization: string): void
  /** The sign-in method of the last credential obtained for the organization. */
  method(organization: string | null): CredentialMethod | null
}

export const REFRESH_WINDOW_MS = 5 * 60_000

/** Keeps credentials in memory only, keyed by organization. */
export function createTokenHolder(
  requestToken: RequestToken,
  now: () => number = Date.now,
): TokenHolder {
  const grants = new Map<string, TokenGrant>()
  const pending = new Map<string, Promise<TokenGrant>>()
  const methods = new Map<string, CredentialMethod>()

  const keyOf = (organization: string | null): string =>
    organization === null ? '' : organization.toLowerCase()

  const isFresh = (grant: TokenGrant): boolean =>
    grant.expiresAt === null || grant.expiresAt - now() > REFRESH_WINDOW_MS

  return {
    async getAuthorization(organization) {
      const key = keyOf(organization)
      const grant = grants.get(key)
      if (grant !== undefined && isFresh(grant)) return grant.authorization

      let request = pending.get(key)
      if (request === undefined) {
        request = requestToken(organization)
          .then((fresh) => {
            grants.set(key, fresh)
            methods.set(key, fresh.method)
            return fresh
          })
          .finally(() => pending.delete(key))
        pending.set(key, request)
      }
      return (await request).authorization
    },
    discard(organization, authorization) {
      const key = keyOf(organization)
      if (grants.get(key)?.authorization === authorization) grants.delete(key)
    },
    method(organization) {
      return methods.get(keyOf(organization)) ?? null
    },
  }
}
