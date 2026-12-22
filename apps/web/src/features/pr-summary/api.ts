// The page's side of `/api/ai/*` on the local server: which AI tools are installed,
// summaries and review guides. Guarded by the launch key, like `/api/token`. Errors carry
// a kind only.
import * as v from 'valibot'
import type { Locale } from '../../i18n/locale.ts'
import { readLaunchKey } from '../session/launch-key.ts'
import type { SkippedFile } from './collect.ts'

const LAUNCH_KEY_HEADER = 'X-Azdiffs-Key'

export type AiToolId = 'claude' | 'codex' | 'copilot'

const ToolSchema = v.object({
  id: v.picklist(['claude', 'codex', 'copilot']),
  name: v.pipe(v.string(), v.minLength(1)),
  provider: v.pipe(v.string(), v.minLength(1)),
  /** What can be chosen instead of the tool's default; often nothing. */
  models: v.optional(v.array(v.object({ id: v.string(), name: v.string() })), []),
})
export type AiTool = v.InferOutput<typeof ToolSchema>

const ToolsSchema = v.object({ tools: v.array(ToolSchema) })

const count = v.pipe(v.number(), v.integer(), v.minValue(0))

const SummarySchema = v.object({
  summary: v.string(),
  tool: v.picklist(['claude', 'codex', 'copilot']),
  /** The model that wrote it; null when it is not known. */
  model: v.optional(v.nullable(v.string()), null),
  generatedAt: v.string(),
  iterationId: count,
  sourceCommit: v.string(),
  coverage: v.object({
    included: count,
    total: count,
    skipped: v.object({
      generated: count,
      binary: count,
      'too-large': count,
      'over-budget': count,
      unavailable: count,
    }),
  }),
})
export type Summary = v.InferOutput<typeof SummarySchema>

const GuideAnswerSchema = v.object({
  guide: v.string(),
  tool: v.picklist(['claude', 'codex', 'copilot']),
  model: v.optional(v.nullable(v.string()), null),
  generatedAt: v.string(),
  iterationId: count,
  sourceCommit: v.string(),
})
/** A review guide as the tool wrote it: text to parse and check (`guide.ts`). */
export type GuideAnswer = v.InferOutput<typeof GuideAnswerSchema>

const LookupSchema = v.union([SummarySchema, v.object({ summary: v.null() })])

const ErrorSchema = v.object({ error: v.string() })

export type SummaryErrorKind =
  | 'tool-missing'
  | 'not-signed-in'
  | 'timeout'
  | 'too-large'
  | 'busy'
  | 'failed'
  /** Every file was left out, or none could be loaded: there is nothing to send. */
  | 'nothing-to-summarize'
  /** The tool answered, but not with a guide that matches the changes. */
  | 'unusable-guide'
  /** The page has no launch key, the server refused it, or did not answer. */
  | 'server'

export class SummaryError extends Error {
  override readonly name = 'SummaryError'
  readonly kind: SummaryErrorKind

  constructor(kind: SummaryErrorKind) {
    super(`Summary failed: ${kind}`)
    this.kind = kind
  }
}

export interface SummaryTarget {
  tool: AiToolId
  pullRequest: { organization: string; project: string; repository: string; pullRequestId: number }
  iterationId: number
  sourceCommit: string
  /** The page's language: the summary is written in it, and cached per language. */
  language: Locale
}

export interface SummaryContent {
  title: string
  description: string
  targetBranch: string
  sourceBranch: string
  patch: string
  includedFiles: number
  skipped: SkippedFile[]
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const key = readLaunchKey()
  if (key === null) throw new SummaryError('server')
  try {
    return await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [LAUNCH_KEY_HEADER]: key },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal === undefined ? {} : { signal }),
    })
  } catch (error) {
    if (signal?.aborted === true) throw error
    throw new SummaryError('server')
  }
}

/** The installed tools; an empty list when there are none or the server cannot say. */
export async function listAiTools(): Promise<AiTool[]> {
  try {
    const response = await post('/api/ai/tools', {})
    if (!response.ok) return []
    const parsed = v.safeParse(ToolsSchema, await response.json().catch(() => null))
    return parsed.success ? parsed.output.tools : []
  } catch {
    return []
  }
}

const EMPTY_CONTENT: SummaryContent = {
  title: '',
  description: '',
  targetBranch: '',
  sourceBranch: '',
  patch: '',
  includedFiles: 0,
  skipped: [],
}

/**
 * A summary already made for this update during the server's lifetime, else the newest
 * one of an earlier update, else null. Never runs a tool and needs no file contents.
 */
export async function lookupSummary(target: SummaryTarget): Promise<Summary | null> {
  const response = await post('/api/ai/summary', {
    ...target,
    ...EMPTY_CONTENT,
    cachedOnly: true,
  })
  if (!response.ok) throw await errorOf(response)
  const parsed = v.safeParse(LookupSchema, await response.json().catch(() => null))
  if (!parsed.success) throw new SummaryError('server')
  return parsed.output.summary === null ? null : (parsed.output as Summary)
}

export async function generateSummary(
  target: SummaryTarget,
  content: SummaryContent,
  options: { model: string | null; regenerate: boolean; signal: AbortSignal },
): Promise<Summary> {
  const response = await post(
    '/api/ai/summary',
    { ...target, ...content, model: options.model, regenerate: options.regenerate },
    options.signal,
  )
  if (!response.ok) throw await errorOf(response)
  const parsed = v.safeParse(SummarySchema, await response.json().catch(() => null))
  if (!parsed.success) throw new SummaryError('failed')
  return parsed.output
}

/** Runs the tool for a review guide. Nothing keeps it but the caller. */
export async function generateGuide(
  target: SummaryTarget,
  content: SummaryContent,
  { model, signal }: { model: string | null; signal: AbortSignal },
): Promise<GuideAnswer> {
  const body = { ...target, ...content, model, mode: 'guide' }
  const response = await post('/api/ai/summary', body, signal)
  if (!response.ok) throw await errorOf(response)
  const parsed = v.safeParse(GuideAnswerSchema, await response.json().catch(() => null))
  if (!parsed.success) throw new SummaryError('failed')
  return parsed.output
}

const KINDS: readonly SummaryErrorKind[] = [
  'tool-missing',
  'not-signed-in',
  'timeout',
  'too-large',
  'busy',
  'failed',
]

async function errorOf(response: Response): Promise<SummaryError> {
  if (response.status === 403) return new SummaryError('server')
  const parsed = v.safeParse(ErrorSchema, await response.json().catch(() => null))
  const kind = KINDS.find((candidate) => parsed.success && candidate === parsed.output.error)
  if (kind !== undefined) return new SummaryError(kind)
  return new SummaryError(response.status >= 500 && response.status !== 502 ? 'server' : 'failed')
}
