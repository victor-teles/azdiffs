// One problem of a review, told as an example: how it starts, what happens step by step with
// real values, what should come out and what does. Then the fix, and the way to tell the
// author: a comment on that line, written in advance for the reviewer to edit. Nothing is
// published without their click, and what the code does not prove says what it depends on.
import { type ReactNode, useRef } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { describeAnchor, newThreadKey } from '../pr-review/anchors.ts'
import { Composer } from '../pr-review/components/composer.tsx'
import { ProblemNote } from '../pr-review/components/problem-note.tsx'
import { type ReviewController, useReview } from '../pr-review/review-controller.tsx'
import { useReviewUi } from '../pr-review/review-store.ts'
import { commentDraft } from './comment-draft.ts'
import type { GuideFinding, Impact } from './guide.ts'
import { type GuideRecord, toggleDismissed } from './guide-store.ts'
import { GuideLinkButton } from './review-map-view.tsx'
import { TEXT_LINK } from './story-view.tsx'

export const IMPACT_TONE: Readonly<Record<Impact, string>> = {
  high: 'text-danger',
  medium: 'text-warning',
}

export type ProblemState = 'open' | 'commented' | 'dismissed'

export function ReviewProblem({
  record,
  finding,
  state,
}: {
  record: GuideRecord
  finding: GuideFinding
  state: ProblemState
}) {
  const words = useT().guide.problems
  const review = useReview()
  const card = useRef<HTMLLIElement>(null)
  // The pressed button goes away with the change: the focus stays on its problem.
  const keepFocus = () => requestAnimationFrame(() => card.current?.focus())
  const toggle = () => {
    toggleDismissed(record, finding.id)
    keepFocus()
  }
  return (
    <li
      ref={card}
      tabIndex={-1}
      className="rounded-[10px] border border-border px-3 py-2.5"
      data-testid="problem"
      data-state={state}
    >
      {state === 'open' ? (
        <OpenProblem
          finding={finding}
          actions={
            review === null ? null : (
              <CommentOnLine review={review} finding={finding} onSent={keepFocus}>
                <GuideLinkButton
                  record={record}
                  target={{ kind: 'line', line: finding }}
                  testId="problem-code-link"
                >
                  {words.viewCode}
                </GuideLinkButton>
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={toggle}
                  data-testid="problem-dismiss"
                >
                  {words.dismiss}
                </button>
              </CommentOnLine>
            )
          }
        />
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
            <span className="font-medium">
              {state === 'commented' ? `✓ ${words.commented}` : words.dismissed}
            </span>
            <Place finding={finding} />
          </p>
          <p className="mt-0.5 text-[13px] break-words text-fg">{finding.title}</p>
          <p className="mt-0.5 text-xs">
            {state === 'commented' ? (
              <GuideLinkButton
                record={record}
                target={{ kind: 'line', line: finding }}
                className={TEXT_LINK}
                testId="problem-comment-link"
              >
                {words.viewComment}
              </GuideLinkButton>
            ) : (
              <button
                type="button"
                className={TEXT_LINK}
                onClick={toggle}
                data-testid="problem-reopen"
              >
                {words.reopen}
              </button>
            )}
          </p>
        </>
      )}
    </li>
  )
}

function Place({ finding: { path, line } }: { finding: GuideFinding }) {
  return (
    <span className="min-w-0 font-mono text-xs break-all text-muted" title={path}>
      {path.slice(path.lastIndexOf('/') + 1)}:{line}
    </span>
  )
}

const LABEL = 'text-xs font-medium text-muted'

function OpenProblem({ finding, actions }: { finding: GuideFinding; actions: ReactNode }) {
  const t = useT().guide
  const words = t.problems
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
        <span className={`font-medium ${IMPACT_TONE[finding.impact]}`}>
          {t.impact[finding.impact]}
        </span>
        <span className="text-muted">{t.category[finding.category]}</span>
        <Place finding={finding} />
      </p>
      <h4 className="mt-0.5 text-[15px] leading-snug font-semibold text-balance break-words text-fg-strong">
        {finding.title}
      </h4>
      {finding.assumes !== null && (
        <p className="mt-1.5 text-[13px] break-words text-warning" data-testid="problem-assumes">
          <span className="font-medium">{words.assumes}</span> {finding.assumes}
        </p>
      )}
      <p className="mt-2 text-[13px] break-words text-fg">
        <span className={LABEL}>{words.example}</span> {finding.example}
      </p>
      <Trace finding={finding} />
      {/* The line at fault stays above the fix, unless the fix is shown in its place. */}
      {finding.replacement === null && <Code finding={finding} />}
      <p className="mt-2.5 text-[13px] break-words text-fg">
        <span className={LABEL}>{words.fix}</span> <WithCode text={finding.fix} />
      </p>
      {finding.replacement !== null && <Code finding={finding} />}
      {actions}
    </>
  )
}

