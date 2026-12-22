// A review guide from an AI tool's answer (pure). The answer is untrusted text: one JSON
// value whose every field is checked, and whose paths, links and evidence must match the
// diff that was sent. What does not match is dropped and counted, item by item, so one bad
// item cannot erase a useful map. Files no behavior claims stay listed as "other changes",
// so every changed file appears exactly once.
import * as v from 'valibot'
import type { ChangedFile } from '../pr-files/change-set.ts'
import { answerId, changedLine, EvidenceSchema, list, prose } from './answer-fields.ts'
import { type CitedLine, citedLine } from './changed-lines.ts'
import type { CollectedPatch, SkipReason } from './collect.ts'
import { MAX_STORIES, type PartReader, readStory, type Story } from './story.ts'

export const RELATIONS = ['calls', 'supplies', 'tests'] as const
export type Relation = (typeof RELATIONS)[number]

export const CATEGORIES = ['bug', 'security', 'performance', 'design', 'accessibility'] as const
export type FindingCategory = (typeof CATEGORIES)[number]

/** Most serious first. */
export const IMPACTS = ['high', 'medium', 'low'] as const
export type Impact = (typeof IMPACTS)[number]

/** Why a changed line is worth reading in code, most serious first. */
export const TOPICS = [
  'access',
  'secrets',
  'deletion',
  'migration',
  'concurrency',
  'external',
] as const
export type Topic = (typeof TOPICS)[number]

/** Must match the server's cap (apps/cli/src/ai/run-tool.ts). */
export const MAX_GUIDE_BYTES = 64 * 1024
export const MAX_GROUPS = 12
export const MAX_STEPS = 20
export const MAX_LINKS = 24
export const MAX_FINDINGS = 12
/** Per behavior. */
export const MAX_CASES = 4
const MAX_LINES_TO_READ = 3
const MAX_UNSURE = 3

/** What a situation is like now, next to before. `different` is neither better nor worse. */
export const CASE_CHANGES = ['better', 'worse', 'different', 'same'] as const
export type CaseChange = (typeof CASE_CHANGES)[number]

/** One situation of a behavior, before and after the change. */
export interface GuideCase {
  when: string
  before: string
  after: string
  change: CaseChange
  /** The changed line that shows it; null when the tool inferred it. */
  cited: CitedLine | null
}

export interface GuideStep {
  /** Unique across the guide (the answer's own ids are unique per group only). */
  id: string
  label: string
  path: string
  reason: string
}

export interface GuideLink {
  /** Step ids. `calls`: from calls to; `supplies`: data flows from → to; `tests`: test → subject. */
  from: string
  to: string
  relation: Relation
}

export interface GuideGroup {
  id: string
  title: string
  question: string
  /** What it does before and after; empty when the answer has none that can be used. */
  cases: GuideCase[]
  /** How to see it in the product; null when the answer does not say. */
  tryIt: string | null
  /** What the diff cannot tell about it. */
  unsure: string[]
  steps: GuideStep[]
  links: GuideLink[]
  /** Null when the answer has none, or has one that cannot be used. */
  story: Story | null
}

export interface GuideFinding extends CitedLine {
  id: string
  groupId: string
  stepId: string
  category: FindingCategory
  impact: Impact
  title: string
  trigger: string
  consequence: string
  verify: string
  /** What the reviewer could write to the author; null when it cannot be used. */
  comment: string | null
}

/** A changed line the tool says a person should read, whatever the story tells. */
export interface LineToRead extends CitedLine {
  groupId: string
  topic: Topic
  why: string
  /** A question for the author that settles it; null when it cannot be used. */
  comment: string | null
}

/** A changed file no behavior claims, with the reason when it was never sent. */
export interface OtherFile {
  path: string
  skipped: SkipReason | null
}

export interface ReviewGuide {
  /** What needs the reviewer first: by the most serious finding, then a line to read. */
  groups: GuideGroup[]
  /** Every finding of the pull request: impact, then group, step and answer order. */
  findings: GuideFinding[]
  /** In answer order. */
  linesToRead: LineToRead[]
  /** In tree order. */
  other: OtherFile[]
  files: { total: number; included: number; grouped: number }
  /** Items of the answer that were dropped: unknown paths, broken links, bad fields… */
  discarded: number
  /** Findings dropped because their reference or a field could not be verified. */
  unverified: number
  /** Valid findings beyond the limit. */
  truncated: number
}

/** The answer holds no usable guide: not the JSON asked for, or nothing in it matches. */
export class UnusableGuideError extends Error {
  override readonly name = 'UnusableGuideError'
}

