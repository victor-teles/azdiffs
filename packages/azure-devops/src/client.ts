import { isBasicAuthorization } from './auth.ts'
import { AzureDevOpsError, type AzureDevOpsErrorKind } from './errors.ts'

/** Organization-scoped REST calls: `https://dev.azure.com/{organization}/...`. */
export const AZURE_DEVOPS_ORIGIN = 'https://dev.azure.com'
/** Account-level REST calls (profile, organizations): `https://app.vssps.visualstudio.com/...`. */
export const VSSPS_ORIGIN = 'https://app.vssps.visualstudio.com'
export const DEFAULT_API_VERSION = '7.1'

/** The only origins a request carrying credentials may go to. */
const ALLOWED_ORIGINS: ReadonlySet<string> = new Set([AZURE_DEVOPS_ORIGIN, VSSPS_ORIGIN])

const MAX_ATTEMPTS = 3
const BASE_DELAY_MS = 500
const MAX_DELAY_MS = 30_000
const MAX_ERROR_MESSAGE_LENGTH = 300

/** The part of `fetch` the transport uses. */
export type FetchLike = (input: URL, init: RequestInit) => Promise<Response>

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type QueryValue = string | number | boolean | null | undefined

export interface RetryOptions {
  /** Waits between attempts; rejects when the signal aborts. Injectable for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Returns a number in [0, 1); used for jitter. Injectable for tests. */
  random?: () => number
}

export interface AzureDevOpsClientOptions {
  /**
   * The organization for `base: 'organization'` requests. `null` builds a client for
   * account-level calls only (`base: 'account'`), such as the profile and organization list.
   */
  organization: string | null
  /** Returns the full `Authorization` header value (for example `Bearer …`). Called per attempt. */
  getAuthorization: () => string | Promise<string>
  /** Told which header value Azure DevOps rejected, so a holder can drop it. */
  onUnauthorized?: (authorization: string) => void
  fetch?: FetchLike
  retry?: RetryOptions
}

interface RequestBase {
  method?: HttpMethod
  apiVersion?: string
  query?: Readonly<Record<string, QueryValue | readonly QueryValue[]>>
  /**
   * Serialized as JSON unless `contentType` says otherwise and it is a string. Bytes
   * (`Uint8Array`, `ArrayBuffer`, `Blob`) are sent as they are and need a `contentType`.
   */
  body?: unknown
  contentType?: string
  accept?: string
  signal?: AbortSignal
}

export type RequestOptions = RequestBase &
  (
    | {
        /** Defaults to `organization`. */
        base?: 'organization' | 'account'
        /** Path segments after the base; each one is percent-encoded. */
        path: readonly (string | number)[]
        url?: never
      }
    | {
        /** An absolute URL returned by Azure DevOps; its origin must be on the allow-list. */
        url: string
        path?: never
        base?: never
      }
  )

export interface ClientResponse<T> {
  status: number
  headers: Headers
  data: T
}

export interface AzureDevOpsClient {
  readonly organization: string | null
  /** Sends a request expecting JSON. `data` is unvalidated; parse it at the call site. */
  json(options: RequestOptions): Promise<ClientResponse<unknown>>
  /** Sends a request expecting raw bytes. */
  binary(options: RequestOptions): Promise<ClientResponse<ArrayBuffer>>
}

export function createAzureDevOpsClient(options: AzureDevOpsClientOptions): AzureDevOpsClient {
  const fetchImpl: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const sleep = options.retry?.sleep ?? defaultSleep
  const random = options.retry?.random ?? Math.random

  async function send(request: RequestOptions, mode: 'json' | 'binary'): Promise<Response> {
    const url = buildUrl(options.organization, request)
    if (!ALLOWED_ORIGINS.has(url.origin)) {
      throw new AzureDevOpsError('unexpected', `Refusing to send credentials to ${url.origin}`)
    }

    const binaryBody = isBinaryBody(request.body)
    if (binaryBody && request.contentType === undefined) {
      throw new AzureDevOpsError('unexpected', 'A binary request body needs a content type')
    }
    const method = request.method ?? 'GET'
    const attempts = method === 'GET' ? MAX_ATTEMPTS : 1
    let failure: AzureDevOpsError | null = null

    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (attempt > 1) await sleep(backoffDelay(attempt - 1, random), request.signal)

      const authorization = await options.getAuthorization()
      // A Personal Access Token belongs to one organization on dev.azure.com; the
      // account-level host must never receive one.
      if (isBasicAuthorization(authorization) && url.origin !== AZURE_DEVOPS_ORIGIN) {
        throw new AzureDevOpsError(
          'unexpected',
          `Refusing to send a Personal Access Token to ${url.origin}`,
        )
      }
      const headers: Record<string, string> = {
        Authorization: authorization,
        Accept: request.accept ?? (mode === 'json' ? 'application/json' : '*/*'),
        // Asks for 401 + JSON instead of a 302/203 sign-in page when the credential is refused.
        'X-TFS-FedAuthRedirect': 'Suppress',
      }
      let body: RequestInit['body'] | undefined
      if (request.body !== undefined) {
        const contentType = request.contentType ?? 'application/json'
        headers['Content-Type'] = contentType
        if (binaryBody) body = request.body as RequestInit['body']
        else
          body =
            typeof request.body === 'string' && contentType !== 'application/json'
              ? request.body
              : JSON.stringify(request.body)
      }

      let response: Response
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
          ...(request.signal === undefined ? {} : { signal: request.signal }),
          credentials: 'omit',
          // A redirect here is a sign-in page; never follow it with credentials.
          redirect: 'manual',
          referrerPolicy: 'no-referrer',
        })
      } catch (error) {
        if (request.signal?.aborted) throw request.signal.reason
        failure = new AzureDevOpsError('network', `Could not reach ${url.origin}`)
        if (isAbortError(error)) throw error
        continue
      }

      const kind = errorKindFor(response, mode)
      if (kind === null) return response

      failure = new AzureDevOpsError(kind, await errorMessage(response, kind), response.status)
      if (kind === 'unauthorized') options.onUnauthorized?.(authorization)
      if (kind !== 'rate-limited') break
    }

    // The loop runs at least once and only falls through after recording a failure.
    throw failure ?? new AzureDevOpsError('unexpected', 'Request failed')
  }

  return {
    organization: options.organization,
    async json(request) {
      const response = await send(request, 'json')
      const data: unknown = response.status === 204 ? null : await readJson(response)
      return { status: response.status, headers: response.headers, data }
    },
    async binary(request) {
      const response = await send(request, 'binary')
      return {
        status: response.status,
        headers: response.headers,
        data: await response.arrayBuffer(),
      }
    },
  }
}

