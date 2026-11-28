/** Length of the current Azure DevOps Personal Access Token format. */
const PAT_LENGTH = 84
/** The fixed signature at positions 76–80 of the current PAT format. */
const PAT_SIGNATURE = 'AZDO'
const PAT_SIGNATURE_AT = 76

/**
 * The `Authorization` header value for a Personal Access Token: HTTP Basic with an
 * empty user name, `Basic base64(":" + pat)`.
 */
export function patAuthorization(pat: string): string {
  const bytes = new TextEncoder().encode(`:${pat}`)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

/**
 * Whether a value has the shape of a current-format PAT. Only for a friendly warning:
 * older tokens have another shape, so this never decides whether a token is accepted.
 */
export function looksLikePersonalAccessToken(value: string): boolean {
  return (
    value.length === PAT_LENGTH &&
    value.slice(PAT_SIGNATURE_AT, PAT_SIGNATURE_AT + PAT_SIGNATURE.length) === PAT_SIGNATURE
  )
}

/** Whether an `Authorization` header value is HTTP Basic (a PAT), which only dev.azure.com may receive. */
export function isBasicAuthorization(authorization: string): boolean {
  return /^basic\s/i.test(authorization)
}