/** The example as it runs: numbered moments with what the code holds, then where it ends. */
function Trace({ finding: { trace, expected, actual } }: { finding: GuideFinding }) {
  const words = useT().guide.problems
  return (
    <div
      className="mt-2 rounded-[10px] border border-border bg-canvas px-3 py-2.5 text-[13px]"
      data-testid="problem-trace"
    >
      <ol>
        {trace.map(({ text, value }, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: an example's moments never move.
            key={index}
            className="relative flex gap-2.5 pb-2.5"
          >
            {/* The line to the next moment, and from the last one to the results. */}
            <span
              aria-hidden="true"
              className="absolute top-5 bottom-0 left-[9.5px] w-px bg-border-strong"
            />
            <span
              aria-hidden="true"
              className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border-strong text-[11px] leading-none font-medium tabular-nums text-muted"
            >
              {index + 1}
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="min-w-0 break-words text-fg">{text}</span>
              {value !== null && (
                <span className="min-w-0 rounded-md bg-raised px-1.5 font-mono text-xs leading-5 break-words text-fg-strong">
                  {value}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <dl className="grid gap-2 @min-[560px]:grid-cols-2">
        <Result sign="✓" tone="text-added" name={words.expected} text={expected} />
        <Result sign="✕" tone="text-deleted" name={words.actual} text={actual} />
      </dl>
    </div>
  )
}

function Result({
  sign,
  tone,
  name,
  text,
}: {
  sign: string
  tone: string
  name: string
  text: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface px-2.5 py-1.5">
      <dt className={`text-xs font-medium ${tone}`}>
        <span aria-hidden="true">{sign}</span> {name}
      </dt>
      <dd className="mt-0.5 font-medium break-words text-fg-strong">{text}</dd>
    </div>
  )
}

/** Prose with `code` between backticks; everything stays text. */
function WithCode({ text }: { text: string }) {
  return text.split(/`([^`]+)`/).map((part, index) =>
    index % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a text never move.
      <code key={index} className="rounded bg-raised px-1 font-mono text-xs break-words">
        {part}
      </code>
    ) : (
      part
    ),
  )
}

/** The changed line and, when the fix fits in its place, what to write instead. */
function Code({ finding: { side, quote, replacement } }: { finding: GuideFinding }) {
  const added = replacement?.split('\n') ?? []
  // Without the indentation the lines share, so the code starts at the edge.
  const indents = [quote, ...added]
    .filter((text) => text.trim().length > 0)
    .map((text) => text.length - text.trimStart().length)
  const indent = Math.min(...indents)
  const fixed = replacement !== null
  return (
    <pre
      className="azd-scrollbar mt-2 overflow-x-auto rounded-[7px] border border-border bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg"
      data-testid="problem-code"
    >
      <CodeLine added={side === 'additions' && !fixed}>{quote.slice(indent)}</CodeLine>
      {added.map((text, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a fix never move.
        <CodeLine key={index} added>
          {text.slice(indent)}
        </CodeLine>
      ))}
    </pre>
  )
}

function CodeLine({ added, children }: { added: boolean; children: string }) {
  return (
    <span className="block">
      <span aria-hidden="true" className={added ? 'text-added' : 'text-deleted'}>
        {added ? '+ ' : '− '}
      </span>
      {children}
    </span>
  )
}

/** "Comment on the line" beside the problem's other actions, or the comment being written. */
function CommentOnLine({
  review,
  finding,
  onSent,
  children,
}: {
  review: ReviewController
  finding: GuideFinding
  onSent(): void
  children: ReactNode
}) {
  const t = useT()
  const words = t.guide.problems
  const { path, side, line, quote } = finding
  const anchor = { kind: 'line', path, side, startLine: line, endLine: line } as const
  // The same draft as in Files: a text that was edited there or here is found in both.
  const key = newThreadKey(anchor, 0)
  const { store } = review
  const writing = useReviewUi(store, (state) => state.composers.some((open) => open.key === key))
  const sending = useReviewUi(store, (state) => state.busy.has(key))
  const error = useReviewUi(store, (state) => state.errors.get(key))
  const focus = useReviewUi(store, (state) => state.focus === key)
  const opener = useRef<HTMLButtonElement>(null)
  if (sending) {
    return (
      <p role="status" className="mt-2 text-xs text-muted">
        {words.sending}
      </p>
    )
  }
  if (!writing) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          ref={opener}
          type="button"
          className={`${SMALL_BUTTON} font-medium`}
          disabled={review.me === null}
          onClick={() => review.openComposer(anchor)}
          data-testid="problem-comment"
        >
          {words.comment}
        </button>
        {children}
      </div>
    )
  }
  return (
    <div className="mt-2">
      <p className="mb-1.5 text-xs text-muted">{words.suggested}</p>
      <Composer
        drafts={review.drafts}
        images={review.images}
        draftKey={key}
        label={describeAnchor(anchor)}
        initialText={commentDraft(finding)}
        submitLabel={t.review.newThread.submit}
        busy={false}
        autoFocus={focus}
        onFocused={() => store.update(() => ({ focus: null }))}
        onSubmit={(text) => {
          review.submitComposer({ key, anchor }, text, quote)
          onSent()
        }}
        onCancel={() => review.closeComposer(key)}
        returnFocus={() => requestAnimationFrame(() => opener.current?.focus())}
        problem={
          error === undefined ? null : (
            <ProblemNote
              review={review}
              errorKey={key}
              error={error}
              organization={review.organization}
            />
          )
        }
        testId="problem-composer"
      />
    </div>
  )
}
