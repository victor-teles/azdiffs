// `POST /api/ai/tools` and `POST /api/ai/summary`: which AI tools are installed, and a
// summary (or, with `mode: 'guide'`, a review guide) of a pull request update made by one
// of them. Both are guarded exactly like `POST /api/token`: without the guard any website
// could spend the user's AI subscription and send code to a provider. Summaries are kept in
// memory per update; guides are never kept here (the page checks them against its own diff).
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ApiRoute } from '../server.ts'
import { isTokenRequestAllowed } from '../token-guard.ts'
import {
  buildGuidePrompt,
  buildSummaryPrompt,
  GUIDE_SCHEMA,
  type SkippedFile,
  type SkipReason,
  SUMMARY_LANGUAGES,
  type SummaryLanguage,
} from './prompt.ts'
import { GUIDE_TIMEOUT_MS, type Summarizer } from './run-tool.ts'
import {
  type AiModel,
  type AiToolId,
  type AiToolInfo,
  adapterFor,
  type DetectedTool,
  toolInfo,
} from './tools.ts'

export const AI_TOOLS_PATH = '/api/ai/tools'
export const AI_SUMMARY_PATH = '/api/ai/summary'

export const MAX_SUMMARY_BODY_BYTES = 1024 * 1024
/** The page trims the diff to this; the server refuses anything larger. */
export const MAX_PATCH_BYTES = 300 * 1024
const CACHE_LIMIT = 50

const SKIP_REASONS: readonly SkipReason[] = [
  'generated',
  'binary',
  'too-large',
  'over-budget',
  'unavailable',
]

export type SummaryErrorKind =
  | 'invalid-request'
  | 'tool-missing'
  | 'too-large'
  | 'busy'
  | 'failed'
  | 'not-signed-in'
  | 'timeout'

const ERROR_STATUS: Readonly<Record<SummaryErrorKind, number>> = {
  'invalid-request': 400,
  'tool-missing': 404,
  'too-large': 413,
  busy: 429,
  failed: 502,
  'not-signed-in': 502,
  timeout: 504,
}

export interface AiToolsResponse {
  /** `models`: what can be chosen instead of the tool's default. */
  tools: (AiToolInfo & { models: readonly AiModel[] })[]
}

export interface SummaryCoverage {
  included: number
  total: number
  skipped: Record<SkipReason, number>
}

/** A summary, as cached and as answered. */
export interface SummaryResponse {
  summary: string
  tool: AiToolId
  /** The model's name; null when the tool's default was used and it did not say which. */
  model: string | null
  /** ISO 8601. */
  generatedAt: string
  iterationId: number
  sourceCommit: string
  language: SummaryLanguage
  coverage: SummaryCoverage
}

/** A review guide: the tool's text, unchecked. The page parses and validates it. */
export interface GuideResponse {
  guide: string
  tool: AiToolId
  /** As in `SummaryResponse`. */
  model: string | null
  /** ISO 8601. */
  generatedAt: string
  iterationId: number
  sourceCommit: string
  language: SummaryLanguage
}

export interface SummaryRequest {
  /** What to make; `summary` when the request names no mode. */
  mode: 'summary' | 'guide'
  tool: string
  /** The id of one of the tool's models; null for its default. */
  model: string | null
  pullRequest: { organization: string; project: string; repository: string; pullRequestId: number }
  iterationId: number
  sourceCommit: string
  title: string
  description: string
  targetBranch: string
  sourceBranch: string
  patch: string
  /** Files in the diff. */
  includedFiles: number
  skipped: SkippedFile[]
  /** The language to write the summary in; `en` when the page does not say. */
  language: SummaryLanguage
  /** Answer from the cache only; never runs a tool. */
  cachedOnly: boolean
  /** Run again even when a summary of this update is cached. */
  regenerate: boolean
}

export interface AiRoutesOptions {
  launchKey: string
  /** Installed tools (detected once, on first use). */
  detectTools(): Promise<readonly DetectedTool[]>
  summarize: Summarizer
  now?: () => number
}

