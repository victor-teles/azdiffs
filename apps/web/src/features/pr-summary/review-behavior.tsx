// One changed behavior in the review's list. Closed, a line with its title. Open: its
// situations before and after the change and how to test it. How it works inside (step by
// step, as a map, its files) is there for who asks. Its problems are listed above all of
// this, in the review itself.
import { type ReactNode, useId } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { ChevronDownIcon, ChevronRightIcon } from '../../components/ui/icons.tsx'
import { useT } from '../../i18n/index.ts'
import { sensitiveFiles, unseenCount } from './file-notes.ts'
import type { CaseChange, GuideCase, GuideGroup, OtherFile } from './guide.ts'
import {
  behaviorOf,
  type ExtraView,
  type GuideRecord,
  updateBehavior,
  updateGuideSession,
  useGuideSession,
} from './guide-store.ts'
import { sensitiveKind } from './path-kinds.ts'
import { BehaviorFiles, BehaviorMap, GuideLinkButton, openFindings } from './review-map-view.tsx'
import { StoryView, TEXT_LINK } from './story-view.tsx'

const TOGGLE = `${SMALL_BUTTON} aria-pressed:border-border-strong aria-pressed:bg-[var(--azd-selected)] aria-pressed:text-fg-strong`
const LABEL = 'text-xs font-medium text-muted'

export function ReviewBehavior({ record, group }: { record: GuideRecord; group: GuideGroup }) {
  const words = useT().guide
  const session = useGuideSession(record)
  const { open, extra } = behaviorOf(session, group.id)
  const problems = openFindings(record, session.dismissed).filter(
    (finding) => finding.groupId === group.id,
  ).length
  const sensitive = sensitiveFiles(group, record.guide.findings)
  return (
    <Row
      title={group.title}
      tag={
        problems > 0 ? (
          <span className="text-warning">{words.findingCount(problems)}</span>
        ) : (
          sensitive.length > 0 && <span className="text-warning">{words.tag.sensitive}</span>
        )
      }
      open={open}
      onToggle={() => updateBehavior(record, group.id, { open: !open })}
      testId="behavior"
    >
      {group.cases.length > 0 ? (
        <Cases record={record} cases={group.cases} />
      ) : (
        <p className="text-[13px] break-words text-fg">{group.question}</p>
      )}
      {group.tryIt !== null && (
        <section className="mt-3" data-testid="try-it">
          <h5 className={LABEL}>{words.tryIt}</h5>
          <p className="mt-0.5 text-[13px] break-words text-fg">{group.tryIt}</p>
        </section>
      )}
      {sensitive.length > 0 && (
        <section className="mt-3">
          <h5 className={LABEL}>{words.tag.sensitive}</h5>
          <ul className="mt-1">
            {sensitive.map(({ path, kind }) => (
              <FileRow key={path} record={record} path={path} reason={words.sensitive[kind]} />
            ))}
          </ul>
        </section>
      )}
      <Extra record={record} group={group} shown={extra} />
    </Row>
  )
}

/** One entry of the list: a heading that opens what is under it. */
function Row({
  title,
  tag,
  open,
  onToggle,
  testId,
  children,
}: {
  title: string
  tag: ReactNode
  open: boolean
  onToggle(): void
  testId: string
  children: ReactNode
}) {
  const bodyId = useId()
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  return (
    <li className="border-t border-border first:border-t-0" data-testid={testId} data-open={open}>
      <h4>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={onToggle}
          className="flex w-full items-start gap-2 px-3 py-2.5 text-left text-[14px] outline-offset-[-2px] hover:bg-hover"
        >
          <Chevron className="mt-[3px] size-3.5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 font-medium break-words text-fg-strong">{title}</span>
          <span className="mt-0.5 shrink-0 text-xs font-medium tabular-nums" data-testid="tag">
            {tag}
          </span>
        </button>
      </h4>
      {open && (
        <div id={bodyId} className="px-3 pb-3.5 @min-[560px]:pl-[34px]">
          {children}
        </div>
      )}
    </li>
  )
}

const CHANGE: Readonly<Record<'better' | 'worse', { sign: string; tone: string }>> = {
  better: { sign: '✓', tone: 'text-added' },
  worse: { sign: '!', tone: 'text-deleted' },
}

