import { createReadStream } from 'node:fs'
import {
  createServer,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { INDEX_FILE, lookupStatic, NO_CACHE } from './static.ts'

export const HOST = '127.0.0.1'
export const APP_NAME = 'azdiffs'

export interface HealthResponse {
  name: typeof APP_NAME
  version: string
}

export interface ServerOptions {
  version: string
  /** Directory holding the built interface, or null to serve only `/api/*` (development). */
  webRoot: string | null
  /** Further `/api` routes, such as the token endpoint. */
  apiRoutes?: readonly ApiRoute[]
}

export interface RunningServer {
  server: Server
  port: number
  origin: string
  close(): Promise<void>
}

export type ApiHandler = (
  request: IncomingMessage,
  response: ServerResponse,
) => void | Promise<void>

export interface ApiRoute {
  /** An HTTP method, or `*` for a handler that answers every method itself. */
  method: string
  path: string
  handle: ApiHandler
}

const SECURITY_HEADERS: Readonly<OutgoingHttpHeaders> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

/**
 * Sent with every HTML response. A script injected into the page could call the token
 * endpoint, so only same-origin scripts run and only Azure DevOps is reachable.
 * `style-src 'unsafe-inline'`: the diff engine injects styles into shadow roots.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ')

export function createAppServer(options: ServerOptions): Server {
  const routes: readonly ApiRoute[] = [
    {
      method: 'GET',
      path: '/api/health',
      handle: (_request, response) => {
        const body: HealthResponse = { name: APP_NAME, version: options.version }
        sendJson(response, 200, body)
      },
    },
    ...(options.apiRoutes ?? []),
  ]

  return createServer((request, response) => {
    handleRequest(options, routes, request, response).catch(() => {
      if (!response.headersSent) sendJson(response, 500, { error: 'internal-error' })
      else response.destroy()
    })
  })
}

/** Starts listening on the loopback interface. Rejects with the listen error (e.g. EADDRINUSE). */
export function startServer(options: ServerOptions, port: number): Promise<RunningServer> {
  const server = createAppServer(options)
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(port, HOST, () => {
      server.off('error', reject)
      // listen() on a TCP host always yields an AddressInfo, never a pipe name.
      const address = server.address() as AddressInfo
      resolvePromise({
        server,
        port: address.port,
        origin: `http://${HOST}:${address.port}`,
        close: () => closeServer(server),
      })
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolvePromise) => {
    server.close(() => resolvePromise())
    server.closeAllConnections()
  })
}

async function handleRequest(
  options: ServerOptions,
  routes: readonly ApiRoute[],
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (value !== undefined) response.setHeader(name, value)
  }

  const method = request.method ?? 'GET'
  const pathname = pathnameOf(request.url)

  if (pathname === '/api' || pathname.startsWith('/api/')) {
    const matches = routes.filter((route) => route.path === pathname)
    const route = matches.find(
      (candidate) => candidate.method === method || candidate.method === '*',
    )
    if (route !== undefined) return route.handle(request, response)
    if (matches.length > 0) {
      response.setHeader('Allow', matches.map((candidate) => candidate.method).join(', '))
      return sendJson(response, 405, { error: 'method-not-allowed' })
    }
    return sendJson(response, 404, { error: 'not-found' })
  }

  if (method !== 'GET' && method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD')
    return sendText(response, 405, 'Method not allowed')
  }

  if (options.webRoot === null) {
    return sendText(response, 404, 'This server only serves /api in development.')
  }

  const lookup = await lookupStatic(options.webRoot, pathname)
  switch (lookup.kind) {
    case 'file':
      return sendFile(request, response, lookup.filePath, lookup.contentType, lookup.cacheControl)
    case 'fallback':
      return sendFile(
        request,
        response,
        resolve(options.webRoot, INDEX_FILE),
        'text/html; charset=utf-8',
        NO_CACHE,
      )
    case 'not-found':
      return sendText(response, 404, 'Not found')
  }
}

function pathnameOf(rawUrl: string | undefined): string {
  const url = rawUrl ?? '/'
  const queryStart = url.search(/[?#]/)
  return queryStart === -1 ? url : url.slice(0, queryStart)
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  response.end(payload)
}

function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  response.end(body)
}

function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  filePath: string,
  contentType: string,
  cacheControl: string,
): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const stream = createReadStream(filePath)
    stream.once('error', reject)
    stream.once('open', () => {
      response.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
        ...(contentType.startsWith('text/html')
          ? { 'Content-Security-Policy': CONTENT_SECURITY_POLICY }
          : {}),
      })
      if (request.method === 'HEAD') {
        stream.destroy()
        response.end()
        resolvePromise()
        return
      }
      stream.pipe(response)
      response.once('finish', () => resolvePromise())
      response.once('close', () => resolvePromise())
    })
  })
}
