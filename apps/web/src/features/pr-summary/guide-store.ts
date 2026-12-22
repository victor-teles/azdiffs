// Review guides in memory only: the guide itself in the query cache, keyed by everything
// that makes it true (who, which update, which language and tool), and what the reviewer
// does with it (selection, filters, checked and dismissed findings, an answer for each
// behavior) next to it. Both are gone on reload. Nothing of a guide reaches storage or a URL,
// except the question "Ask the author" puts in the discussion's draft (ask-author.ts).
import type { Iteration, PullRequest } from '@azdiffs/azure-devops'
import { skipToken, useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { type Locale, useLocale } from '../../i18n/index.ts'
import type { FilesScope } from '../pr-files/queries.ts'
import { useCurrentUser } from '../session/queries.ts'
import type { AiToolId } from './api.ts'
import { type CitedLine, lineId } from './changed-lines.ts'
import { type FindingCategory, firstGroupId, type GuideFinding, type ReviewGuide } from './guide.ts'
import { useChosenTool } from './tool-choice.ts'

/** A guide and what it was made from. */
export interface GuideRecord {
  guide: ReviewGuide
  tool: AiToolId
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

/** A human looked at the finding (`checked`) or set it aside; neither says it is fixed. */
export type FindingMark = 'checked' | 'dismissed'

/** The reviewer's own answer for a behavior. It is never a vote. */
export type Answer = 'right' | 'tried' | 'asked'

export interface GuideSession {
  groupId: string
  /** The highlighted step, if any. */
  stepId: string | null
  /** The open finding, if any; its step is then the highlighted one. */
  findingId: string | null
  /** The view the reviewer chose; a behavior without a story shows its steps. */
  view: 'story' | 'steps'
  /** How the steps are shown; a map that does not fit still shows as a list. */
  stepsView: 'map' | 'list'
  /** The highlighted step of this behavior's story, from 1; 0 for none. */
  storyStep: number
  category: FindingCategory | 'all'
  showDismissed: boolean
  marks: ReadonlyMap<string, FindingMark>
  /** By behavior. */
  answers: ReadonlyMap<string, Answer>
  /** The behavior whose question waits, unsent, in the discussion's draft. */
  asking: string | null
  /** What was opened from the Overview: line ids (`lineId`) and file paths. */
  opened: ReadonlySet<string>
}

/** Where an action on the map leads in Files: one changed line, one file, or the first unviewed one. */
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
  const first = record.guide.findings[0]
  const entry: SessionEntry = {
    state: {
      groupId: firstGroupId(record.guide),
      stepId: first?.stepId ?? null,
      findingId: first?.id ?? null,
      view: 'story',
      stepsView: 'map',
      storyStep: 0,
      category: 'all',
      showDismissed: false,
      marks: new Map(),
      answers: new Map(),
      asking: null,
      opened: new Set(),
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
  const { groupId } = entry.state
  const other = change.groupId !== undefined && change.groupId !== groupId
  // Another behavior is another story: it starts from its beginning.
  entry.state = { ...entry.state, ...(other ? { storyStep: 0 } : {}), ...change }
  for (const listener of entry.listeners) listener()
}

/** Opens a finding: shows its behavior's steps with its own highlighted, whatever was filtered out. */
export function selectFinding(record: GuideRecord, finding: GuideFinding): void {
  const { state } = entryOf(record)
  updateGuideSession(record, {
    groupId: finding.groupId,
    stepId: finding.stepId,
    findingId: finding.id,
    view: 'steps',
    category: state.category === finding.category ? state.category : 'all',
    showDismissed: state.showDismissed || state.marks.get(finding.id) === 'dismissed',
  })
}

/** `null` opens the finding again. */
export function markFinding(record: GuideRecord, id: string, mark: FindingMark | null): void {
  const marks = new Map(entryOf(record).state.marks)
  if (mark === null) marks.delete(id)
  else marks.set(id, mark)
  updateGuideSession(record, { marks })
}

/** `null` takes the answer back. */
export function answerBehavior(record: GuideRecord, groupId: string, answer: Answer | null): void {
  const answers = new Map(entryOf(record).state.answers)
  if (answer === null) answers.delete(groupId)
  else answers.set(groupId, answer)
  updateGuideSession(record, { answers })
}

/** Leaves a target for the Files page, which takes it once when it opens. */
export function leaveTarget(record: GuideRecord, target: GuideTarget): void {
  const entry = entryOf(record)
  entry.target = target
  if (target.kind === 'start') return
  const id = target.kind === 'line' ? lineId(target.line) : target.path
  updateGuideSession(record, { opened: new Set(entry.state.opened).add(id) })
}

export function takeTarget(record: GuideRecord): GuideTarget | null {
  const entry = entryOf(record)
  const { target } = entry
  entry.target = null
  return target
}