export interface GuideInput {
  /** The tool's answer. */
  text: string
  /** The comparison's changed files, in tree order. */
  files: readonly ChangedFile[]
  collected: Pick<CollectedPatch, 'skipped' | 'changedLines'>
}

const EnvelopeSchema = v.object({ groups: v.pipe(v.array(v.unknown()), v.minLength(1)) })

const GroupSchema = v.object({
  title: prose(100),
  question: prose(280),
  cases: list,
  tryIt: v.optional(v.unknown()),
  unsure: list,
  steps: v.pipe(v.array(v.unknown()), v.minLength(1)),
  links: list,
  findings: list,
  story: v.optional(v.unknown()),
  mustRead: list,
})

const StepSchema = v.object({
  id: answerId,
  label: prose(48),
  path: v.pipe(v.string(), v.minLength(1), v.maxLength(4096)),
  reason: prose(280),
})

const LinkSchema = v.object({
  from: v.string(),
  to: v.string(),
  relation: v.picklist(RELATIONS),
})

// The limits of what only helps are a little over the ones in the prompt, as in story.ts.
const CaseSchema = v.object({
  when: prose(80),
  before: prose(80),
  after: prose(80),
  change: v.picklist(CASE_CHANGES),
  evidence: v.optional(v.unknown()),
})
const TryItSchema = prose(320)
const UnsureSchema = prose(200)
const CommentSchema = prose(600)

const FindingSchema = v.object({
  step: v.string(),
  category: v.picklist(CATEGORIES),
  impact: v.picklist(IMPACTS),
  title: prose(100),
  trigger: prose(280),
  consequence: prose(280),
  verify: prose(280),
  comment: v.optional(v.unknown()),
  evidence: v.object(changedLine),
})

const LineToReadSchema = v.object({
  topic: v.picklist(TOPICS),
  why: prose(200),
  comment: v.optional(v.unknown()),
  evidence: v.unknown(),
})

const encoder = new TextEncoder()

