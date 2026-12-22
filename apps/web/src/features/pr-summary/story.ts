// The story of one behavior in an AI tool's answer (pure): the same example told before
// and after the change, as things passing between a few actors. A story with a hole in it
// would mislead, so anything wrong in its telling drops all of it. Only a citation can go
// alone: its beat stays and counts as inferred.
import * as v from 'valibot'
import { answerId, list, prose } from './answer-fields.ts'
import type { CitedLine } from './changed-lines.ts'

export const MAX_STORIES = 6
const MAX_UNSURE = 3

export interface StoryActor {
  id: string
  name: string
  role: string
}

export const OUTCOMES = ['none', 'good', 'bad'] as const
export type Outcome = (typeof OUTCOMES)[number]

/** One thing passing from one actor to another, or done by one alone (`from` is `to`). */
export interface StoryBeat {
  from: StoryActor
  to: StoryActor
  message: string
  explain: string
  outcome: Outcome
  /** The changed line that shows it; null when the tool inferred it. */
  cited: CitedLine | null
}

export interface Story {
  example: string
  actors: StoryActor[]
  before: StoryBeat[]
  after: StoryBeat[]
  /** How many opening beats both tellings have in common. */
  shared: number
  takeaway: string
  tryIt: string
  /** What the diff cannot tell about the story. */
  unsure: string[]
}

/** What reading a part of an answer needs from the reading of the whole. */
export interface PartReader {
  /** The changed line an evidence object names; null when it does not match. */
  cite(evidence: unknown): CitedLine | null
  /** Counts items of the answer that are left out. */
  drop(count: number): void
}

// The limits are a little over the ones in the prompt (apps/cli/src/ai/prompt.ts): a tool
// miscounts by a character or two, and that is no reason to lose a story. They still fit.
const ActorSchema = v.object({ id: answerId, name: prose(20), role: prose(32) })

const BeatSchema = v.object({
  from: v.string(),
  to: v.string(),
  message: prose(20),
  explain: prose(110),
  outcome: v.picklist(OUTCOMES),
  evidence: v.optional(v.unknown()),
})
const BeatsSchema = v.pipe(v.array(BeatSchema), v.minLength(2), v.maxLength(4))

const StorySchema = v.object({
  example: prose(200),
  actors: v.pipe(
    v.array(ActorSchema),
    v.minLength(2),
    v.maxLength(4),
    v.check((actors) => new Set(actors.map((actor) => actor.id)).size === actors.length),
  ),
  before: BeatsSchema,
  after: BeatsSchema,
  takeaway: prose(130),
  tryIt: prose(320),
  unsure: list,
})

const UnsureSchema = prose(200)

/** The story, or null (and one item dropped) when any part of its telling is unusable. */
export function readStory(raw: unknown, reader: PartReader): Story | null {
  const parsed = v.safeParse(StorySchema, raw)
  const before = parsed.success ? tell(parsed.output, 'before') : null
  const after = parsed.success ? tell(parsed.output, 'after') : null
  if (!parsed.success || before === null || after === null) {
    reader.drop(1)
    return null
  }
  const { example, actors, takeaway, tryIt } = parsed.output
  const unsure = parsed.output.unsure.flatMap((entry) => {
    const text = v.safeParse(UnsureSchema, entry)
    return text.success ? [text.output] : []
  })
  const kept = unsure.slice(0, MAX_UNSURE)
  reader.drop(parsed.output.unsure.length - kept.length)
  const story = { example, actors, takeaway, tryIt, unsure: kept }
  const told = { before: before.map(withCitation), after: after.map(withCitation) }
  return { ...story, ...told, shared: sharedOpening(told.before, told.after) }

  function withCitation({ evidence, ...beat }: ToldBeat): StoryBeat {
    if (evidence === undefined || evidence === null) return { ...beat, cited: null }
    const cited = reader.cite(evidence)
    if (cited === null) reader.drop(1)
    return { ...beat, cited }
  }
}

type ToldBeat = Omit<StoryBeat, 'cited'> & { evidence?: unknown }

/** One side's beats with their actors, or null when a beat names an unknown one. */
function tell(
  { actors, ...sides }: v.InferOutput<typeof StorySchema>,
  side: 'before' | 'after',
): ToldBeat[] | null {
  const beats: ToldBeat[] = []
  for (const { from: fromId, to: toId, ...beat } of sides[side]) {
    const from = actors.find((actor) => actor.id === fromId)
    const to = actors.find((actor) => actor.id === toId)
    if (from === undefined || to === undefined) return null
    beats.push({ ...beat, from, to })
  }
  return beats
}

/** Beats told in the same words: two explanations of one message may tell different things. */
function sharedOpening(before: readonly StoryBeat[], after: readonly StoryBeat[]): number {
  const same = (a: StoryBeat, b: StoryBeat | undefined) =>
    a.from === b?.from &&
    a.to === b.to &&
    a.message === b.message &&
    a.explain === b.explain &&
    a.outcome === b.outcome
  const different = before.findIndex((beat, index) => !same(beat, after[index]))
  return different === -1 ? before.length : different
}

/** A beat's place in the walk through the story: the shared opening is walked once. */
export function stepOf(story: Story, side: 'before' | 'after', index: number): number {
  const skipped = side === 'after' && index >= story.shared ? story.before.length - story.shared : 0
  return index + skipped + 1
}

export function stepCount(story: Story): number {
  return story.before.length + story.after.length - story.shared
}

/** Whether a changed line shows any part of the story. */
export function hasCitation(story: Story): boolean {
  return [...story.before, ...story.after].some((beat) => beat.cited !== null)
}
