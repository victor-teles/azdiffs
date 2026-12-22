// The findings of a review guide, most serious first: a filter by category, and for the
// open one when it happens, what may go wrong, the changed line it points to and how to
// check it. "Checked" and "Dismissed" are the reviewer's own notes for this analysis; they
// change nothing in Azure DevOps, and no finding is ever presented as confirmed.
import { useId, useRef } from 'react'
import { GHOST_BUTTON, SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { ChevronDownIcon, ChevronRightIcon } from '../../components/ui/icons.tsx'
import { useT } from '../../i18n/index.ts'
import { CATEGORIES, type FindingCategory, type GuideFinding, type Impact } from './guide.ts'
import {
  type FindingMark,
  type GuideRecord,
  markFinding,
  selectFinding,
  updateGuideSession,
  useGuideSession,
} from './guide-store.ts'
import { findingElementId, GuideLinkButton } from './review-map-view.tsx'

const SELECT =
  'h-7 min-w-0 rounded-md border border-border bg-raised px-1.5 text-xs text-fg hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none'

export function Findings({ record }: { record: GuideRecord }) {
  const words = useT().guide
  const headingId = useId()
  const { category, showDismissed, marks, findingId } = useGuideSession(record)
  const { findings, unverified } = record.guide
  const dismissed = findings.filter((finding) => marks.get(finding.id) === 'dismissed').length
  const available = findings.filter(
    (finding) => showDismissed || marks.get(finding.id) !== 'dismissed',
  )
  const shown = available.filter((finding) => category === 'all' || finding.category === category)
  const countOf = (value: FindingCategory) =>
    available.filter((finding) => finding.category === value).length

  return (
    <section aria-labelledby={headingId} className="mt-4" data-testid="findings">
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1.5">
        <h3 id={headingId} className="text-[13px] font-medium text-fg">
          {words.findings.heading}
          {findings.length > 0 && (
            <span className="ml-1.5 font-normal tabular-nums text-muted">{available.length}</span>
          )}
        </h3>
        {findings.length > 0 && (
          <div className="ml-auto flex items-center gap-1.5">
            {dismissed > 0 && (
              <button
                type="button"
                aria-pressed={showDismissed}
                onClick={() => updateGuideSession(record, { showDismissed: !showDismissed })}
                className={GHOST_BUTTON}
                data-testid="toggle-dismissed"
              >
                {showDismissed
                  ? words.findings.hideDismissed
                  : words.findings.showDismissed(dismissed)}
              </button>
            )}
            <select
              aria-label={words.findings.filter}
              value={category}
              onChange={(event) =>
                updateGuideSession(record, {
                  category: event.currentTarget.value as FindingCategory | 'all',
                })
              }
              className={SELECT}
              data-testid="finding-filter"
            >
              <option value="all">{words.findings.all}</option>
              {CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {words.category[value]}
                  {countOf(value) > 0 ? ` (${countOf(value)})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {findings.length === 0 ? (
        <div className="mt-1.5 text-[13px]" data-testid="no-findings">
          <p className="text-fg">
            {unverified > 0 ? words.findings.unverified : words.findings.none}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {unverified > 0 ? words.findings.unverifiedText : words.findings.noneText}
          </p>
        </div>
      ) : shown.length === 0 ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {words.findings.emptyFilter}
          <button
            type="button"
            className={SMALL_BUTTON}
            onClick={() =>
              updateGuideSession(record, { category: 'all', showDismissed: dismissed > 0 })
            }
            data-testid="reset-filter"
          >
            {words.findings.reset}
          </button>
        </p>
      ) : (
        <ul className="mt-1.5 overflow-hidden rounded-[10px] border border-border">
          {shown.map((finding) => (
            <Finding
              key={finding.id}
              record={record}
              finding={finding}
              mark={marks.get(finding.id) ?? null}
              open={finding.id === findingId}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

const IMPACT_TONE: Readonly<Record<Impact, string>> = {
  high: 'text-danger',
  medium: 'text-warning',
  low: 'text-muted',
}

function Finding({
  record,
  finding,
  mark,
  open,
}: {
  record: GuideRecord
  finding: GuideFinding
  mark: FindingMark | null
  open: boolean
}) {
  const words = useT().guide
  const detailId = useId()
  return (
    <li
      className="border-t border-border first:border-t-0"
      data-testid="finding"
      data-mark={mark ?? 'open'}
    >
      <button
        type="button"
        id={findingElementId(finding.id)}
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={() =>
          open ? updateGuideSession(record, { findingId: null }) : selectFinding(record, finding)
        }
        className="flex w-full items-start gap-2 px-3 py-2 text-left text-[13px] outline-offset-[-2px] hover:bg-hover"
      >
        {open ? (
          <ChevronDownIcon className="mt-[3px] size-3.5 shrink-0 text-muted" />
        ) : (
          <ChevronRightIcon className="mt-[3px] size-3.5 shrink-0 text-muted" />
        )}
        <span className="min-w-0 flex-1">
          <span className="font-medium break-words text-fg">{finding.title}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-muted">
            <span className={IMPACT_TONE[finding.impact]}>{words.impact[finding.impact]}</span>
            <span aria-hidden="true">·</span>
            <span>{words.category[finding.category]}</span>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 font-mono break-all">
              {finding.path}:{finding.line}
            </span>
          </span>
        </span>
        {mark !== null && (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-xs text-muted shadow-[0_0_0_1px_var(--azd-border)]">
            {words.mark[mark]}
          </span>
        )}
      </button>
      {open && <FindingDetail id={detailId} record={record} finding={finding} mark={mark} />}
    </li>
  )
}

function FindingDetail({
  id,
  record,
  finding,
  mark,
}: {
  id: string
  record: GuideRecord
  finding: GuideFinding
  mark: FindingMark | null
}) {
  const t = useT()
  const words = t.guide
  const actions = useRef<HTMLDivElement>(null)
  const setMark = (value: FindingMark | null) => {
    markFinding(record, finding.id, value)
    // The pressed button is gone: the focus stays on the action that takes it back. A
    // finding that left the list hands it to the button that shows it again.
    requestAnimationFrame(() => {
      const next =
        actions.current?.querySelector('button') ??
        document.querySelector<HTMLElement>(
          '[data-testid="toggle-dismissed"], [data-testid="reset-filter"]',
        )
      next?.focus()
    })
  }
  return (
    <div id={id} className="px-3 pb-3 pl-[34px] text-[13px]" data-testid="finding-detail">
      <p className="text-xs font-medium text-warning">{words.detail.suggestion}</p>
      <dl className="mt-2 space-y-2">
        <Field label={words.detail.trigger}>{finding.trigger}</Field>
        <Field label={words.detail.consequence}>{finding.consequence}</Field>
        <div>
          <dt className="text-xs text-muted">
            {words.detail.evidence} · {words.detail.line(finding.line, finding.side)}
          </dt>
          <dd className="mt-1">
            <pre
              className="azd-scrollbar overflow-x-auto rounded-[7px] border border-border bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg"
              data-testid="finding-quote"
            >
              <span
                aria-hidden="true"
                className={finding.side === 'additions' ? 'text-added' : 'text-deleted'}
              >
                {finding.side === 'additions' ? '+ ' : '− '}
              </span>
              {finding.quote.trim()}
            </pre>
          </dd>
        </div>
        <Field label={words.detail.verify}>{finding.verify}</Field>
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <GuideLinkButton
          record={record}
          target={{ kind: 'finding', id: finding.id }}
          testId="view-change"
        >
          {words.viewChange}
        </GuideLinkButton>
        <GuideLinkButton record={record} target={{ kind: 'file', path: finding.path }}>
          {words.openFile}
        </GuideLinkButton>
        <div
          ref={actions}
          className="ml-auto flex flex-wrap items-center gap-1.5"
          title={words.mark.note}
        >
          {mark === null ? (
            <>
              <button type="button" className={SMALL_BUTTON} onClick={() => setMark('checked')}>
                {words.mark.check}
              </button>
              <button type="button" className={SMALL_BUTTON} onClick={() => setMark('dismissed')}>
                {words.mark.dismiss}
              </button>
            </>
          ) : (
            <button type="button" className={SMALL_BUTTON} onClick={() => setMark(null)}>
              {words.mark.reopen}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="break-words text-fg">{children}</dd>
    </div>
  )
}
