// Policy evaluations and pull request statuses → one list of checks, its order and its
// summary sentence (pure). This is the one place that maps their states.
import type { PolicyEvaluation, PullRequestStatusEntry } from '@azdiffs/azure-devops'
import { getLocale, type Locale, messages } from '../../i18n/index.ts'

export type CheckState = 'failed' | 'running' | 'pending' | 'passed'

export interface Check {
  id: string
  name: string
  state: CheckState
  /** Must pass before the pull request can complete. Statuses alone are never blocking. */
  blocking: boolean
  /** Where the details live (a build, a status's target), opened in a new tab. */
  url?: string
  detail?: string
  source: 'policy' | 'status'
}

const EVALUATION_STATES: Readonly<Record<string, CheckState>> = {
  rejected: 'failed',
  broken: 'failed',
  running: 'running',
  queued: 'pending',
  approved: 'passed',
}

const STATUS_STATES: Readonly<Record<string, CheckState>> = {
  failed: 'failed',
  error: 'failed',
  pending: 'pending',
  notSet: 'pending',
  succeeded: 'passed',
}

/** `settings.displayName` (builds carry their own name), else the policy type's name. */
export function policyName(evaluation: PolicyEvaluation, locale: Locale = getLocale()): string {
  const own = evaluation.configuration.settings.displayName
  if (typeof own === 'string' && own.trim().length > 0) return own.trim()
  const type = evaluation.configuration.type.displayName.trim()
  return type.length > 0 ? type : messages(locale).overview.checks.policyFallback
}

/** `genre/name`, or the name alone when there is no genre. */
export function statusName(status: PullRequestStatusEntry, locale: Locale = getLocale()): string {
  const { genre, name } = status.context
  const label =
    name.trim().length > 0 ? name.trim() : messages(locale).overview.checks.statusFallback
  return genre.trim().length > 0 ? `${genre.trim()}/${label}` : label
}

function safeUrl(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

export interface CheckLinks {
  organization: string
  project: string
}

/** The results page of the build an evaluation ran, when its context names one. */
function buildUrl(evaluation: PolicyEvaluation, links: CheckLinks): string | undefined {
  const buildId = evaluation.context?.buildId
  if (typeof buildId !== 'number' || !Number.isSafeInteger(buildId) || buildId <= 0)
    return undefined
  const base = `https://dev.azure.com/${encodeURIComponent(links.organization)}/${encodeURIComponent(links.project)}`
  return `${base}/_build/results?buildId=${buildId}`
}

/** Enabled, applicable evaluations as checks. Disabled, deleted and not-applicable ones are dropped. */
export function checksFromEvaluations(
  evaluations: readonly PolicyEvaluation[],
  links: CheckLinks,
  locale: Locale = getLocale(),
): Check[] {
  const checks: Check[] = []
  for (const evaluation of evaluations) {
    const config = evaluation.configuration
    if (!config.isEnabled || config.isDeleted) continue
    const state = EVALUATION_STATES[evaluation.status]
    if (state === undefined) continue // notApplicable, or a status this version does not know.
    const check: Check = {
      id: `policy:${evaluation.evaluationId || config.id}`,
      name: policyName(evaluation, locale),
      state,
      blocking: config.isBlocking,
      source: 'policy',
    }
    const url = buildUrl(evaluation, links)
    if (url !== undefined) check.url = url
    if (evaluation.context?.isExpired === true)
      check.detail = messages(locale).overview.checks.expired
    checks.push(check)
  }
  return checks
}

/**
 * Statuses as checks: the latest one per context (Azure DevOps keeps every status posted,
 * one per push). Not-applicable ones are dropped.
 */
export function checksFromStatuses(
  statuses: readonly PullRequestStatusEntry[],
  locale: Locale = getLocale(),
): Check[] {
  const latest = new Map<string, PullRequestStatusEntry>()
  for (const status of statuses) {
    const key = `${status.context.genre.toLowerCase()}/${status.context.name.toLowerCase()}`
    const previous = latest.get(key)
    if (previous === undefined || isNewer(status, previous)) latest.set(key, status)
  }
  const checks: Check[] = []
  for (const status of latest.values()) {
    const state = STATUS_STATES[status.state]
    if (state === undefined) continue
    const check: Check = {
      id: `status:${status.context.genre}/${status.context.name}`,
      name: statusName(status, locale),
      state,
      blocking: false,
      source: 'status',
    }
    const url = safeUrl(status.targetUrl)
    if (url !== undefined) check.url = url
    if (status.description.trim().length > 0) check.detail = status.description.trim()
    checks.push(check)
  }
  return checks
}

function isNewer(a: PullRequestStatusEntry, b: PullRequestStatusEntry): boolean {
  const time = (entry: PullRequestStatusEntry) =>
    Date.parse(entry.updatedDate ?? entry.creationDate ?? '') || 0
  return time(a) !== time(b) ? time(a) > time(b) : a.id > b.id
}

const STATE_ORDER: Readonly<Record<CheckState, number>> = {
  failed: 0,
  running: 1,
  pending: 2,
  passed: 3,
}

/** Failing (blocking first), then running, then waiting, then passing; then by name. */
export function compareChecks(a: Check, b: Check): number {
  return (
    STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
    Number(b.blocking) - Number(a.blocking) ||
    a.name.localeCompare(b.name)
  )
}

export function sortChecks(checks: readonly Check[]): Check[] {
  return [...checks].sort(compareChecks)
}

export interface ChecksSummary {
  required: number
  /** Required checks not passed yet (failed, running or waiting). */
  requiredNotPassed: number
  failed: number
  text: string
}

export function summarizeChecks(checks: readonly Check[]): ChecksSummary {
  const required = checks.filter((check) => check.blocking)
  const requiredNotPassed = required.filter((check) => check.state !== 'passed').length
  const failed = checks.filter((check) => check.state === 'failed').length
  const words = messages().overview.checks
  let text: string
  if (checks.length === 0) text = words.none
  else if (required.length === 0) text = words.noneRequired
  else if (requiredNotPassed === 0) text = words.allPassed
  else text = words.notPassed(requiredNotPassed, required.length)
  return { required: required.length, requiredNotPassed, failed, text }
}

/** Whether checks are still moving (refreshed faster while they are). */
export function hasActiveChecks(checks: readonly Check[]): boolean {
  return checks.some((check) => check.state === 'running' || check.state === 'pending')
}
