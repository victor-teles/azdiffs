// Which merge types the target branch allows (pure). Branch policy "Require a merge
// strategy" carries allowNoFastForward / allowSquash / allowRebase / allowRebaseMerge in
// its settings (older configurations: useSquashMerge). Without such a policy, or with
// settings this cannot read, every type is offered and Azure DevOps has the last word.
import { MERGE_STRATEGIES, type MergeStrategy, type PolicyEvaluation } from '@azdiffs/azure-devops'

/** The policy type id of "Require a merge strategy". */
export const MERGE_STRATEGY_POLICY_TYPE_ID = 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab'
const MERGE_STRATEGY_POLICY_NAME = 'require a merge strategy'

export const MERGE_STRATEGY_LABELS: Readonly<Record<MergeStrategy, string>> = {
  noFastForward: 'Merge (no fast-forward)',
  squash: 'Squash commit',
  rebase: 'Rebase and fast-forward',
  rebaseMerge: 'Semi-linear merge',
}

/** How the summary sentence names each type: "Merge a into b with …". */
export const MERGE_STRATEGY_PHRASES: Readonly<Record<MergeStrategy, string>> = {
  noFastForward: 'a merge commit (no fast-forward)',
  squash: 'a squash commit',
  rebase: 'rebase and fast-forward',
  rebaseMerge: 'a semi-linear merge',
}

const SETTING_KEYS: Readonly<Record<MergeStrategy, string>> = {
  noFastForward: 'allowNoFastForward',
  squash: 'allowSquash',
  rebase: 'allowRebase',
  rebaseMerge: 'allowRebaseMerge',
}

function isMergeStrategyPolicy(evaluation: PolicyEvaluation): boolean {
  const { type, isEnabled, isDeleted } = evaluation.configuration
  if (!isEnabled || isDeleted) return false
  return (
    type.id.toLowerCase() === MERGE_STRATEGY_POLICY_TYPE_ID ||
    type.displayName.trim().toLowerCase() === MERGE_STRATEGY_POLICY_NAME
  )
}

/** One policy's allowed types, or null when its settings cannot be read. */
function allowedBy(settings: Readonly<Record<string, unknown>>): MergeStrategy[] | null {
  const flags = MERGE_STRATEGIES.map((strategy) => settings[SETTING_KEYS[strategy]])
  if (flags.some((flag) => typeof flag === 'boolean')) {
    if (flags.some((flag) => flag !== undefined && typeof flag !== 'boolean')) return null
    const allowed = MERGE_STRATEGIES.filter((_, index) => flags[index] === true)
    return allowed.length > 0 ? allowed : null
  }
  // Configurations from before the four switches existed.
  if (settings.useSquashMerge === true) return ['squash']
  return null
}

/**
 * The merge types to offer, in Azure DevOps' order. Several policies (scopes) intersect.
 * No policy, unloaded evaluations, malformed settings or an empty result → all four.
 */
export function allowedMergeStrategies(
  evaluations: readonly PolicyEvaluation[] | null | undefined,
): MergeStrategy[] {
  const all = [...MERGE_STRATEGIES]
  if (evaluations === null || evaluations === undefined) return all
  let allowed: MergeStrategy[] | null = null
  for (const evaluation of evaluations) {
    if (!isMergeStrategyPolicy(evaluation)) continue
    const own = allowedBy(evaluation.configuration.settings)
    if (own === null) return all
    allowed = allowed === null ? own : allowed.filter((strategy) => own.includes(strategy))
  }
  return allowed === null || allowed.length === 0 ? all : allowed
}

/** The type the dialog starts on: the saved one if allowed, else merge, else the first. */
export function initialMergeStrategy(
  allowed: readonly MergeStrategy[],
  saved: MergeStrategy | null,
): MergeStrategy {
  if (saved !== null && allowed.includes(saved)) return saved
  if (allowed.includes('noFastForward')) return 'noFastForward'
  return allowed[0] ?? 'noFastForward'
}

/** Merge types that keep conflict resolutions (rebase rebuilds the source commits). */
export const RESOLUTION_STRATEGIES: readonly MergeStrategy[] = ['noFastForward', 'squash']

/**
 * The policy's types, kept to those that use conflict resolutions when the pull request has
 * any. May be empty: then nothing can complete it from azdiffs.
 */
export function strategiesWithResolutions(
  allowed: readonly MergeStrategy[],
  hasResolutions: boolean,
): MergeStrategy[] {
  return hasResolutions
    ? allowed.filter((strategy) => RESOLUTION_STRATEGIES.includes(strategy))
    : [...allowed]
}
