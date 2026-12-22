// The story of one behavior: the same example before and after the change, side by side,
// each as things passing between a few actors. All of it is readable at once; stepping
// through it only highlights. The rows are text in reading order, the arrows decoration,
// and every position is computed here: nothing in the answer can place or draw anything.
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { type GuideRecord, updateGuideSession, useGuideSession } from './guide-store.ts'
import { GuideLinkButton } from './review-map-view.tsx'
import {
  hasCitation,
  type Outcome,
  type Story,
  type StoryActor,
  type StoryBeat,
  stepCount,
  stepOf,
} from './story.ts'

type Side = 'before' | 'after'
const SIDES = ['before', 'after'] as const satisfies readonly Side[]

/** A text link inside a story, a list or the evidence. */
export const TEXT_LINK = 'text-left font-medium text-fg hover:underline'
/** Labelled facts under a story: the label beside its text, or above it when narrow. */
export const FACTS =
  'grid gap-x-3.5 gap-y-1.5 text-[13px] @min-[560px]:grid-cols-[auto_minmax(0,1fr)] [&_dt]:text-xs [&_dt]:leading-5 [&_dt]:text-muted [&_dd]:min-w-0 [&_dd]:break-words [&_dd]:text-fg'

export function StoryView({ record, story }: { record: GuideRecord; story: Story }) {
  const words = useT().guide.story
  const { storyStep } = useGuideSession(record)
  // Coming back to a highlighted step is not a move: only a selection made here animates.
  const [moved, setMoved] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const total = stepCount(story)
  const current = SIDES.flatMap((side) => story[side].map((beat, index) => ({ side, beat, index })))
    .filter(({ side, index }) => stepOf(story, side, index) === storyStep)
    .at(-1)

  const select = (step: number) => {
    if (step < 1 || step > total) return
    setMoved(true)
    updateGuideSession(record, { storyStep: step })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const change = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (change === undefined) return
    event.preventDefault()
    const step = storyStep + change
    select(step)
    // From a row the focus goes along; Previous and Next keep it.
    if (step >= 1 && step <= total && (event.target as Element).matches('[data-step]')) {
      root.current?.querySelector<HTMLElement>(`[data-step="${step}"]`)?.focus()
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys of the buttons inside.
    <div ref={root} className="@container" onKeyDown={onKeyDown} data-testid="story">
      <p className="text-[14px] break-words text-fg">{story.example}</p>
      {!hasCitation(story) && (
        <p className="mt-1 text-xs text-warning" data-testid="story-inferred">
          {words.allInferred}
        </p>
      )}
      <div
        className={`mt-2.5 grid gap-3 ${story.actors.length > 3 ? '@min-[760px]:grid-cols-2' : '@min-[640px]:grid-cols-2'}`}
      >
        {SIDES.map((side) => (
          <section
            key={side}
            aria-label={words[side]}
            className="min-w-0 overflow-hidden rounded-[10px] border border-border"
            data-testid={`story-${side}`}
          >
            <h4 className="border-b border-border px-3 py-2 text-[13px] font-medium text-fg-strong">
              {words[side]}
            </h4>
            <Actors actors={story.actors} />
            <ol className="pb-1">
              {story[side].map((beat, index) => {
                const step = stepOf(story, side, index)
                return (
                  <Beat
                    // biome-ignore lint/suspicious/noArrayIndexKey: a story's beats never move.
                    key={index}
                    record={record}
                    actors={story.actors}
                    beat={beat}
                    step={step}
                    shared={index < story.shared}
                    selected={step === storyStep}
                    animated={moved}
                    onSelect={() => select(step)}
                  />
                )
              })}
            </ol>
          </section>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {/* Not `disabled`: at either end the button would drop the focus it has. */}
        <button
          type="button"
          aria-disabled={storyStep <= 1}
          onClick={() => select(storyStep - 1)}
          className={STEP_BUTTON}
          data-testid="story-previous"
        >
          {words.previous}
        </button>
        <button
          type="button"
          aria-disabled={storyStep === total}
          onClick={() => select(storyStep + 1)}
          className={STEP_BUTTON}
          data-testid="story-next"
        >
          {words.next}
        </button>
        <p role="status" className="ml-1 text-xs tabular-nums text-muted" data-testid="story-step">
          {storyStep === 0 ? words.steps(total) : words.step(storyStep, total)}
          {current !== undefined && (
            <span className="sr-only">
              {`. ${words[current.side]}. ${whoOf(current.beat, words.passes)}: ${current.beat.message}`}
            </span>
          )}
        </p>
      </div>
      <dl className={`mt-3 ${FACTS}`}>
        <dt>{words.takeaway}</dt>
        <dd>{story.takeaway}</dd>
        <dt>{words.tryIt}</dt>
        <dd data-testid="story-try">{story.tryIt}</dd>
        {story.unsure.length > 0 && (
          <>
            <dt>{words.unsure}</dt>
            <dd data-testid="story-unsure">
              {story.unsure.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </dd>
          </>
        )}
      </dl>
    </div>
  )
}

const STEP_BUTTON = `${SMALL_BUTTON} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`

function Actors({ actors }: { actors: readonly StoryActor[] }) {
  return (
    <ul
      className="grid pt-2.5 pb-1.5 text-center"
      style={{ gridTemplateColumns: `repeat(${actors.length}, minmax(0, 1fr))` }}
    >
      {actors.map((actor) => (
        <li key={actor.id} className="min-w-0 px-1 break-words">
          <span className="block text-[13px] leading-[17px] font-medium text-fg">{actor.name}</span>
          <span className="block text-xs leading-4 text-muted">{actor.role}</span>
        </li>
      ))}
    </ul>
  )
}

const OUTCOME_SIGN: Readonly<Record<Exclude<Outcome, 'none'>, { sign: string; tone: string }>> = {
  good: { sign: '✓', tone: 'text-added' },
  bad: { sign: '!', tone: 'text-deleted' },
}

/** `Ana to Conflicts tab`, or `Ana` for what she does alone. */
function whoOf({ from, to }: StoryBeat, passes: (from: string, to: string) => string): string {
  return from === to ? from.name : passes(from.name, to.name)
}

/** `Ana to Conflicts tab: Opens lockfile. Ana opens the conflicted package-lock.json.` */
function Beat({
  record,
  actors,
  beat,
  step,
  shared,
  selected,
  animated,
  onSelect,
}: {
  record: GuideRecord
  actors: readonly StoryActor[]
  beat: StoryBeat
  step: number
  shared: boolean
  selected: boolean
  animated: boolean
  onSelect(): void
}) {
  const t = useT().guide
  const words = t.story
  const { message, explain, outcome, cited } = beat
  return (
    <li
      className={`pb-2.5 ${selected ? 'bg-[var(--azd-selected)]' : ''}`}
      data-testid="story-beat"
      data-selected={selected}
    >
      <button
        type="button"
        aria-current={selected ? 'step' : undefined}
        onClick={onSelect}
        className="block w-full text-left outline-offset-[-2px] hover:bg-hover"
        data-step={step}
      >
        <span className="sr-only">{whoOf(beat, words.passes)}: </span>
        <Arrow actors={actors} beat={beat} selected={selected} animated={selected && animated}>
          {outcome !== 'none' && (
            <>
              <span aria-hidden="true" className={`font-bold ${OUTCOME_SIGN[outcome].tone}`}>
                {OUTCOME_SIGN[outcome].sign}
              </span>
              <span className="sr-only">{words.outcome[outcome]}: </span>
            </>
          )}
          {message}
          <span className="sr-only">. </span>
        </Arrow>
        <span className="block px-3 pt-0.5 text-[13px] break-words text-fg">{explain}</span>
      </button>
      <p className="px-3 pt-0.5 text-xs text-muted" data-testid="beat-source">
        {cited === null ? (
          shared ? (
            words.same
          ) : (
            words.inferred
          )
        ) : (
          <>
            <GuideLinkButton
              record={record}
              target={{ kind: 'line', line: cited }}
              className={TEXT_LINK}
              onFollow={() => updateGuideSession(record, { storyStep: step })}
              testId="beat-change"
            >
              {t.viewChange}
            </GuideLinkButton>{' '}
            ·{' '}
            <span className="font-mono break-all" title={cited.path}>
              {cited.path.slice(cited.path.lastIndexOf('/') + 1)}:{cited.line}
            </span>
          </>
        )}
      </p>
    </li>
  )
}

/** The actors' lines, the arrow between two of them (or none), and the message on it. */
function Arrow({
  actors,
  beat,
  selected,
  animated,
  children,
}: {
  actors: readonly StoryActor[]
  beat: StoryBeat
  selected: boolean
  animated: boolean
  children: ReactNode
}) {
  const center = (actor: StoryActor) => ((actors.indexOf(actor) + 0.5) * 100) / actors.length
  const start = center(beat.from)
  const end = center(beat.to)
  const right = end > start
  const alone = beat.from === beat.to
  const span = { left: `${Math.min(start, end)}%`, width: `${Math.abs(end - start)}%` }
  // The message is centered on its arrow, in the widest box around that point that stays in
  // the panel. A longer one makes the box grow away from the panel's edge, never over it.
  const middle = (start + end) / 2
  const room = 2 * Math.min(middle, 100 - middle)
  const box = middle > 50 ? { right: 0, width: `${room}%` } : { left: 0, width: `${room}%` }
  // Where it comes from: the sender, as a share of the box.
  const from = `${((start - middle) * 100) / room}%`
  return (
    <span className={`relative block h-11 ${selected ? 'text-accent' : 'text-muted'}`}>
      {actors.map((actor) => (
        <span
          key={actor.id}
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-border-strong"
          style={{ left: `${center(actor)}%` }}
        />
      ))}
      {!alone && (
        <span aria-hidden="true" className="absolute top-8 h-px bg-current" style={span}>
          <svg
            aria-hidden="true"
            viewBox="0 0 5 8"
            className={`absolute -top-[3.5px] h-2 w-[5px] ${right ? 'right-0' : 'left-0 rotate-180'}`}
            fill="currentColor"
          >
            <path d="M0 0l5 4-5 4z" />
          </svg>
        </span>
      )}
      <span
        className={`absolute flex min-w-max justify-center px-1 ${alone ? 'top-3' : 'top-1'} ${animated && !alone ? 'azd-pass' : ''}`}
        style={{ ...box, ['--azd-pass' as string]: from }}
      >
        <span
          className={`flex h-[21px] shrink-0 items-center gap-1 rounded-md border bg-raised px-[7px] text-xs leading-none font-medium whitespace-nowrap text-fg ${selected ? 'border-accent' : 'border-border-strong'}`}
        >
          {children}
        </span>
      </span>
    </span>
  )
}
