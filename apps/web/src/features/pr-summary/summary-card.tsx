// The Summary card on the Overview: shown only when an AI tool is installed. Idle, it
// offers "Summarize changes" and says which provider receives the code; a click sends
// the latest update's diff to the local server, which runs the tool. Running shows the
// time and Cancel; done shows the summary (Markdown, no raw HTML), who made it, for which
// update, what was left out, and Regenerate; an error says what to do.
import type { PullRequest } from '@azdiffs/azure-devops'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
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
import { coverageText, elapsedText, errorText, providerNote } from './summary-text.ts'
import { type SummaryController, useAiTools, useSummary } from './use-summary.ts'

const CARD = 'rounded-[10px] border border-border bg-surface px-4 py-3'

export function SummaryCard() {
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
      pullRequest={pullRequest}
      latest={{ ...latest, sourceCommit: latest.sourceCommit }}
    />
  )
}

function SummaryPanel({
  tools,
  pullRequest,
  latest,
}: {
  tools: readonly AiTool[]
  pullRequest: PullRequest
  latest: Parameters<typeof useSummary>[0]['latest']
}) {
  const { scope } = usePullRequestPage()
  // The same comparison (and query) as the Files view's default: the latest update against the base.
  const comparison = useMemo(() => ({ iteration: latest, since: null }), [latest])
  const changeSet = useChangeSet(scope, comparison)
  const summary = useSummary({ tools, pullRequest, scope, latest, changeSet: changeSet.data })
  const t = useT()
  const headingId = useId()
  const section = useRef<HTMLElement>(null)
  const wasRunning = useRef(false)
  useEffect(() => {
    // Cancel or the end of a run removes the focused Cancel button: keep the focus here.
    const running = summary.run.kind === 'running'
    if (
      wasRunning.current &&
      !running &&
      section.current?.contains(document.activeElement) !== true
    ) {
      section.current?.focus()
    }
    wasRunning.current = running
  }, [summary.run.kind])

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-labelledby={headingId}
      className={`mt-6 ${CARD}`}
      data-testid="summary-card"
      data-state={
        summary.run.kind === 'idle' && summary.summary !== null ? 'done' : summary.run.kind
      }
    >
      <h2 id={headingId} className="sr-only">
        {t.summary.heading}
      </h2>
      <SummaryBody summary={summary} tools={tools} />
    </section>
  )
}

function SummaryBody({ summary, tools }: { summary: SummaryController; tools: readonly AiTool[] }) {
  const t = useT()
  const { run, tool } = summary
  if (run.kind === 'running') return <Running summary={summary} startedAt={run.startedAt} />
  if (run.kind === 'error') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
        <p className="min-w-0 flex-1 text-fg">
          <WarningIcon className="mr-1.5 inline size-3.5 align-[-2px] text-danger" />
          {errorText(run.error, tool)}
        </p>
        <button
          type="button"
          className={SMALL_BUTTON}
          onClick={() => summary.start({ regenerate: summary.summary !== null })}
        >
          {t.summary.tryAgain}
        </button>
      </div>
    )
  }
  if (summary.summary !== null) return <Done summary={summary} />
  return <Idle summary={summary} tools={tools} />
}

function Idle({ summary, tools }: { summary: SummaryController; tools: readonly AiTool[] }) {
  const words = useT().summary
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={SECONDARY_BUTTON}
          disabled={!summary.ready}
          onClick={() => summary.start({ regenerate: false })}
          data-testid="summarize"
        >
          <span aria-hidden="true">✦</span>
          {words.summarize}
        </button>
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

function Running({ summary, startedAt }: { summary: SummaryController; startedAt: number }) {
  const words = useT().summary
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
        <span role="status">{words.running(summary.tool.name)}</span>{' '}
        <span aria-hidden="true" className="text-muted tabular-nums">
          {elapsedText(now - startedAt)}
        </span>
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
      className="font-medium text-fg hover:underline"
      onClick={() => summary.start({ regenerate: true })}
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
