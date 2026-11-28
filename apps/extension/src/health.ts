/** How long to wait for the server before letting the link open in Azure DevOps. */
export const HEALTH_TIMEOUT_MS = 1500

export type ServerStatus = { running: true; version: string } | { running: false }

export type Fetch = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>

/**
 * Asks the server at `origin` whether it is azdiffs (`GET /api/health` answers
 * `{ name: 'azdiffs', version }`). Anything else, including no answer in time, counts as
 * not running, so a link is never sent to a page that cannot load.
 */
export async function checkServer(
  origin: string,
  fetchImpl: Fetch,
  timeoutMs: number = HEALTH_TIMEOUT_MS,
): Promise<ServerStatus> {
  try {
    const response = await fetchImpl(`${origin}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return { running: false }
    const body: unknown = await response.json()
    if (typeof body !== 'object' || body === null) return { running: false }
    const { name, version } = body as Record<string, unknown>
    if (name !== 'azdiffs') return { running: false }
    return { running: true, version: typeof version === 'string' ? version : 'unknown' }
  } catch {
    return { running: false }
  }
}