function Cases({ record, cases }: { record: GuideRecord; cases: readonly GuideCase[] }) {
  const words = useT().guide.cases
  const head = 'pb-1 pr-3 text-left text-xs font-medium text-muted'
  return (
    <table className="w-full table-fixed border-collapse text-[13px]" data-testid="cases">
      <thead>
        <tr>
          <th scope="col" className={`${head} w-[40%]`}>
            {words.when}
          </th>
          <th scope="col" className={head}>
            {words.before}
          </th>
          <th scope="col" className={head}>
            {words.after}
          </th>
        </tr>
      </thead>
      <tbody>
        {cases.map((entry, index) => (
          <tr
            // biome-ignore lint/suspicious/noArrayIndexKey: a behavior's situations never move.
            key={index}
            className="border-t border-border align-top"
            data-testid="case"
            data-change={entry.change}
          >
            <th scope="row" className="py-1.5 pr-3 text-left font-normal break-words text-fg">
              {entry.when}
              <span className="block text-xs text-muted">
                {entry.cited === null ? (
                  <span title={words.inferredTitle}>{words.inferred}</span>
                ) : (
                  <GuideLinkButton
                    record={record}
                    target={{ kind: 'line', line: entry.cited }}
                    className="font-mono break-all hover:text-fg hover:underline"
                    testId="case-line"
                  >
                    {fileName(entry.cited.path)}:{entry.cited.line}
                  </GuideLinkButton>
                )}
              </span>
            </th>
            <td className="py-1.5 pr-3 break-words text-muted">{entry.before}</td>
            <td
              className={`py-1.5 break-words ${entry.change === 'same' ? 'text-muted' : 'text-fg'}`}
            >
              <After entry={entry} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const isJudged = (change: CaseChange): change is 'better' | 'worse' =>
  change === 'better' || change === 'worse'

function After({ entry: { before, after, change } }: { entry: GuideCase }) {
  const words = useT().guide.cases
  if (change === 'same' && before.toLowerCase() === after.toLowerCase()) return words.same
  if (!isJudged(change)) return after
  return (
    <>
      <span aria-hidden="true" className={`mr-1 font-bold ${CHANGE[change].tone}`}>
        {CHANGE[change].sign}
      </span>
      <span className="sr-only">{words.change[change]}: </span>
      {after}
    </>
  )
}

/** The ways to look inside the behavior: none is open until the reviewer asks. */
function Extra({
  record,
  group,
  shown,
}: {
  record: GuideRecord
  group: GuideGroup
  shown: ExtraView | null
}) {
  const words = useT().guide.extra
  const views: [ExtraView, string][] = [
    ...(group.story === null ? [] : ([['story', words.story]] as [ExtraView, string][])),
    ...(group.links.length === 0 ? [] : ([['map', words.map]] as [ExtraView, string][])),
    ['files', words.files(group.steps.length)],
  ]
  return (
    <div className="mt-3">
      {/* biome-ignore lint/a11y/useSemanticElements: toolbar-sized toggles, not a form fieldset. */}
      <div role="group" aria-label={words.label} className="flex flex-wrap gap-1.5">
        {views.map(([view, label]) => (
          <button
            key={view}
            type="button"
            aria-pressed={shown === view}
            onClick={() =>
              updateBehavior(record, group.id, { extra: shown === view ? null : view })
            }
            className={TOGGLE}
            data-testid={`extra-${view}`}
          >
            {label}
          </button>
        ))}
      </div>
      {shown !== null && (
        <div className="mt-3">
          {shown === 'story' && group.story !== null && (
            <StoryView record={record} groupId={group.id} story={group.story} />
          )}
          {shown === 'map' && <BehaviorMap record={record} group={group} />}
          {shown === 'files' && <BehaviorFiles record={record} group={group} />}
        </div>
      )}
    </div>
  )
}

/** The changed files no behavior has, with why: this list is azdiffs' own, not the tool's. */
export function OtherFiles({ record }: { record: GuideRecord }) {
  const words = useT().guide
  const { otherOpen } = useGuideSession(record)
  const { other } = record.guide
  if (other.length === 0) return null
  const unseen = unseenCount(other)
  const reasonOf = ({ path, skipped }: OtherFile) => {
    if (skipped !== null) return words.other.unseen[skipped]
    const kind = sensitiveKind(path)
    return kind === null ? words.other.seen : words.sensitive[kind]
  }
  return (
    <Row
      title={words.other.title(other.length)}
      tag={unseen > 0 && <span className="text-warning">{words.tag.unseen(unseen)}</span>}
      open={otherOpen}
      onToggle={() => updateGuideSession(record, { otherOpen: !otherOpen })}
      testId="other-files"
    >
      <ul className="azd-scrollbar max-h-80 overflow-y-auto">
        {other.map((file) => (
          <FileRow key={file.path} record={record} path={file.path} reason={reasonOf(file)} />
        ))}
      </ul>
    </Row>
  )
}

function FileRow({ record, path, reason }: { record: GuideRecord; path: string; reason: string }) {
  const words = useT().guide
  return (
    <li className="flex items-baseline gap-3 py-1 text-[13px]" data-testid="file-row">
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-xs break-all text-fg">{path}</span>
        <span className="block text-xs text-muted">{reason}</span>
      </span>
      <GuideLinkButton
        record={record}
        target={{ kind: 'file', path }}
        className={`${TEXT_LINK} shrink-0 text-xs`}
        testId="file-open"
      >
        {words.openFile}
      </GuideLinkButton>
    </li>
  )
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
