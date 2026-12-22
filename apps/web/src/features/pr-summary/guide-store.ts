// Review guides in memory only: the guide itself in the query cache, keyed by everything
// that makes it true (who, which update, which language and tool), and what the reviewer
// does with it (what is open, points set aside, behaviors that look right) next to it. Both
// are gone on reload. Nothing of a guide reaches storage or a URL, except a comment the
// reviewer edited and has not sent yet, which is a draft like any other.
import type { Iteration, PullRequest } from '@azdiffs/azure-devops'
import { skipToken, useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { type Locale, useLocale } from '../../i18n/index.ts'
import type { FilesScope } from '../pr-files/queries.ts'
import { useCurrentUser } from '../session/queries.ts'
import type { AiToolId } from './api.ts'
import type { CitedLine } from './changed-lines.ts'
import type { ReviewGuide } from './guide.ts'
import { useChosenTool } from './tool-choice.ts'

/** A guide and what it was made from. */
export interface GuideRecord {
  guide: ReviewGuide
  tool: AiToolId
  /** The model that made it; null when it is not known. */
  model: string | null
  iterationId: number
  /** ISO 8601. */
  generatedAt: string
  /** The prompt included both: after an edit the guide no longer describes this pull request. */
  title: string
  description: string
}

export interface GuideIdentity {
  organization: string
  repositoryId: string
  pullRequestId: number
  /** The signed-in user's id: another account never sees this one's analysis. */
  viewer: string
  iterationId: number
  sourceCommit: string
  language: Locale
  tool: string
}

export function guideKey(identity: GuideIdentity) {
  return [
    'ai',
    'guide',
    identity.organization.toLowerCase(),
    identity.repositoryId,
    identity.pullRequestId,
    identity.viewer,
    identity.iterationId,
    identity.sourceCommit,
    identity.language,
    identity.tool,
  ] as const
}

/** Long enough to look at other tabs and come back. */
const KEEP_MS = 60 * 60_000

export interface GuideLookup {
  /** Where this update's guide is kept; null while it cannot be told, or without a tool. */
  key: ReturnType<typeof guideKey> | null
  record: GuideRecord | null
  /** The signed-in user or the update is still unknown: "no guide" is not certain yet. */
  loading: boolean
}

/**
 * The guide of `latest` for this viewer, language and tool. Only a click makes one: this
 * never fetches. `tool` is the one in use where it is known, else the reviewer's choice.
 */
export function useGuide({
  scope,
  pullRequest,
  latest,
  tool,
}: {
  scope: FilesScope
  pullRequest: PullRequest
  latest: Iteration | undefined
  tool?: AiToolId
}): GuideLookup {
  const language = useLocale()
  const viewer = useCurrentUser(scope.organization).data?.id
  const chosen = useChosenTool()
  const toolId = tool ?? chosen
  const key =
    viewer === undefined || latest === undefined || latest.sourceCommit === null || toolId === null
      ? null
      : guideKey({
          organization: scope.organization,
          repositoryId: scope.repositoryId,
          pullRequestId: scope.pullRequestId,
          viewer,
          iterationId: latest.id,
          sourceCommit: latest.sourceCommit,
          language,
          tool: toolId,
        })
  const { data } = useQuery<GuideRecord>({
    queryKey: key ?? ['ai', 'guide', 'none'],
    queryFn: skipToken,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: KEEP_MS,
    // A new analysis is a new record even when it says the same: its session starts over.
    structuralSharing: false,
  })
  const current =
    data !== undefined &&
    data.title === pullRequest.title &&
    data.description === pullRequest.description
  return {
    key,
    record: current ? data : null,
    loading: viewer === undefined || latest === undefined,
  }
}

// --- the reviewer's side --------------------------------------------------------------

/** What a behavior can show besides its situations and points. */
export type ExtraView = 'story' | 'map' | 'files'

/** How one behavior is shown. */
export interface BehaviorSession {
  open: boolean
  /** Opened by the reviewer; null shows none. */
  extra: ExtraView | null
  /** The highlighted step on the map and in the files, if any. */
  stepId: string | null
  /** The highlighted step of its story, from 1; 0 for none. */
  storyStep: number
}

const CLOSED: BehaviorSession = { open: false, extra: null, stepId: null, storyStep: 0 }

export interface GuideSession {
  behaviors: ReadonlyMap<string, BehaviorSession>
  /** The files outside every behavior are listed. */
  otherOpen: boolean
  /** Points (their line ids) the reviewer said are no problem. */
  dismissed: ReadonlySet<string>
  /** Behaviors that look right to the reviewer. It is a note, never a vote. */
  right: ReadonlySet<string>
}

/** Where an action on the guide leads in Files: one changed line, one file, or the first unviewed one. */
export type GuideTarget =
  | { kind: 'line'; line: CitedLine }
  | { kind: 'file'; path: string }
  | { kind: 'start' }

interface SessionEntry {
  state: GuideSession
  target: GuideTarget | null
  listeners: Set<() => void>
}

/** Held by the record itself: a new guide, update or account has no session yet. */
const sessions = new WeakMap<GuideRecord, SessionEntry>()

function entryOf(record: GuideRecord): SessionEntry {
  const existing = sessions.get(record)
  if (existing !== undefined) return existing
  // The first behavior is the one that needs the reviewer most (guide.ts).
  const first = record.guide.groups[0]
  const entry: SessionEntry = {
    state: {
      behaviors: new Map(first === undefined ? [] : [[first.id, { ...CLOSED, open: true }]]),
      otherOpen: false,
      dismissed: new Set(),
      right: new Set(),
    },
    target: null,
    listeners: new Set(),
  }
  sessions.set(record, entry)
  return entry
}

export function useGuideSession(record: GuideRecord): GuideSession {
  const entry = entryOf(record)
  return useSyncExternalStore(
    (listener) => {
      entry.listeners.add(listener)
      return () => entry.listeners.delete(listener)
    },
    () => entry.state,
  )
}

export function updateGuideSession(record: GuideRecord, change: Partial<GuideSession>): void {
  const entry = entryOf(record)
  entry.state = { ...entry.state, ...change }
  for (const listener of entry.listeners) listener()
}

export function behaviorOf(session: GuideSession, groupId: string): BehaviorSession {
  return session.behaviors.get(groupId) ?? CLOSED
}

export function updateBehavior(
  record: GuideRecord,
  groupId: string,
  change: Partial<BehaviorSession>,
): void {
  const { state } = entryOf(record)
  const behaviors = new Map(state.behaviors)
  behaviors.set(groupId, { ...behaviorOf(state, groupId), ...change })
  updateGuideSession(record, { behaviors })
}

/** Adds the id to what the reviewer marked, or takes it back. */
export function toggleMark(record: GuideRecord, mark: 'dismissed' | 'right', id: string): void {
  const marked = new Set(entryOf(record).state[mark])
  if (!marked.delete(id)) marked.add(id)
  updateGuideSession(record, { [mark]: marked })
}

/** Leaves a target for the Files page, which takes it once when it opens. */
export function leaveTarget(record: GuideRecord, target: GuideTarget): void {
  entryOf(record).target = target
}

export function takeTarget(record: GuideRecord): GuideTarget | null {
  const entry = entryOf(record)
  const { target } = entry
  entry.target = null
  return target
}
