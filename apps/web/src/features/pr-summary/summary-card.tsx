// The AI area of the Overview, shown only when an AI tool is installed. Idle, the card
// offers "Analyze changes" (a review map, in a card of its own) and "Summarize changes",
// and says which provider receives the code; a click sends the latest update's diff to the
// local server, which runs the tool for that one thing. Running shows the time and Cancel;
// done shows the summary (Markdown, no raw HTML), who made it, for which update, what was
// left out, and Regenerate; an error says what to do. What was made before stays on screen.
import type { PullRequest } from '@azdiffs/azure-devops'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Markdown } from '../../components/markdown.tsx'
import { GHOST_BUTTON, SECONDARY_BUTTON, SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { ChevronDownIcon, ChevronRightIcon } from '../../components/ui/icons.tsx'
import { MenuButton } from '../../components/ui/menu.tsx'
import { useLocale, useT } from '../../i18n/index.ts'
import { absoluteTime, relativeTime } from '../../lib/relative-time.ts'
import { useChangeSet, useIterations } from '../pr-files/queries.ts'
import { WarningIcon } from '../pr-overview/components/parts.tsx'
import { usePullRequestPage } from '../pull-request/pull-request-layout.tsx'
import type { AiTool } from './api.ts'
import type { PullRequestEvidence } from './behavior-evidence.tsx'
import { ReviewMapCard } from './review-map-card.tsx'
import { coverageText, elapsedText, errorText, providerNote } from './summary-text.ts'
import { type RunState, type SummaryController, useAiTools, useSummary } from './use-summary.ts'

const CARD = 'rounded-[10px] border border-border bg-surface px-4 py-3'

/** `evidence`: what the page already shows about the whole pull request. */
export function SummaryCard({ evidence }: { evidence: PullRequestEvidence }) {
  const { pullRequest, scope } = usePullRequestPage()
  const tools = useAiTools()
  const iterations = useIterations(pullRequest.supportsIterations ? scope : null)
  const latest = iterations.data?.at(-1)
  // A new language is another summary: start over (an unfinished run is cancelled).
  const locale = useLocale()
  if (tools.data === undefined || tools.data.length === 0) return null
  if (latest === undefined || latest.sourceCommit === null) return null
  return (
    <SummaryPanel
      key={`${latest.id}:${locale}`}
      tools={tools.data}
      evidence={evidence}
      pullRequest={pullRequest}
      latest={{ ...latest, sourceCommit: latest.sourceCommit }}
    />
  )
}

function SummaryPanel({
  tools,
  evidence,
  pullRequest,
  latest,
}: {
  tools: readonly AiTool[]
  evidence: PullRequestEvidence
  pullRequest: PullRequest
  latest: Parameters<typeof useSummary>[0]['latest']
}) {
  const { scope } = usePullRequestPage()
  // The same comparison (and query) as the Files view's default: the latest update against the base.
  const comparison = useMemo(() => ({ iteration: latest, since: null }), [latest])
  const changeSet = useChangeSet(scope, comparison)
  const summary = useSummary({ tools, pullRequest, scope, latest, changeSet: changeSet.data })
  const { run, guide } = summary
  const t = useT()
  const headingId = useId()
  const section = useRef<HTMLElement>(null)
  const map = useRef<HTMLElement>(null)
  const before = useRef({ running: false, guide })
  useEffect(() => {
    const running = run.kind === 'running'
    // Cancel or the end of a run removes the focused Cancel button: the focus goes to the
    // map that was just made, else it stays here. Never away from somewhere else.
    if (before.current.running && !running && document.activeElement === document.body) {
      const made = guide !== null && guide !== before.current.guide
      ;(made ? map : section).current?.focus()
    }
    before.current = { running, guide }
  }, [run.kind, guide])

  return (
    <>
      {guide !== null && (
        <ReviewMapCard
          ref={map}
          record={guide}
          tool={summary.tool}
          evidence={evidence}
          busy={run.kind === 'running'}
          onRegenerate={() => summary.start('guide')}
        />
      )}
      <section
        ref={section}
        tabIndex={-1}
        aria-labelledby={headingId}
        className={`mt-6 ${CARD}`}
        data-testid="summary-card"
        data-state={run.kind === 'idle' && summary.summary !== null ? 'done' : run.kind}
      >
        <h2 id={headingId} className="sr-only">
          {t.summary.heading}
        </h2>
        <SummaryBody summary={summary} tools={tools} />
      </section>
    </>
  )
}

function SummaryBody({ summary, tools }: { summary: SummaryController; tools: readonly AiTool[] }) {
  const { run } = summary
  const made = summary.summary !== null
  let status: ReactNode = null
  if (run.kind === 'running') status = <Running summary={summary} run={run} />
  else if (run.kind === 'error') status = <Failed summary={summary} run={run} />
  // Nothing made yet, or the map was not: what a click can make. Summarizing again has its
  // own Regenerate, under the summary.
  else if (!made || summary.guide === null) status = <Actions summary={summary} tools={tools} />
  // Regenerating replaces the summary; an analysis leaves it readable.
  const showSummary = made && !(run.kind === 'running' && run.operation === 'summary')
  return (
    <>
      {status}
      {showSummary && (
        <div className={status === null ? '' : 'mt-3 border-t border-border pt-3'}>
          <Done summary={summary} />
        </div>
      )}
    </>
  )
}

function Failed({
  summary,
  run,
}: {
  summary: SummaryController
  run: Extract<RunState, { kind: 'error' }>
}) {
  const t = useT()
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
      <p className="min-w-0 flex-1 text-fg">
        <WarningIcon className="mr-1.5 inline size-3.5 align-[-2px] text-danger" />
        {errorText(run.error, summary.tool, run.operation)}
      </p>
      <button
        type="button"
        className={SMALL_BUTTON}
        onClick={() => summary.start(run.operation, { regenerate: summary.summary !== null })}
      >
        {t.summary.tryAgain}
      </button>
    </div>
  )
}

