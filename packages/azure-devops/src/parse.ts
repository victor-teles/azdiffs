import * as v from 'valibot'
import { AzureDevOpsError } from './errors.ts'

/**
 * Validates a response body at the boundary. A mismatch is `unexpected`; the message
 * names what was being read but never echoes the payload.
 */
export function parseResponse<TSchema extends v.GenericSchema>(
  schema: TSchema,
  data: unknown,
  what: string,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, data)
  if (!result.success) {
    const path = v.getDotPath(result.issues[0])
    throw new AzureDevOpsError(
      'unexpected',
      `Azure DevOps returned an unexpected ${what}${path === null ? '' : ` (at ${path})`}`,
    )
  }
  return result.output
}

/**
 * Azure DevOps documents list responses both as `{ value: [...], count }` and as bare
 * arrays. Accept either and yield the items.
 */
export function listOf<TItem extends v.GenericSchema>(item: TItem) {
  return v.union([
    v.array(item),
    v.pipe(
      v.object({ value: v.array(item) }),
      v.transform((envelope) => envelope.value),
    ),
  ])
}

const BRANCH_PREFIX = 'refs/heads/'

/** `refs/heads/feature/x` → `feature/x`. Other refs (tags, pull refs) are kept as they are. */
export function branchName(refName: string): string {
  return refName.startsWith(BRANCH_PREFIX) ? refName.slice(BRANCH_PREFIX.length) : refName
}

/**
 * Normalizes an Azure DevOps timestamp to an ISO string. Missing values and the
 * .NET "no date" sentinel (`0001-01-01T00:00:00`) become null.
 */
export function isoDate(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.startsWith('0001-01-01')) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}
