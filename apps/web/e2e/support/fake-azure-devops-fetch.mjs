// Preloaded with `node --import` into an azdiffs server under test that has a PAT saved.
// The CLI validates a saved PAT with one connectionData call on start; this answers it
// from the fixture, and refuses every other Azure DevOps request, so nothing reaches the
// network. Accepted credential: AZDIFFS_E2E_EXPECTED_AUTHORIZATION (a fake token's header).
import { readFileSync } from 'node:fs'

const CONNECTION_DATA = readFileSync(
  new URL('../fixtures/connection-data.json', import.meta.url),
  'utf8',
)
const expected = process.env.AZDIFFS_E2E_EXPECTED_AUTHORIZATION
const realFetch = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const azureDevOps = url.hostname === 'dev.azure.com' || url.hostname.endsWith('visualstudio.com')
  if (!azureDevOps) return realFetch(input, init)

  const authorization = new Headers(init?.headers).get('authorization')
  const json = { 'content-type': 'application/json; charset=utf-8' }
  if (url.pathname.endsWith('/_apis/connectionData') && authorization === expected) {
    return new Response(CONNECTION_DATA, { headers: json })
  }
  return new Response(JSON.stringify({ message: 'fake Azure DevOps: request refused' }), {
    status: 401,
    headers: json,
  })
}
