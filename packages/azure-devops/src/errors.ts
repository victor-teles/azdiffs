export type AzureDevOpsErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'rate-limited'
  | 'network'
  | 'unexpected'

/**
 * The one error REST callers see. Messages describe what failed; they never contain
 * the Authorization header or any part of a token.
 */
export class AzureDevOpsError extends Error {
  override readonly name = 'AzureDevOpsError'
  readonly kind: AzureDevOpsErrorKind
  readonly status: number | undefined

  constructor(kind: AzureDevOpsErrorKind, message: string, status?: number) {
    super(message)
    this.kind = kind
    this.status = status
  }
}

export function isAzureDevOpsError(
  error: unknown,
  kind?: AzureDevOpsErrorKind,
): error is AzureDevOpsError {
  return error instanceof AzureDevOpsError && (kind === undefined || error.kind === kind)
}