/** What has not been made yet, the tool that would make it, and who receives the code. */
function Actions({ summary, tools }: { summary: SummaryController; tools: readonly AiTool[] }) {
  const t = useT()
  const words = t.summary
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {summary.guide === null && (
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={!summary.guideReady}
            onClick={() => summary.start('guide')}
            data-testid="analyze"
          >
            <span aria-hidden="true">✦</span>
            {t.guide.analyze}
          </button>
        )}
        {summary.summary === null && (
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={!summary.ready}
            onClick={() => summary.start('summary')}
            data-testid="summarize"
          >
            {summary.guide !== null && <span aria-hidden="true">✦</span>}
            {words.summarize}
          </button>
        )}
        {tools.length > 1 && (
          <MenuButton
            label={words.summarizeWith}
            align="start"
            entries={tools.map((candidate) => ({
              kind: 'radio' as const,
              label: candidate.name,
              checked: candidate.id === summary.tool.id,
              onSelect: () => summary.chooseTool(candidate.id),
            }))}
            trigger={(props) => (
              <button
                type="button"
                {...props}
                className={GHOST_BUTTON}
                aria-label={words.chooseTool(summary.tool.name)}
              >
                {summary.tool.name}
                <ChevronDownIcon className="size-3.5" />
              </button>
            )}
          />
        )}
      </div>
      <p className="min-w-0 text-xs text-muted" data-testid="summary-provider">
        {providerNote(summary.tool)}
      </p>
    </div>
  )
}

function Running({
  summary,
  run,
}: {
  summary: SummaryController
  run: Extract<RunState, { kind: 'running' }>
}) {
  const t = useT()
  const words = t.summary
  const [now, setNow] = useState(() => Date.now())
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // The click that started the run removed its button; Cancel takes the focus.
    cancel.current?.focus()
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <Spinner />
      <p className="min-w-0 flex-1 text-fg">
        <span role="status">
          {(run.operation === 'guide' ? t.guide : words).running(summary.tool.name)}
        </span>{' '}
        <span aria-hidden="true" className="text-muted tabular-nums">
          {elapsedText(now - run.startedAt)}
        </span>
        {run.operation === 'guide' && (
          <span className="block text-xs text-muted">{t.guide.runningNote}</span>
        )}
      </p>
      <button
        ref={cancel}
        type="button"
        className={SMALL_BUTTON}
        onClick={summary.cancel}
        data-testid="summary-cancel"
      >
        {words.cancel}
      </button>
    </div>
  )
}

function Done({ summary }: { summary: SummaryController }) {
  const words = useT().summary
  const [expanded, setExpanded] = useState(true)
  const bodyId = useId()
  const result = summary.summary
  if (result === null) return null
  const coverage = coverageText(result.coverage)
  const regenerate = (
    <button
      type="button"
      className="font-medium text-fg hover:underline disabled:opacity-50"
      disabled={summary.run.kind === 'running'}
      onClick={() => summary.start('summary', { regenerate: true })}
    >
      {words.regenerate}
    </button>
  )
  return (
    <div>
      <div className="flex items-center gap-2">
        <p aria-hidden="true" className="text-[13px] font-medium text-muted">
          <span className="mr-1.5">✦</span>
          {words.heading}
        </p>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          aria-label={expanded ? words.hideSummary : words.showSummary}
          onClick={() => setExpanded((value) => !value)}
          className={`${GHOST_BUTTON} ml-auto`}
        >
          {expanded ? (
            <ChevronDownIcon className="size-3.5" />
          ) : (
            <ChevronRightIcon className="size-3.5" />
          )}
          {expanded ? words.hide : words.show}
        </button>
      </div>
      {expanded && (
        <div id={bodyId} className="mt-2" data-testid="summary-text">
          <Markdown source={result.summary} />
        </div>
      )}
      {summary.stale && (
        <p className="mt-3 text-xs text-fg" data-testid="summary-stale">
          <WarningIcon className="mr-1 inline size-3.5 align-[-2px] text-modified" />
          {words.stale(regenerate)}
        </p>
      )}
      <div className="mt-3 space-y-0.5 border-t border-border pt-2.5 text-xs text-muted">
        <p data-testid="summary-footer">
          {summary.tool.name} · {words.forUpdate(result.iterationId)} ·{' '}
          <time dateTime={result.generatedAt} title={absoluteTime(result.generatedAt)}>
            {relativeTime(result.generatedAt)}
          </time>{' '}
          · {regenerate}
        </p>
        {coverage !== null && <p data-testid="summary-coverage">{coverage}</p>}
      </div>
    </div>
  )
}

/** Turns while a summary runs; still with reduced motion. */
function Spinner() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0 animate-spin text-accent motion-reduce:animate-none"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    >
      <circle cx="8" cy="8" r="6" className="opacity-25" />
      <path d="M14 8a6 6 0 0 0-6-6" />
    </svg>
  )
}
