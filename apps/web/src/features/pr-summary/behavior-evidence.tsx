// What goes with a behavior besides its story: the tests that changed for it, the checks
// and the author's screenshots. Checks and screenshots belong to the whole pull request and
// say so. A changed test is only that: nothing here knows whether it ran.
import { Fragment, type ReactNode } from 'react'
import { useT } from '../../i18n/index.ts'
import type { Check } from '../pr-overview/checks.ts'
import type { ChecksResult } from '../pr-overview/queries.ts'
import type { GuideGroup, GuideStep } from './guide.ts'
import type { GuideRecord } from './guide-store.ts'
import { isTestPath } from './path-kinds.ts'
import { GuideLinkButton } from './review-map-view.tsx'
import { FACTS, TEXT_LINK } from './story-view.tsx'

export interface PullRequestEvidence {
  checks: ChecksResult
  /** The way to compare the description's screenshots, where the page offers it. */
  screenshots: ReactNode
}

export function BehaviorEvidence({
  record,
  group,
  evidence,
}: {
  record: GuideRecord
  group: GuideGroup
  evidence: PullRequestEvidence
}) {
  const words = useT().guide.evidence
  const tests = testSteps(group)
  return (
    <div className="@container mt-3">
      <dl className={`border-t border-border pt-3 ${FACTS}`} data-testid="evidence">
        <dt>{words.tests}</dt>
        <dd data-testid="evidence-tests">
          {tests.length === 0
            ? words.noTests
            : tests.map((step, index) => (
                <Fragment key={step.id}>
                  {index > 0 && ', '}
                  <GuideLinkButton
                    record={record}
                    target={{ kind: 'file', path: step.path }}
                    className={`${TEXT_LINK} font-mono text-xs break-all`}
                  >
                    {step.path.slice(step.path.lastIndexOf('/') + 1)}
                  </GuideLinkButton>
                </Fragment>
              ))}
        </dd>
        <dt>{words.checks}</dt>
        <dd data-testid="evidence-checks">
          <Checks result={evidence.checks} />
        </dd>
      </dl>
      <div className="mt-2 empty:hidden">{evidence.screenshots}</div>
    </div>
  )
}

/** Linked as a test, or a test by its path. */
function testSteps(group: GuideGroup): GuideStep[] {
  const linked = new Set(
    group.links.filter((link) => link.relation === 'tests').map((link) => link.from),
  )
  return group.steps.filter((step) => linked.has(step.id) || isTestPath(step.path))
}

function Checks({ result }: { result: ChecksResult }) {
  const words = useT().guide.evidence
  const { checks, pending, evaluationsError, statusesError } = result
  if (pending) return words.checksLoading
  const incomplete = evaluationsError !== null || statusesError !== null
  if (checks.length === 0) return incomplete ? words.checksFailed : words.noChecks
  const count = (...states: Check['state'][]) =>
    checks.filter((check) => states.includes(check.state)).length
  const parts = [
    [count('failed'), words.failed],
    [count('running', 'pending'), words.waiting],
    [count('passed'), words.passed],
  ] as const
  const counts = parts.filter(([number]) => number > 0).map(([number, word]) => word(number))
  return (
    <>
      {counts.join(', ')}
      {incomplete && `. ${words.checksIncomplete}`}{' '}
      <button type="button" onClick={showChecks} className={`${TEXT_LINK} text-xs`}>
        {words.showChecks}
      </button>
    </>
  )
}

/** To the list of checks beside, or on a narrow page below, this card. */
function showChecks(): void {
  const section = document.querySelector<HTMLElement>('[data-testid="checks"]')
  if (section === null) return
  section.tabIndex = -1
  section.focus({ preventScroll: true })
  section.scrollIntoView({ block: 'nearest' })
}