export function createAiRoutes(options: AiRoutesOptions): ApiRoute[] {
  const cache = createSummaryCache(CACHE_LIMIT)
  // One run at a time per server.
  let running = false

  const tools: ApiRoute = {
    method: '*',
    path: AI_TOOLS_PATH,
    handle: async (request, response) => {
      if (!guard(options.launchKey, request, response)) return
      if ((await readBody(request, 1024)) === null) {
        return send(response, 400, { error: 'invalid-request' })
      }
      const body: AiToolsResponse = {
        tools: (await options.detectTools()).map((tool) => ({
          ...toolInfo(tool),
          models: adapterFor(tool.id).models,
        })),
      }
      return send(response, 200, body)
    },
  }

  const summary: ApiRoute = {
    method: '*',
    path: AI_SUMMARY_PATH,
    handle: async (request, response) => {
      if (!guard(options.launchKey, request, response)) return
      if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) {
        return fail(response, 'invalid-request')
      }
      const text = await readBody(request, MAX_SUMMARY_BODY_BYTES)
      if (text === null) return fail(response, 'too-large')
      const parsed = parseSummaryRequest(text)
      if (parsed === 'invalid') return fail(response, 'invalid-request')
      if (parsed === 'too-large') return fail(response, 'too-large')

      const tool = (await options.detectTools()).find((candidate) => candidate.id === parsed.tool)
      if (tool === undefined) return fail(response, 'tool-missing')

      // Only a model from the fixed list reaches the command line.
      const model = adapterFor(tool.id).models.find(({ id }) => id === parsed.model)
      if (parsed.model !== null && model === undefined) return fail(response, 'invalid-request')

      if (parsed.cachedOnly) {
        return send(response, 200, cache.latest(parsed, tool.id) ?? { summary: null })
      }
      if (parsed.mode === 'summary' && !parsed.regenerate) {
        const cached = cache.exact(parsed, tool.id)
        if (cached !== undefined) return send(response, 200, cached)
      }
      if (parsed.patch.length === 0) return fail(response, 'invalid-request')
      if (running) return fail(response, 'busy')

      running = true
      // The page cancelled or went away: stop the tool.
      const controller = new AbortController()
      const onClose = (): void => {
        if (!response.writableFinished) controller.abort()
      }
      response.once('close', onClose)
      try {
        const outcome = await options.summarize(tool, promptFor(parsed), controller.signal, {
          ...(model === undefined ? {} : { model: model.id }),
          ...(parsed.mode === 'guide' ? { schema: GUIDE_SCHEMA, timeoutMs: GUIDE_TIMEOUT_MS } : {}),
        })
        if (outcome.kind === 'error') {
          if (outcome.error === 'aborted' || controller.signal.aborted) return
          return fail(response, outcome.error)
        }
        const made = {
          tool: tool.id,
          model: outcome.model ?? model?.name ?? null,
          generatedAt: new Date((options.now ?? Date.now)()).toISOString(),
          iterationId: parsed.iterationId,
          sourceCommit: parsed.sourceCommit,
          language: parsed.language,
        }
        if (parsed.mode === 'guide') {
          if (controller.signal.aborted) return
          const guide: GuideResponse = { guide: outcome.text, ...made }
          return send(response, 200, guide)
        }
        const result: SummaryResponse = {
          summary: outcome.text,
          ...made,
          coverage: coverageOf(parsed),
        }
        cache.set(parsed, tool.id, result)
        if (controller.signal.aborted) return
        return send(response, 200, result)
      } finally {
        running = false
        response.off('close', onClose)
      }
    },
  }

  return [tools, summary]
}

function promptFor(request: SummaryRequest): string {
  const { organization, project, repository } = request.pullRequest
  const build = request.mode === 'guide' ? buildGuidePrompt : buildSummaryPrompt
  return build({
    title: request.title,
    description: request.description,
    repository: `${organization}/${project}/${repository}`,
    targetBranch: request.targetBranch,
    sourceBranch: request.sourceBranch,
    skipped: request.skipped,
    patch: request.patch,
    language: request.language,
  })
}

function coverageOf(request: SummaryRequest): SummaryCoverage {
  const skipped = Object.fromEntries(SKIP_REASONS.map((reason) => [reason, 0])) as Record<
    SkipReason,
    number
  >
  for (const file of request.skipped) skipped[file.reason]++
  return {
    included: request.includedFiles,
    total: request.includedFiles + request.skipped.length,
    skipped,
  }
}

// --- cache ----------------------------------------------------------------------

interface SummaryCache {
  exact(request: SummaryRequest, tool: AiToolId): SummaryResponse | undefined
  /** This update's summary, else the newest of an earlier update (the page says it is stale). */
  latest(request: SummaryRequest, tool: AiToolId): SummaryResponse | undefined
  set(request: SummaryRequest, tool: AiToolId, value: SummaryResponse): void
}

/** Per language too: a summary in another language is not this reader's summary. */
function pullRequestKey(request: SummaryRequest, tool: AiToolId): string {
  const { organization, project, repository, pullRequestId } = request.pullRequest
  return JSON.stringify([
    tool,
    request.language,
    organization.toLowerCase(),
    project,
    repository,
    pullRequestId,
  ])
}

/** An update's content never changes, so the diff itself is not part of the key. */
function updateKey(request: SummaryRequest, tool: AiToolId): string {
  return `${pullRequestKey(request, tool)}:${request.iterationId}:${request.sourceCommit.toLowerCase()}`
}

