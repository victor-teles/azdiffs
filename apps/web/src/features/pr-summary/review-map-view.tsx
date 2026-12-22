// One behavior of a review guide: its story (story-view.tsx) when it has one, or its steps
// as a map (HTML buttons over decorative SVG connectors) or, when a map would not be
// readable, as the equivalent list with the relations in words; below the steps, why the
// highlighted one matters. Map and list share the selection and say the same things.
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { type Messages, messages, useT } from '../../i18n/index.ts'
import { WarningIcon } from '../pr-overview/components/parts.tsx'
import { PullRequestLink } from '../pull-request/links.tsx'
import { usePullRequestPage } from '../pull-request/pull-request-layout.tsx'
import type { GuideFinding, GuideGroup, GuideLink, GuideStep, Relation } from './guide.ts'
import {
  type GuideRecord,
  type GuideTarget,
  leaveTarget,
  selectFinding,
  updateGuideSession,
  useGuideSession,
} from './guide-store.ts'
import { arrowPath, connectorPath, layoutMap, type MapLayout } from './review-map.ts'
import { StoryView } from './story-view.tsx'

const VIEW_BUTTON = `${SMALL_BUTTON} aria-pressed:border-border-strong aria-pressed:bg-[var(--azd-selected)]`

export function BehaviorView({ record, group }: { record: GuideRecord; group: GuideGroup }) {
  const words = useT().guide
  const session = useGuideSession(record)
  const container = useRef<HTMLDivElement>(null)
  const width = useWidth(container)
  const map = layoutMap(group, width, labelWidth)
  const story = session.view === 'story' ? group.story : null
  // A map that does not fit right now keeps the reviewer's choice for when it does again.
  const steps = map.kind === 'map' ? session.stepsView : 'list'
  const shown = story === null ? steps : 'story'
  const findings = openFindings(record, session.marks)
  const props: StepsProps = {
    group,
    findings,
    selected: session.stepId,
    onSelect: (stepId) => updateGuideSession(record, { stepId, findingId: null }),
  }
  const step = group.steps.find((candidate) => candidate.id === session.stepId)
  return (
    <div ref={container} className="min-w-0">
      <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
        {shown !== 'story' && map.kind === 'list' && (
          <p className="min-w-0 flex-1 text-xs text-muted" data-testid="map-unavailable">
            {words.view.noMap[map.reason]}
          </p>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: toolbar-sized toggles, not a form fieldset. */}
        <div role="group" aria-label={words.view.label} className="ml-auto flex gap-1">
          {group.story !== null && (
            <button
              type="button"
              aria-pressed={shown === 'story'}
              onClick={() => updateGuideSession(record, { view: 'story' })}
              className={VIEW_BUTTON}
              data-testid="view-story"
            >
              {words.view.story}
            </button>
          )}
          {(['map', 'list'] as const).map((view) => (
            <button
              key={view}
              type="button"
              aria-pressed={shown === view}
              disabled={view === 'map' && map.kind === 'list'}
              onClick={() => updateGuideSession(record, { view: 'steps', stepsView: view })}
              className={VIEW_BUTTON}
              data-testid={`view-${view}`}
            >
              {words.view[view]}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2.5">
        {story !== null ? (
          <StoryView record={record} story={story} />
        ) : steps === 'map' && map.kind === 'map' ? (
          <StepMap {...props} layout={map.layout} />
        ) : (
          <StepList {...props} />
        )}
      </div>
      {story === null && step !== undefined && (
        <StepDetail record={record} group={group} step={step} findings={findings} />
      )}
    </div>
  )
}

/** The findings a reviewer has not set aside: what counts on steps and behaviors. */
export function openFindings(
  record: GuideRecord,
  marks: ReturnType<typeof useGuideSession>['marks'],
): GuideFinding[] {
  return record.guide.findings.filter((finding) => marks.get(finding.id) !== 'dismissed')
}

interface StepsProps {
  group: GuideGroup
  findings: readonly GuideFinding[]
  selected: string | null
  onSelect(stepId: string): void
}

const SELECTED_STEP =
  'aria-pressed:border-accent aria-pressed:shadow-[0_0_0_1px_var(--azd-accent)] hover:border-border-strong'

function StepMap({
  group,
  findings,
  selected,
  onSelect,
  layout,
}: StepsProps & { layout: MapLayout }) {
  const words = useT().guide
  const steps = new Map(group.steps.map((step) => [step.id, step]))
  // The lines of the highlighted step are drawn last, over the others.
  const touches = (connector: { from: string; to: string }) =>
    connector.from === selected || connector.to === selected
  const connectors = [...layout.connectors].sort((a, b) => Number(touches(a)) - Number(touches(b)))
  return (
    <div
      className="relative mx-auto"
      style={{ width: layout.width, height: layout.height }}
      data-testid="review-map"
      data-direction={layout.direction}
    >
      <svg
        aria-hidden="true"
        width={layout.width}
        height={layout.height}
        className="absolute inset-0"
        fill="none"
      >
        {connectors.map((connector) => (
          <g
            key={connector.id}
            className={touches(connector) ? 'text-accent' : 'text-muted opacity-70'}
          >
            <path d={connectorPath(connector.points)} stroke="currentColor" strokeWidth="1.25" />
            <path d={arrowPath(connector.points)} fill="currentColor" />
          </g>
        ))}
      </svg>
      {layout.connectors.map(({ id, label, relations }) => (
        <span
          key={id}
          aria-hidden="true"
          className="absolute flex items-center justify-center bg-surface text-xs leading-none whitespace-nowrap text-muted"
          style={{ left: label.x, top: label.y, width: label.width, height: label.height }}
        >
          {relationText(words, relations)}
        </span>
      ))}
      {layout.nodes.map((node) => {
        const step = steps.get(node.stepId) as GuideStep
        return (
          <button
            key={step.id}
            type="button"
            aria-pressed={step.id === selected}
            onClick={() => onSelect(step.id)}
            title={step.path}
            className={`absolute flex flex-col justify-between rounded-[10px] border border-border bg-raised px-2.5 py-2 text-left transition-colors ${SELECTED_STEP}`}
            style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
            data-testid="map-step"
          >
            <span className="line-clamp-3 text-[13px] leading-[17px] font-medium break-words text-fg">
              {step.label}
            </span>
            <StepFile step={step} findings={findings} />
          </button>
        )
      })}
    </div>
  )
}

function StepList({ group, findings, selected, onSelect }: StepsProps) {
  const words = useT().guide
  return (
    <ol
      aria-label={words.steps}
      className="overflow-hidden rounded-[10px] border border-border"
      data-testid="review-list"
    >
      {group.steps.map((step, index) => (
        <li key={step.id} className="border-t border-border first:border-t-0">
          <button
            type="button"
            aria-pressed={step.id === selected}
            onClick={() => onSelect(step.id)}
            className="flex w-full items-baseline gap-2.5 px-3 py-2 text-left hover:bg-hover aria-pressed:bg-[var(--azd-selected)]"
            data-testid="list-step"
          >
            <span aria-hidden="true" className="w-4 shrink-0 text-xs tabular-nums text-muted">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium break-words text-fg">
                {step.label}
              </span>
              <StepFile step={step} findings={findings} />
              <RelationLines group={group} step={step} />
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}

/** The step's file name and how many findings point to it. */
function StepFile({ step, findings }: { step: GuideStep; findings: readonly GuideFinding[] }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
      <span className="min-w-0 truncate" title={step.path}>
        {step.path.slice(step.path.lastIndexOf('/') + 1)}
      </span>
      <FindingCount count={findings.filter((finding) => finding.stepId === step.id).length} />
    </span>
  )
}

/** A warning sign with the number of findings; nothing when there are none. */
export function FindingCount({ count }: { count: number }) {
  const words = useT().guide
  if (count === 0) return null
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-warning">
      <WarningIcon className="size-3" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{words.findingCount(count)}</span>
    </span>
  )
}

/** Every relation of a step, seen from that step: `calls Clear filters`, `tested by …`. */
function relationsOf(
  group: GuideGroup,
  step: GuideStep,
): { link: GuideLink; other: GuideStep; direction: 'relationOut' | 'relationIn' }[] {
  return group.links.flatMap((link) => {
    if (link.from !== step.id && link.to !== step.id) return []
    const outgoing = link.from === step.id
    const otherId = outgoing ? link.to : link.from
    const other = group.steps.find((candidate) => candidate.id === otherId) as GuideStep
    return [{ link, other, direction: outgoing ? 'relationOut' : 'relationIn' } as const]
  })
}

function RelationLines({ group, step }: { group: GuideGroup; step: GuideStep }) {
  const words = useT().guide
  return relationsOf(group, step).map(({ link, other, direction }) => (
    <span key={linkKey(link)} className="mt-0.5 block text-xs text-muted">
      <span aria-hidden="true">{direction === 'relationOut' ? '→ ' : '← '}</span>
      {words[direction][link.relation](<span className="text-fg">{other.label}</span>)}
    </span>
  ))
}

function linkKey(link: GuideLink): string {
  return `${link.from}>${link.to}:${link.relation}`
}

/** Why the step matters, what it is connected to, and what was found in it. */
function StepDetail({
  record,
  group,
  step,
  findings,
}: {
  record: GuideRecord
  group: GuideGroup
  step: GuideStep
  findings: readonly GuideFinding[]
}) {
  const words = useT().guide
  const related = relationsOf(group, step)
  const own = findings.filter((finding) => finding.stepId === step.id)
  return (
    <section
      aria-label={words.detail.step}
      className="mt-3 rounded-[10px] border border-border px-3.5 py-3 text-[13px]"
      data-testid="step-detail"
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <h4 className="font-medium break-words text-fg-strong">{step.label}</h4>
          <p className="font-mono text-xs break-all text-muted">{step.path}</p>
        </div>
        <GuideLinkButton record={record} target={{ kind: 'file', path: step.path }}>
          {words.openFile}
        </GuideLinkButton>
      </div>
      <p className="mt-2 break-words text-fg">{step.reason}</p>
      <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {related.length > 0 && (
          <>
            <dt className="text-xs leading-5 text-muted">{words.detail.related}</dt>
            <dd className="space-y-0.5">
              {related.map(({ link, other, direction }) => (
                <p key={linkKey(link)}>
                  {words[direction][link.relation](
                    <button
                      type="button"
                      onClick={() =>
                        updateGuideSession(record, { stepId: other.id, findingId: null })
                      }
                      className="font-medium break-words text-fg hover:underline"
                    >
                      {other.label}
                    </button>,
                  )}
                </p>
              ))}
            </dd>
          </>
        )}
        <dt className="text-xs leading-5 text-muted">{words.detail.findings}</dt>
        <dd className="space-y-0.5">
          {own.length === 0 ? (
            <p className="text-muted">{words.noFindingsHere}</p>
          ) : (
            own.map((finding) => (
              <button
                key={finding.id}
                type="button"
                onClick={() => {
                  selectFinding(record, finding)
                  focusFinding(finding.id)
                }}
                className="block text-left font-medium break-words text-fg hover:underline"
              >
                {finding.title}
              </button>
            ))
          )}
        </dd>
      </dl>
    </section>
  )
}

export function findingElementId(id: string): string {
  return `azd-finding-${id}`
}

/** Moves to a finding in the list below, once it is drawn. */
function focusFinding(id: string): void {
  requestAnimationFrame(() => {
    const row = document.getElementById(findingElementId(id))
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
  })
}

/** A link into Files that leaves what to show there in memory, never in the URL. */
export function GuideLinkButton({
  record,
  target,
  testId,
  className = SMALL_BUTTON,
  onFollow,
  children,
}: {
  record: GuideRecord
  target: GuideTarget
  testId?: string
  className?: string
  /** Runs when the link is followed. */
  onFollow?(): void
  children: ReactNode
}) {
  const { location, shortForm } = usePullRequestPage()
  return (
    <PullRequestLink
      location={location}
      shortForm={shortForm}
      page={{ tab: 'files-guide' }}
      current={false}
      className={className}
      onClick={() => {
        leaveTarget(record, target)
        onFollow?.()
      }}
      {...(testId === undefined ? {} : { testId })}
    >
      {children}
    </PullRequestLink>
  )
}

function relationText(words: Messages['guide'], relations: readonly Relation[]): string {
  return relations.map((relation) => words.relation[relation]).join(' · ')
}

/** The room a connector's label takes: 12px Inter, rounded up so no language is cut. */
function labelWidth(relations: readonly Relation[]): number {
  return Math.ceil(relationText(messages().guide, relations).length * 6.6) + 8
}

/** The element's width, following the pane; 0 until it is measured. */
function useWidth(element: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const target = element.current
    if (target === null) return
    const measure = () => setWidth(Math.floor(target.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    return () => observer.disconnect()
  }, [element])
  return width
}
