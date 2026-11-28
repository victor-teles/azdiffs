export type AzCliErrorKind = 'not-installed' | 'not-logged-in' | 'timeout' | 'failed'

/** A failure to get a token from the Azure CLI. Messages never contain token material. */
export class AzCliError extends Error {
  override readonly name = 'AzCliError'
  readonly kind: AzCliErrorKind

  constructor(kind: AzCliErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export function isAzCliError(error: unknown): error is AzCliError {
  return error instanceof AzCliError
}