function createSummaryCache(limit: number): SummaryCache {
  const entries = new Map<string, { pullRequest: string; value: SummaryResponse }>()
  return {
    exact: (request, tool) => entries.get(updateKey(request, tool))?.value,
    latest(request, tool) {
      const exact = entries.get(updateKey(request, tool))
      if (exact !== undefined) return exact.value
      const pullRequest = pullRequestKey(request, tool)
      let newest: SummaryResponse | undefined
      for (const entry of entries.values()) {
        if (entry.pullRequest !== pullRequest) continue
        if (entry.value.iterationId > request.iterationId) continue
        if (newest === undefined || entry.value.iterationId > newest.iterationId) {
          newest = entry.value
        }
      }
      return newest
    },
    set(request, tool, value) {
      const key = updateKey(request, tool)
      entries.delete(key)
      entries.set(key, { pullRequest: pullRequestKey(request, tool), value })
      while (entries.size > limit) {
        const oldest = entries.keys().next().value
        if (oldest === undefined) break
        entries.delete(oldest)
      }
    },
  }
}

// --- request parsing --------------------------------------------------------------

const MAX_NAME = 256
const MAX_TITLE = 1024
const MAX_DESCRIPTION = 64 * 1024
const MAX_BRANCH = 1024
const MAX_PATH = 4096
const MAX_SKIPPED = 20_000
const COMMIT = /^[0-9a-f]{40}$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number, min = 0): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max
}

function count(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function flag(value: unknown): boolean | null {
  if (value === undefined) return false
  return typeof value === 'boolean' ? value : null
}

/** The request, or why it is refused. Types and lengths are checked field by field. */
export function parseSummaryRequest(raw: string): SummaryRequest | 'invalid' | 'too-large' {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return 'invalid'
  }
  if (!isRecord(body) || !isRecord(body.pullRequest)) return 'invalid'
  const pr = body.pullRequest
  const cachedOnly = flag(body.cachedOnly)
  const regenerate = flag(body.regenerate)
  const model = body.model === undefined ? null : body.model
  // Only the page's guide request names a mode; anything else keeps the summary contract.
  const mode = body.mode === undefined ? 'summary' : body.mode === 'guide' ? 'guide' : null
  const language =
    body.language === undefined
      ? 'en'
      : SUMMARY_LANGUAGES.find((candidate) => candidate === body.language)
  if (
    mode === null ||
    language === undefined ||
    !text(body.tool, 32, 1) ||
    (model !== null && !text(model, 64, 1)) ||
    !text(pr.organization, MAX_NAME, 1) ||
    !text(pr.project, MAX_NAME, 1) ||
    !text(pr.repository, MAX_NAME, 1) ||
    !count(pr.pullRequestId, 1) ||
    !count(body.iterationId, 1) ||
    typeof body.sourceCommit !== 'string' ||
    !COMMIT.test(body.sourceCommit) ||
    !text(body.title, MAX_TITLE) ||
    !text(body.description, MAX_DESCRIPTION) ||
    !text(body.targetBranch, MAX_BRANCH) ||
    !text(body.sourceBranch, MAX_BRANCH) ||
    typeof body.patch !== 'string' ||
    !count(body.includedFiles, 0) ||
    !Array.isArray(body.skipped) ||
    body.skipped.length > MAX_SKIPPED ||
    cachedOnly === null ||
    regenerate === null ||
    // Guides are never cached here, so there is nothing to look up.
    (mode === 'guide' && cachedOnly)
  ) {
    return 'invalid'
  }
  const skipped: SkippedFile[] = []
  for (const entry of body.skipped as unknown[]) {
    if (!isRecord(entry) || !text(entry.path, MAX_PATH, 1)) return 'invalid'
    const reason = SKIP_REASONS.find((candidate) => candidate === entry.reason)
    if (reason === undefined) return 'invalid'
    skipped.push({ path: entry.path, reason })
  }
  if (Buffer.byteLength(body.patch, 'utf8') > MAX_PATCH_BYTES) return 'too-large'
  return {
    mode,
    tool: body.tool,
    model,
    pullRequest: {
      organization: pr.organization,
      project: pr.project,
      repository: pr.repository,
      pullRequestId: pr.pullRequestId,
    },
    iterationId: body.iterationId,
    sourceCommit: body.sourceCommit,
    title: body.title,
    description: body.description,
    targetBranch: body.targetBranch,
    sourceBranch: body.sourceBranch,
    patch: body.patch,
    includedFiles: body.includedFiles,
    skipped,
    language,
    cachedOnly,
    regenerate,
  }
}

// --- transport ----------------------------------------------------------------------

/** The same empty `403` as `/api/token` for anything failing the guard. */
function guard(launchKey: string, request: IncomingMessage, response: ServerResponse): boolean {
  if (isTokenRequestAllowed(request.method, request.headers, launchKey)) return true
  response.writeHead(403, { 'Cache-Control': 'no-store', 'Content-Length': 0 })
  response.end()
  request.resume()
  return false
}

/** The body as text, or null when it is larger than `maxBytes` (read to the end either way). */
function readBody(request: IncomingMessage, maxBytes: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
    })
    request.once('end', () =>
      resolve(size > maxBytes ? null : Buffer.concat(chunks).toString('utf8')),
    )
    request.once('error', reject)
  })
}

function fail(response: ServerResponse, error: SummaryErrorKind): void {
  send(response, ERROR_STATUS[error], { error })
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  response.end(payload)
}
