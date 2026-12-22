// The review map on the Overview, shown once "Analyze changes" made a guide of the latest
// update: one behavior at a time with the question to answer, its story or its steps, the
// evidence that goes with it and the reviewer's answer; then what to read in code and the
// findings of the whole pull request. What comes from an AI tool says so; code opens only
// on an explicit action.
import { type Ref, useId, useMemo } from 'react'
import { SECONDARY_BUTTON } from '../../components/ui/controls.tsx'
import { CheckIcon, ChevronDownIcon } from '../../components/ui/icons.tsx'
import { MenuButton } from '../../components/ui/menu.tsx'
import { useT } from '../../i18n/index.ts'
import { absoluteTime, relativeTime } from '../../lib/relative-time.ts'
import type { AiTool } from './api.ts'
import { BehaviorAnswer, useAskedAnswer } from './behavior-answer.tsx'
import { BehaviorEvidence, type PullRequestEvidence } from './behavior-evidence.tsx'
import type { GuideGroup } from './guide.ts'
import { type GuideRecord, updateGuideSession, useGuideSession } from './guide-store.ts'
import { mustRead } from './must-read.ts'
import { MustReadList } from './must-read-list.tsx'
import { Findings } from './review-findings.tsx'
import { BehaviorView, FindingCount, GuideLinkButton, openFindings } from './review-map-view.tsx'

export function ReviewMapCard({
  record,
  tool,
  evidence,
  busy,
  onRegenerate,
  ref,
}: {
  record: GuideRecord
  tool: AiTool
  evidence: PullRequestEvidence
  /** A run is in progress: no second one. */
  busy: boolean
  onRegenerate(): void
  ref?: Ref<HTMLElement>
}) {
  const t = useT()
  const words = t.guide
  const headingId = useId()
  const session = useGuideSession(record)
  const { groups, files, other, discarded, truncated } = record.guide
  const group = groups.find((entry) => entry.id === session.groupId) ?? (groups[0] as GuideGroup)
  const { guide } = record
  const toRead = useMemo(
    () =>
      mustRead(
        guide,
        guide.findings.filter((finding) => !session.marks.has(finding.id)),
      ),
    [guide, session.marks],
  )
  useAskedAnswer(record)
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="mt-6 rounded-[10px] border border-border bg-surface px-4 py-3 focus-visible:outline-offset-0"
      data-testid="review-map-card"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <h2 id={headingId} className="text-[13px] font-medium text-muted">
          <span aria-hidden="true" className="mr-1.5">
            ✦
          </span>
          {words.heading}
        </h2>
        <span
          title={words.inferredTitle}
          className="rounded-full px-2 py-0.5 text-xs text-muted shadow-[0_0_0_1px_var(--azd-border)]"
        >
          {words.inferred}
        </span>
        <div className="ml-auto">
          <GuideLinkButton
            record={record}
            target={{ kind: 'start' }}
            className={SECONDARY_BUTTON}
            testId="start-guided-review"
          >
            {words.start}
          </GuideLinkButton>
        </div>
      </div>
      <div className="mt-3">
        {groups.length > 1 && (
          <div className="-mx-1.5">
            <BehaviorPicker record={record} group={group} />
          </div>
        )}
        <h3 className="mt-1 text-[16px] leading-snug font-semibold text-balance break-words text-fg-strong">
          {group.question}
        </h3>
        {groups.length === 1 && (
          <p className="mt-0.5 text-[13px] break-words text-muted">{group.title}</p>
        )}
        <p className="mt-1 text-xs tabular-nums text-muted" data-testid="guide-counts">
          {words.counts.grouped(files.grouped, files.total, other.length)} ·{' '}
          {words.counts.analyzed(files.included, files.total - files.included)}
        </p>
      </div>
      <div className="mt-2">
        {/* A new behavior starts with its own measured map. */}
        <BehaviorView key={group.id} record={record} group={group} />
      </div>
      <BehaviorEvidence record={record} group={group} evidence={evidence} />
      <BehaviorAnswer
        record={record}
        group={group}
        unopened={toRead.filter((row) => !session.opened.has(row.id)).length}
      />
      <MustReadList record={record} rows={toRead} />
      <Findings record={record} />
      <div className="mt-3 space-y-0.5 border-t border-border pt-2.5 text-xs text-muted">
        <p data-testid="guide-footer">
          {tool.name} · {t.summary.forUpdate(record.iterationId)} ·{' '}
          <time dateTime={record.generatedAt} title={absoluteTime(record.generatedAt)}>
            {relativeTime(record.generatedAt)}
          </time>{' '}
          ·{' '}
          <button
            type="button"
            disabled={busy}
            className="font-medium text-fg hover:underline disabled:opacity-50"
            onClick={onRegenerate}
          >
            {t.summary.regenerate}
          </button>
        </p>
        {discarded > 0 && <p data-testid="guide-partial">{words.partial(discarded)}</p>}
        {truncated > 0 && <p data-testid="guide-truncated">{words.truncated(truncated)}</p>}
      </div>
    </section>
  )
}

/** `Behavior 1 of 3 · Recover from an empty search ▾`, with each behavior's answer and findings. */
function BehaviorPicker({ record, group }: { record: GuideRecord; group: GuideGroup }) {
  const words = useT().guide
  const { groups } = record.guide
  const { marks, answers } = useGuideSession(record)
  const findings = openFindings(record, marks)
  const answered = (id: string) => {
    const answer = answers.get(id)
    return answer === undefined ? null : words.answer[answer]
  }
  return (
    <MenuButton
      label={words.behaviors.label}
      align="start"
      entries={groups.map((entry) => ({
        label: (
          <span className="flex max-w-[min(26rem,70vw)] items-baseline gap-2">
            <span className="flex w-4 shrink-0 justify-center self-center">
              {entry.id === group.id && <CheckIcon className="size-3.5" />}
            </span>
            <span className="min-w-0 flex-1 whitespace-normal break-words">{entry.title}</span>
            {answered(entry.id) !== null && (
              <span className="shrink-0 text-xs text-muted">{answered(entry.id)}</span>
            )}
            <FindingCount
              count={findings.filter((finding) => finding.groupId === entry.id).length}
            />
          </span>
        ),
        onSelect: () =>
          updateGuideSession(record, { groupId: entry.id, stepId: null, findingId: null }),
        testId: 'behavior',
      }))}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={words.behaviors.choose(group.title)}
          className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left text-[13px] text-muted hover:bg-hover hover:text-fg"
          data-testid="behavior-picker"
        >
          <span className="shrink-0 tabular-nums">
            {words.behaviors.position(groups.indexOf(group) + 1, groups.length)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="min-w-0 truncate font-medium text-fg">{group.title}</span>
          <ChevronDownIcon className="size-3.5 shrink-0" />
        </button>
      )}
    />
  )
}