/** The answer as one JSON value. A tool may wrap all of it in a Markdown code fence. */
function parseAnswer(text: string): unknown {
  if (encoder.encode(text).byteLength > MAX_GUIDE_BYTES) throw new UnusableGuideError('too large')
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\r?\n([\s\S]*?)\r?\n```$/.exec(trimmed)
  try {
    return JSON.parse(fenced?.[1] ?? trimmed)
  } catch {
    throw new UnusableGuideError('not JSON')
  }
}

/** What reading the answer group by group has kept, claimed and dropped so far. */
interface Reading {
  paths: ReadonlySet<string>
  skipped: ReadonlyMap<string, SkipReason>
  changedLines: GuideInput['collected']['changedLines']
  groups: GuideGroup[]
  findings: RankedFinding[]
  linesToRead: LineToRead[]
  /** Files a step already has: the first valid step of the whole guide wins. */
  claimed: Set<string>
  discarded: number
  unverified: number
}

interface RankedFinding {
  finding: Omit<GuideFinding, 'id'>
  /** Impact, group, step: the sort key. Ties keep the answer's order. */
  rank: readonly [number, number, number]
}

/** The steps an id of the answer names, for links and findings of the same group. */
type StepsById = ReadonlyMap<string, GuideStep>

/** Builds the guide, or throws `UnusableGuideError`. */
export function buildGuide({ text, files, collected }: GuideInput): ReviewGuide {
  const envelope = v.safeParse(EnvelopeSchema, parseAnswer(text))
  if (!envelope.success) throw new UnusableGuideError('unexpected shape')

  const reading: Reading = {
    paths: new Set(files.map((file) => file.path)),
    skipped: new Map(collected.skipped.map((file) => [file.path, file.reason])),
    changedLines: collected.changedLines,
    groups: [],
    findings: [],
    linesToRead: [],
    claimed: new Set(),
    discarded: 0,
    unverified: 0,
  }
  for (const raw of firstOf(reading, envelope.output.groups, MAX_GROUPS)) readGroup(reading, raw)
  if (reading.groups.length === 0) throw new UnusableGuideError('no usable groups')

  const distinct = distinctFindings(reading)
  const { groups, linesToRead, claimed, skipped, discarded, unverified } = reading
  return {
    groups: mostSeriousFirst(groups, distinct, linesToRead),
    findings: distinct
      .slice(0, MAX_FINDINGS)
      .map((finding, index) => ({ ...finding, id: `f${index}` })),
    linesToRead,
    other: files
      .filter((file) => !claimed.has(file.path))
      .map((file) => ({ path: file.path, skipped: skipped.get(file.path) ?? null })),
    files: {
      total: files.length,
      included: files.length - skipped.size,
      grouped: claimed.size,
    },
    discarded,
    unverified,
    truncated: Math.max(0, distinct.length - MAX_FINDINGS),
  }
}

/** The first `max` items; the rest count as dropped. */
function firstOf(reading: Reading, items: readonly unknown[], max: number): readonly unknown[] {
  reading.discarded += Math.max(0, items.length - max)
  return items.slice(0, max)
}

function readGroup(reading: Reading, raw: unknown): void {
  const parsed = v.safeParse(GroupSchema, raw)
  if (!parsed.success) {
    reading.discarded++
    return
  }
  const { title, question, steps: rawSteps, links, findings, story, mustRead } = parsed.output
  const { cases, tryIt, unsure } = parsed.output
  const id = `g${reading.groups.length}`
  const { steps, byId } = readSteps(reading, id, rawSteps)
  if (steps.length === 0) {
    // Nothing to show: its files stay under "other changes", its findings lost their step.
    const stories = story === undefined || story === null ? 0 : 1
    reading.discarded += 1 + links.length + findings.length + stories + mustRead.length
    reading.unverified += findings.length
    return
  }
  for (const entry of findings) {
    const finding = readFinding(reading, entry, id, byId)
    if (finding === null) {
      reading.discarded++
      reading.unverified++
      continue
    }
    const step = steps.findIndex((candidate) => candidate.id === finding.stepId)
    reading.findings.push({
      finding,
      rank: [IMPACTS.indexOf(finding.impact), reading.groups.length, step],
    })
  }
  const part = partReader(reading, byId)
  readLinesToRead(reading, mustRead, id, part)
  reading.groups.push({
    id,
    title,
    question,
    cases: readCases(cases, part),
    tryIt: tryIt === undefined ? null : readText(TryItSchema, tryIt, part),
    unsure: readUnsure(unsure, part),
    steps,
    links: readLinks(reading, links, byId),
    story: readGroupStory(reading, story, part),
  })
}

/** For the parts of a group whose evidence names a step: only that step's file is looked at. */
function partReader(reading: Reading, byId: StepsById): PartReader {
  return {
    cite(evidence) {
      const parsed = v.safeParse(EvidenceSchema, evidence)
      const path = parsed.success ? byId.get(parsed.output.step)?.path : undefined
      if (!parsed.success || path === undefined) return null
      return citedLine(path, reading.changedLines.get(path), parsed.output)
    },
    drop(count) {
      reading.discarded += count
    },
  }
}

/** At most `MAX_STORIES` in the guide; a behavior without one keeps its map. */
function readGroupStory(reading: Reading, raw: unknown, part: PartReader): Story | null {
  if (raw === undefined || raw === null) return null
  if (reading.groups.filter((group) => group.story !== null).length >= MAX_STORIES) {
    part.drop(1)
    return null
  }
  return readStory(raw, part)
}

/** A situation without its line stays, as inferred: what it says can still be tried. */
function readCases(raw: readonly unknown[], part: PartReader): GuideCase[] {
  const cases = raw.flatMap((entry): GuideCase[] => {
    const parsed = v.safeParse(CaseSchema, entry)
    if (!parsed.success) return []
    const { evidence, ...words } = parsed.output
    const missing = evidence === undefined || evidence === null
    const cited = missing ? null : part.cite(evidence)
    if (!missing && cited === null) part.drop(1)
    return [{ ...words, cited }]
  })
  const kept = cases.slice(0, MAX_CASES)
  part.drop(raw.length - kept.length)
  return kept
}

function readUnsure(raw: readonly unknown[], part: PartReader): string[] {
  const texts = raw.flatMap((entry) => {
    const text = v.safeParse(UnsureSchema, entry)
    return text.success ? [text.output] : []
  })
  const kept = [...new Set(texts)].slice(0, MAX_UNSURE)
  part.drop(raw.length - kept.length)
  return kept
}

function readText(schema: ReturnType<typeof prose>, raw: unknown, part?: PartReader) {
  const parsed = v.safeParse(schema, raw)
  if (!parsed.success) part?.drop(1)
  return parsed.success ? parsed.output : null
}

function readLinesToRead(
  reading: Reading,
  raw: readonly unknown[],
  groupId: string,
  part: PartReader,
): void {
  const lines = raw.flatMap((entry): LineToRead[] => {
    const parsed = v.safeParse(LineToReadSchema, entry)
    const cited = parsed.success ? part.cite(parsed.output.evidence) : null
    if (!parsed.success || cited === null) return []
    const { topic, why, comment } = parsed.output
    return [{ ...cited, groupId, topic, why, comment: readText(CommentSchema, comment) }]
  })
  const kept = lines.slice(0, MAX_LINES_TO_READ)
  part.drop(raw.length - kept.length)
  reading.linesToRead.push(...kept)
}

/** The steps whose file was sent and is not claimed yet, and the ids that name exactly one. */
function readSteps(
  reading: Reading,
  groupId: string,
  raw: readonly unknown[],
): { steps: GuideStep[]; byId: StepsById } {
  const steps: GuideStep[] = []
  const byId = new Map<string, GuideStep>()
  const seen = new Set<string>()
  const ambiguous = new Set<string>()
  for (const entry of firstOf(reading, raw, MAX_STEPS)) {
    const parsed = v.safeParse(StepSchema, entry)
    if (!parsed.success) {
      reading.discarded++
      continue
    }
    const { id, label, path, reason } = parsed.output
    // An id used twice names neither step, even when one of the two is dropped below.
    if (seen.has(id)) ambiguous.add(id)
    seen.add(id)
    if (!reading.paths.has(path) || reading.skipped.has(path) || reading.claimed.has(path)) {
      reading.discarded++
      continue
    }
    reading.claimed.add(path)
    const step: GuideStep = { id: `${groupId}s${steps.length}`, label, path, reason }
    steps.push(step)
    byId.set(id, step)
  }
  for (const id of ambiguous) byId.delete(id)
  return { steps, byId }
}

function readLinks(reading: Reading, raw: readonly unknown[], byId: StepsById): GuideLink[] {
  const links = new Map<string, GuideLink>()
  for (const entry of firstOf(reading, raw, MAX_LINKS)) {
    const parsed = v.safeParse(LinkSchema, entry)
    const from = parsed.success ? byId.get(parsed.output.from)?.id : undefined
    const to = parsed.success ? byId.get(parsed.output.to)?.id : undefined
    if (!parsed.success || from === undefined || to === undefined || from === to) {
      reading.discarded++
      continue
    }
    const { relation } = parsed.output
    const key = `${from}>${to}:${relation}`
    if (links.has(key)) reading.discarded++
    else links.set(key, { from, to, relation })
  }
  return [...links.values()]
}

/** The finding, or null when a field is missing or its evidence is not a changed line. */
function readFinding(
  reading: Reading,
  raw: unknown,
  groupId: string,
  byId: StepsById,
): RankedFinding['finding'] | null {
  const parsed = v.safeParse(FindingSchema, raw)
  if (!parsed.success) return null
  const { step: stepId, evidence, comment, ...words } = parsed.output
  const step = byId.get(stepId)
  if (step === undefined) return null
  const cited = citedLine(step.path, reading.changedLines.get(step.path), evidence)
  if (cited === null) return null
  // Without a usable comment the finding still counts: the page words one from its fields.
  const suggested = readText(CommentSchema, comment)
  return { ...words, ...cited, comment: suggested, groupId, stepId: step.id }
}

/** Most serious first, one per changed line and category. */
function distinctFindings(reading: Reading): RankedFinding['finding'][] {
  const distinct = new Map<string, RankedFinding['finding']>()
  const ranked = [...reading.findings].sort(
    (a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2],
  )
  for (const { finding } of ranked) {
    const key = JSON.stringify([finding.path, finding.side, finding.line, finding.category])
    if (distinct.has(key)) reading.discarded++
    else distinct.set(key, finding)
  }
  return [...distinct.values()]
}

/** `findings` most serious first. Behaviors that weigh the same keep the answer's order. */
function mostSeriousFirst(
  groups: readonly GuideGroup[],
  findings: readonly RankedFinding['finding'][],
  linesToRead: readonly LineToRead[],
): GuideGroup[] {
  const weight = ({ id }: GuideGroup) => {
    const worst = findings.find((finding) => finding.groupId === id)
    if (worst !== undefined) return IMPACTS.indexOf(worst.impact)
    return linesToRead.some((line) => line.groupId === id) ? IMPACTS.length : IMPACTS.length + 1
  }
  return [...groups].sort((a, b) => weight(a) - weight(b))
}

/** Every file in guide order: the groups' steps, then the other changes. */
export function guidePaths(guide: ReviewGuide): string[] {
  return [
    ...guide.groups.flatMap((group) => group.steps.map((step) => step.path)),
    ...guide.other.map((file) => file.path),
  ]
}

/**
 * The next file in guide order that is not viewed, looking from after `current` and
 * wrapping once. Null when every file is viewed.
 */
export function nextUnviewed(
  paths: readonly string[],
  viewed: ReadonlySet<string>,
  current: string | null,
): string | null {
  const start = current === null ? 0 : paths.indexOf(current) + 1
  for (let offset = 0; offset < paths.length; offset++) {
    const path = paths[(start + offset) % paths.length] as string
    if (!viewed.has(path)) return path
  }
  return null
}
