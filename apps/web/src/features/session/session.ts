import * as v from 'valibot'
import { readLaunchKey } from './launch-key.ts'
import { SessionError } from './session-error.ts'
import { type CredentialMethod, createTokenHolder, type TokenGrant } from './token-holder.ts'

const TOKEN_ENDPOINT = '/api/token'
const LAUNCH_KEY_HEADER = 'X-Azdiffs-Key'

const TokenGrantSchema = v.object({
  authorization: v.pipe(v.string(), v.minLength(1)),
  expiresAt: v.nullable(v.number()),
  method: v.picklist(['azure-cli', 'pat']),
})

const ErrorSchema = v.object({ error: v.string() })

/** Asks the local server for a credential. Errors carry a kind, never the response body. */
async function requestToken(organization: string | null): Promise<TokenGrant> {
  const key = readLaunchKey()
  if (key === null) throw new SessionError('no-launch-key')

  let response: Response
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [LAUNCH_KEY_HEADER]: key },
      body: JSON.stringify({ organization }),
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch {
    throw new SessionError('server-unreachable')
  }

  switch (response.status) {
    case 200: {
      const parsed = v.safeParse(TokenGrantSchema, await response.json().catch(() => null))
      if (!parsed.success) throw new SessionError('server-unreachable')
      return parsed.output
    }
    case 403:
      throw new SessionError('launch-key-refused')
    case 400:
      throw new SessionError('invalid-organization')
    case 503: {
      const parsed = v.safeParse(ErrorSchema, await response.json().catch(() => null))
      const kind = parsed.success ? parsed.output.error : 'failed'
      if (kind === 'not-logged-in') throw new SessionError('az-not-logged-in')
      if (kind === 'not-installed') throw new SessionError('az-not-installed')
      if (kind === 'pat-missing') throw new SessionError('pat-missing')
      if (kind === 'account-unavailable') throw new SessionError('account-unavailable')
      throw new SessionError('az-failed')
    }
    default:
      // Includes the development proxy's answer when the CLI server is down.
      throw new SessionError('server-unreachable')
  }
}

// The one place the page keeps credentials: this module's memory.
const holder = createTokenHolder(requestToken)

/** The `Authorization` header value for an organization; null for account-level calls. */
export function getAuthorization(organization: string | null): Promise<string> {
  return holder.getAuthorization(organization)
}

export function discardAuthorization(organization: string | null, authorization: string): void {
  holder.discard(organization, authorization)
}

export function credentialMethod(organization: string | null): CredentialMethod | null {
  return holder.method(organization)
}
