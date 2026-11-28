// Unsaved conflict choices, kept in the browser (localStorage) until "Mark resolved" saves
// them, so a reload or a new push does not lose work. Region decisions are stored by a
// fingerprint of the region's three versions: after new commits, a decision comes back
// wherever the region is byte-identical, and the others are reported as no longer fitting.
import type { KeyValueStorage } from '../pr-files/viewed-store.ts'
import type { Decision, FileChoices } from './choices.ts'
import type { ConflictRegion, Side } from './merge3.ts'
import type { AutoMark, SafeReason } from './safe.ts'

export interface ConflictDraftScope {
  organization: string
  repositoryId: string
  pullRequestId: number
}

export interface StoredDraft {
  /** The file's three blob ids: whole-file choices and edits apply only to these versions. */
  fileKey: string
  regions: Record<string, Decision>
  /** Decisions "Fill safe choices" made, by region fingerprint, until changed. */
  auto?: Record<string, AutoMark>
  wholeFile: Side | null
  fileEdit: string[] | null
}

export interface RestoredChoices {
  choices: FileChoices
  /** Decisions that no longer fit the file's current conflicts. */
  dropped: number
}

/** FNV-1a over the region's versions; collisions only cost a draft decision. */
export function regionFingerprint(region: ConflictRegion): string {
  const text = [region.base, region.source, region.target]
    .map((lines) => lines.join('\n'))
    .join('\u0000')
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${hash.toString(16)}:${text.length}`
}

export function toDraft(
  fileKey: string,
  regions: readonly ConflictRegion[],
  choices: FileChoices,
): StoredDraft | null {
  const stored: Record<string, Decision> = {}
  const auto: Record<string, AutoMark> = {}
  for (const region of regions) {
    const decision = choices.decisions[region.index]
    if (decision === undefined) continue
    const fingerprint = regionFingerprint(region)
    stored[fingerprint] = decision
    const mark = choices.auto?.[region.index]
    if (mark !== undefined) auto[fingerprint] = mark
  }
  if (Object.keys(stored).length === 0 && choices.wholeFile === null && choices.fileEdit === null) {
    return null
  }
  return {
    fileKey,
    regions: stored,
    ...(Object.keys(auto).length === 0 ? {} : { auto }),
    wholeFile: choices.wholeFile,
    fileEdit: choices.fileEdit,
  }
}

export function fromDraft(
  draft: StoredDraft,
  fileKey: string,
  regions: readonly ConflictRegion[],
): RestoredChoices {
  const decisions: Record<number, Decision> = {}
  const auto: Record<number, AutoMark> = {}
  const used = new Set<string>()
  for (const region of regions) {
    const fingerprint = regionFingerprint(region)
    const decision = draft.regions[fingerprint]
    if (decision !== undefined) {
      decisions[region.index] = decision
      used.add(fingerprint)
      const mark = draft.auto?.[fingerprint]
      if (mark !== undefined) auto[region.index] = mark
    }
  }
  const sameFile = draft.fileKey === fileKey
  const dropped =
    Object.keys(draft.regions).filter((fingerprint) => !used.has(fingerprint)).length +
    (!sameFile && (draft.wholeFile !== null || draft.fileEdit !== null) ? 1 : 0)
  return {
    choices: {
      decisions,
      wholeFile: sameFile ? draft.wholeFile : null,
      fileEdit: sameFile ? draft.fileEdit : null,
      ...(Object.keys(auto).length === 0 ? {} : { auto }),
    },
    dropped,
  }
}

export interface ConflictDraftStore {
  read(path: string): StoredDraft | null
  /** Null removes the draft. */
  write(path: string, draft: StoredDraft | null): void
}

export function conflictDraftKey(scope: ConflictDraftScope): string {
  return `azdiffs:conflicts:${scope.organization.toLowerCase()}:${scope.repositoryId.toLowerCase()}:${scope.pullRequestId}`
}

/** Never throws: storage that cannot be used behaves as an in-memory store. */
export function createConflictDraftStore(
  storage: KeyValueStorage | null,
  scope: ConflictDraftScope,
): ConflictDraftStore {
  const key = conflictDraftKey(scope)
  let memory: Record<string, StoredDraft> | null = null
  const load = (): Record<string, StoredDraft> => {
    if (memory !== null) return memory
    memory = {}
    try {
      const raw = storage?.getItem(key) ?? null
      const parsed: unknown = raw === null ? null : JSON.parse(raw)
      if (isRecord(parsed)) {
        for (const [path, value] of Object.entries(parsed)) {
          const draft = asDraft(value)
          if (draft !== null) memory[path] = draft
        }
      }
    } catch {
      // Unreadable or corrupt: start empty.
    }
    return memory
  }
  const save = () => {
    const drafts = load()
    try {
      if (Object.keys(drafts).length === 0) storage?.removeItem(key)
      else storage?.setItem(key, JSON.stringify(drafts))
    } catch {
      // Full or blocked storage: the draft lives in memory for this page only.
    }
  }
  return {
    read: (path) => load()[path] ?? null,
    write(path, draft) {
      const drafts = load()
      if (draft === null) {
        if (!(path in drafts)) return
        delete drafts[path]
      } else {
        drafts[path] = draft
      }
      save()
    },
  }
}

export function localStorageOrNull(): KeyValueStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

const SAFE_REASONS = new Set<string>(['different-lines', 'same-change', 'formatting-only'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const isSide = (value: unknown): value is Side => value === 'source' || value === 'target'
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((line) => typeof line === 'string')
const isIndexes = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((index) => Number.isSafeInteger(index) && index >= 0)

function asDecision(value: unknown): Decision | null {
  if (!isRecord(value)) return null
  switch (value.kind) {
    case 'combine':
    case 'source':
    case 'target':
      return { kind: value.kind }
    case 'both':
      return isSide(value.first) ? { kind: 'both', first: value.first } : null
    case 'lines':
      return isIndexes(value.source) && isIndexes(value.target)
        ? { kind: 'lines', source: value.source, target: value.target }
        : null
    case 'edited':
      return isStrings(value.lines) ? { kind: 'edited', lines: value.lines } : null
    default:
      return null
  }
}

function asDraft(value: unknown): StoredDraft | null {
  if (!isRecord(value) || typeof value.fileKey !== 'string' || !isRecord(value.regions)) {
    return null
  }
  const regions: Record<string, Decision> = {}
  for (const [fingerprint, decision] of Object.entries(value.regions)) {
    const parsed = asDecision(decision)
    if (parsed !== null) regions[fingerprint] = parsed
  }
  const auto: Record<string, AutoMark> = {}
  if (isRecord(value.auto)) {
    for (const [fingerprint, mark] of Object.entries(value.auto)) {
      if (!isRecord(mark) || !SAFE_REASONS.has(String(mark.reason))) continue
      auto[fingerprint] = {
        reason: mark.reason as SafeReason,
        dropped: isSide(mark.dropped) ? mark.dropped : null,
      }
    }
  }
  return {
    fileKey: value.fileKey,
    regions,
    ...(Object.keys(auto).length === 0 ? {} : { auto }),
    wholeFile: isSide(value.wholeFile) ? value.wholeFile : null,
    fileEdit: isStrings(value.fileEdit) ? value.fileEdit : null,
  }
}
