// Branch policy evaluations of a pull request: required reviewers, builds, status checks…
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import type { CallOptions } from './identity.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'

/**
 * The evaluations API exists only as a preview version; the preview string is required.
 * When Microsoft promotes it, this is the one constant to change.
 */
export const POLICY_EVALUATIONS_API_VERSION = '7.1-preview.1'

export const POLICY_EVALUATION_STATUSES = [
  'queued',
  'running',
  'approved',
  'rejected',
  'notApplicable',
  'broken',
] as const
export type PolicyEvaluationStatus = (typeof POLICY_EVALUATION_STATUSES)[number]

export interface PolicyConfiguration {
  id: number
  isBlocking: boolean
  isEnabled: boolean
  isDeleted: boolean
  /** The policy type: its id (a GUID) and display name ("Build", "Minimum number of reviewers"…). */
  type: { id: string; displayName: string }
  /** Type-specific settings (`displayName` and `buildDefinitionId` for builds, …). */
  settings: Readonly<Record<string, unknown>>
}

export interface PolicyEvaluation {
  evaluationId: string
  /** `unknown` for a value this version does not know. */
  status: PolicyEvaluationStatus | 'unknown'
  configuration: PolicyConfiguration
  /** Internal data of the evaluation (`buildId`, `isExpired` for builds, …). */
  context: Readonly<Record<string, unknown>> | null
  startedDate: string | null
  completedDate: string | null
}

const RecordSchema = v.optional(v.nullable(v.record(v.string(), v.unknown())))

const EvaluationSchema = v.object({
  evaluationId: v.optional(v.string(), ''),
  status: v.optional(v.nullable(v.string())),
  configuration: v.object({
    id: v.optional(v.number(), 0),
    isBlocking: v.optional(v.boolean(), false),
    isEnabled: v.optional(v.boolean(), true),
    isDeleted: v.optional(v.boolean(), false),
    type: v.optional(
      v.nullable(
        v.object({
          id: v.optional(v.string(), ''),
          displayName: v.optional(v.string(), ''),
        }),
      ),
    ),
    settings: RecordSchema,
  }),
  context: RecordSchema,
  startedDate: v.optional(v.nullable(v.string())),
  completedDate: v.optional(v.nullable(v.string())),
})

function evaluationStatus(value: string | null | undefined): PolicyEvaluationStatus | 'unknown' {
  const known: readonly string[] = POLICY_EVALUATION_STATUSES
  return value !== null && value !== undefined && known.includes(value)
    ? (value as PolicyEvaluationStatus)
    : 'unknown'
}

/** `vstfs:///CodeReview/CodeReviewId/{projectId}/{pullRequestId}`: the pull request as a policy artifact. */
export function pullRequestArtifactId(projectId: string, pullRequestId: number): string {
  return `vstfs:///CodeReview/CodeReviewId/${projectId}/${pullRequestId}`
}

export interface ListPolicyEvaluationsParams extends CallOptions {
  project: string
  /** The project's GUID (`pullRequest.repository.projectId`), not its name. */
  projectId: string
  pullRequestId: number
}

/**
 * Every policy evaluation of a pull request (not-applicable ones are left out by Azure DevOps).
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/policy/evaluations/list
 */
export async function listPolicyEvaluations(
  client: AzureDevOpsClient,
  { project, projectId, pullRequestId, ...options }: ListPolicyEvaluationsParams,
): Promise<PolicyEvaluation[]> {
  const response = await client.json({
    path: [project, '_apis', 'policy', 'evaluations'],
    query: { artifactId: pullRequestArtifactId(projectId, pullRequestId) },
    apiVersion: POLICY_EVALUATIONS_API_VERSION,
    ...options,
  })
  const items = parseResponse(listOf(v.unknown()), response.data, 'policy evaluation list')
  const evaluations: PolicyEvaluation[] = []
  for (const item of items) {
    // One evaluation Azure DevOps shapes differently must not hide the others.
    const parsed = v.safeParse(EvaluationSchema, item)
    if (!parsed.success) continue
    const raw = parsed.output
    evaluations.push({
      evaluationId: raw.evaluationId,
      status: evaluationStatus(raw.status),
      configuration: {
        id: raw.configuration.id,
        isBlocking: raw.configuration.isBlocking,
        isEnabled: raw.configuration.isEnabled,
        isDeleted: raw.configuration.isDeleted,
        type: {
          id: raw.configuration.type?.id ?? '',
          displayName: raw.configuration.type?.displayName ?? '',
        },
        settings: raw.configuration.settings ?? {},
      },
      context: raw.context ?? null,
      startedDate: isoDate(raw.startedDate),
      completedDate: isoDate(raw.completedDate),
    })
  }
  return evaluations
}
