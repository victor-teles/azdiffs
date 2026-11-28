export type SessionErrorKind =
  /** The page has no launch key: it was not opened through the CLI. */
  | 'no-launch-key'
  /** The local server refused the launch key (403). */
  | 'launch-key-refused'
  | 'az-not-installed'
  /** The Azure CLI session ended (`az login` needed). */
  | 'az-not-logged-in'
  /** The Azure CLI timed out or failed. */
  | 'az-failed'
  /** The local server did not answer. */
  | 'server-unreachable'
  /** The organization name was rejected by the local server. */
  | 'invalid-organization'
  /** The organization is set up for a PAT, but no token is stored for it. */
  | 'pat-missing'
  /**
   * Account-level calls (profile, organization list) need the Azure CLI, and every saved
   * organization uses a PAT. Expected, not a problem to show.
   */
  | 'account-unavailable'

/** Failure to obtain a credential from the local server. Never carries token material. */
export class SessionError extends Error {
  override readonly name = 'SessionError'
  readonly kind: SessionErrorKind

  constructor(kind: SessionErrorKind) {
    super(`Sign-in failed: ${kind}`)
    this.kind = kind
  }
}

export function isSessionError(error: unknown): error is SessionError {
  return error instanceof SessionError
}