function isBinaryBody(body: unknown): body is Uint8Array | ArrayBuffer | Blob {
  return (
    body instanceof Uint8Array ||
    body instanceof ArrayBuffer ||
    (typeof Blob !== 'undefined' && body instanceof Blob)
  )
}

function buildUrl(organization: string | null, request: RequestOptions): URL {
  let url: URL
  if (request.url !== undefined) {
    try {
      url = new URL(request.url)
    } catch {
      throw new AzureDevOpsError('unexpected', 'Invalid request URL')
    }
  } else {
    const base = request.base ?? 'organization'
    const segments = request.path.map((segment) => encodeURIComponent(String(segment)))
    if (base === 'organization') {
      if (organization === null || organization.length === 0) {
        throw new AzureDevOpsError('unexpected', 'This client has no organization')
      }
      segments.unshift(encodeURIComponent(organization))
    }
    url = new URL(
      `${base === 'organization' ? AZURE_DEVOPS_ORIGIN : VSSPS_ORIGIN}/${segments.join('/')}`,
    )
  }

  const pairs: string[] = []
  for (const [key, value] of Object.entries(request.query ?? {})) {
    const text = queryText(value)
    if (text !== null) pairs.push(`${encodeQueryKey(key)}=${encodeURIComponent(text)}`)
  }
  if (!url.searchParams.has('api-version')) {
    pairs.push(`api-version=${encodeURIComponent(request.apiVersion ?? DEFAULT_API_VERSION)}`)
  }
  if (pairs.length > 0) {
    const existing = url.search.length > 1 ? `${url.search.slice(1)}&` : ''
    url.search = `?${existing}${pairs.join('&')}`
  }
  return url
}

/** Keeps `$` and `.` readable (`$top`, `searchCriteria.status`); encodes everything else. */
function encodeQueryKey(key: string): string {
  return encodeURIComponent(key).replace(/%24/g, '$')
}

function queryText(value: QueryValue | readonly QueryValue[]): string | null {
  if (value === null || value === undefined) return null
  if (Array.isArray(value)) {
    const parts = value.filter((part) => part !== null && part !== undefined).map(String)
    return parts.length === 0 ? null : parts.join(',')
  }
  return String(value)
}

function errorKindFor(response: Response, mode: 'json' | 'binary'): AzureDevOpsErrorKind | null {
  // Azure DevOps may answer a rejected credential with 203 and an HTML sign-in page.
  if (response.status === 203) return 'unauthorized'
  if (response.status === 401) return 'unauthorized'
  // `redirect: 'manual'`: browsers report an opaque redirect as status 0, Node as 3xx.
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    return 'unauthorized'
  }
  if (response.status === 403) return 'forbidden'
  if (response.status === 404) return 'not-found'
  if (response.status === 429) return 'rate-limited'
  if (!response.ok) return 'unexpected'
  if (mode === 'json' && response.status !== 204 && !isJson(response)) return 'unauthorized'
  return null
}

function isJson(response: Response): boolean {
  const type = response.headers.get('content-type') ?? ''
  return /^application\/([a-z0-9.+-]*\+)?json\b/i.test(type.trim())
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned invalid JSON', response.status)
  }
}

const DEFAULT_MESSAGES: Record<AzureDevOpsErrorKind, string> = {
  unauthorized: 'Azure DevOps did not accept the credentials',
  forbidden: 'This account is not allowed to do that',
  'not-found': 'Not found, or this account cannot see it',
  'rate-limited': 'Azure DevOps is throttling requests; try again shortly',
  network: 'Could not reach Azure DevOps',
  unexpected: 'Azure DevOps returned an unexpected response',
}

/** Uses Azure DevOps's own `message` when the error body is JSON; never echoes headers. */
async function errorMessage(response: Response, kind: AzureDevOpsErrorKind): Promise<string> {
  const fallback = `${DEFAULT_MESSAGES[kind]} (HTTP ${response.status})`
  if (!isJson(response)) return fallback
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const message = body.message
      if (typeof message === 'string' && message.trim().length > 0) {
        return message.trim().slice(0, MAX_ERROR_MESSAGE_LENGTH)
      }
    }
  } catch {
    // Fall through to the generic message.
  }
  return fallback
}

/** Exponential backoff with jitter: attempt n waits ~BASE·2^(n-1), capped at 30 s. */
export function backoffDelay(retry: number, random: () => number): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (retry - 1))
  return Math.round(ceiling / 2 + (random() * ceiling) / 2)
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  )
}
