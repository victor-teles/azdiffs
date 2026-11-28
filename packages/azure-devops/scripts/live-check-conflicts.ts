// Live checks for Plan 013 (merge conflicts), run from live-check.ts.
//
// AZDO_ONLY=conflicts (read-only): lists the pull request's conflicts raw and parsed (L1:
// the wire format of enums), and reads every blob, printing byte counts and whether each is
// UTF-8. Never prints paths, file contents or tokens.
//
// AZDO_ONLY=resolve AZDO_ALLOW_WRITES=1 AZDO_ALLOW_RESOLVE=1 SAVES A RESOLUTION on the pull
// request (nothing is pushed to a branch). R0 refuses (exit 2, nothing sent) unless the pull
// request is active, not a draft, and both branches start with `scratch/`. R1 picks the first
// unresolved editEdit conflict. R2 sends the target's file plus one marker line as
// `userMerged`, trying bodies in order until one is accepted (L2 encoding, L3 discriminator):
// base64 without conflictType, base64 with it, a byte array with it. R3 reads the conflict
// back. R4 polls the pull request for up to two minutes (L4: does it merge again by itself?).
// R5 reads the file at the new merge commit and compares it byte for byte, and checks the
// source branch did not move (L5). Every write is sent once; ids, statuses, shapes and byte
// counts only.
import {
  type AzureDevOpsClient,
  CONFLICTS_API_VERSION,
  type Conflict,
  getBlobBytes,
  getBranchHead,
  getItemBytesAtCommit,
  getPullRequest,
  listConflicts,
  type PullRequestRef,
  parseConflict,
  resolveConflictBody,
} from '../src/index.ts'

export interface ConflictCheckContext {
  org: AzureDevOpsClient
  ref: PullRequestRef
  /** The Authorization header value; only ever sent to dev.azure.com, never printed. */
  authorization: string
  answers: Record<string, string>
  section(title: string): void
  shape(value: unknown): string
  describeError(error: unknown): string
}

const isUtf8 = (bytes: Uint8Array): boolean => {
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

function conflictsUrl(ref: PullRequestRef, repositoryId: string, conflictId?: number): string {
  const base = `https://dev.azure.com/${encodeURIComponent(ref.organization)}/${encodeURIComponent(ref.project)}/_apis/git/repositories/${repositoryId}/pullRequests/${ref.pullRequestId}/conflicts`
  return `${conflictId === undefined ? base : `${base}/${conflictId}`}?api-version=${CONFLICTS_API_VERSION}`
}

async function send(
  context: ConflictCheckContext,
  url: string,
  method: 'GET' | 'PATCH',
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  if (new URL(url).origin !== 'https://dev.azure.com') throw new Error('not dev.azure.com')
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: context.authorization,
      'X-TFS-FedAuthRedirect': 'Suppress',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'manual',
  })
  const text = await response.text()
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = undefined
  }
  return { status: response.status, json }
}

function enumValues(json: unknown, key: string): string {
  const list = (json as { value?: Record<string, unknown>[] } | null)?.value ?? []
  return [...new Set(list.map((entry) => JSON.stringify(entry[key] ?? null)))].join(', ')
}

export async function conflictsReadSection(context: ConflictCheckContext): Promise<void> {
  const { org, ref, answers } = context
  context.section('K1. The pull request and its conflicts (read-only)')
  const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
  console.log(
    `pull request: status=${pr.status} mergeStatus=${pr.mergeStatus} lastMergeCommit=${pr.lastMergeCommit === null ? 'none' : 'present'}`,
  )
  const raw = await send(context, conflictsUrl(ref, pr.repository.id), 'GET')
  console.log(`raw GET conflicts: HTTP ${raw.status}, shape ${context.shape(raw.json)}`)
  console.log(`  conflictType values on the wire: ${enumValues(raw.json, 'conflictType')}`)
  console.log(`  resolutionStatus values on the wire: ${enumValues(raw.json, 'resolutionStatus')}`)
  answers.l1 = `conflictType ${enumValues(raw.json, 'conflictType')}`
  const conflicts = await listConflicts(org, {
    project: ref.project,
    repositoryId: pr.repository.id,
    pullRequestId: ref.pullRequestId,
  })
  console.log(`listConflicts: ${conflicts.length} conflicts`)
  for (const conflict of conflicts) await describeConflict(context, pr.repository.id, conflict)
  const sameCommits = conflicts.every(
    (conflict) =>
      conflict.mergeSourceCommit === pr.lastMergeSourceCommit &&
      conflict.mergeTargetCommit === pr.lastMergeTargetCommit,
  )
  console.log(`merge commits equal the pull request's: ${sameCommits ? 'yes' : 'NO'}`)
}

async function describeConflict(
  context: ConflictCheckContext,
  repositoryId: string,
  conflict: Conflict,
): Promise<void> {
  const blobs: (readonly [string, string | null])[] =
    conflict.kind === 'unsupported'
      ? []
      : conflict.kind === 'rename'
        ? [
            ['base', conflict.baseBlob],
            ['both sides', conflict.blob],
          ]
        : [
            ['base', conflict.baseBlob],
            ['source', conflict.sourceBlob],
            ['target', conflict.targetBlob],
          ]
  const parts: string[] = []
  for (const [side, id] of blobs) {
    if (id === null) continue
    try {
      const { bytes } = await getBlobBytes(context.org, {
        project: context.ref.project,
        repositoryId,
        objectId: id,
      })
      const array = new Uint8Array(bytes)
      parts.push(`${side} ${array.byteLength} B ${isUtf8(array) ? 'utf-8' : 'not text'}`)
    } catch (error) {
      parts.push(`${side} ${context.describeError(error)}`)
    }
  }
  console.log(
    `  #${conflict.conflictId} ${conflict.type} (${conflict.kind}) ${conflict.resolutionStatus}; ${parts.join(', ') || 'no blobs read'}`,
  )
}

const SCRATCH = /^scratch\//

export async function resolveSection(context: ConflictCheckContext): Promise<number> {
  const { org, ref, answers } = context
  context.section('R0. Target')
  const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
  console.log(
    `status=${pr.status} draft=${pr.isDraft} mergeStatus=${pr.mergeStatus} source=${pr.sourceBranch} target=${pr.targetBranch}`,
  )
  if (pr.status !== 'active' || pr.isDraft) {
    console.log('Refusing: the pull request is not active, or is a draft. Nothing was sent.')
    return 2
  }
  if (!SCRATCH.test(pr.sourceBranch) || !SCRATCH.test(pr.targetBranch)) {
    console.log('Refusing: both branches must start with scratch/. Nothing was sent.')
    return 2
  }

  context.section('R1. A conflict to resolve')
  const conflicts = await listConflicts(org, {
    project: ref.project,
    repositoryId: pr.repository.id,
    pullRequestId: ref.pullRequestId,
  })
  const target = conflicts.find(
    (conflict) => conflict.type === 'editEdit' && conflict.resolutionStatus !== 'resolved',
  )
  if (target === undefined || target.kind !== 'content') {
    console.log('Refusing: no unresolved editEdit conflict. Nothing was sent.')
    return 2
  }
  console.log(`conflict #${target.conflictId} (${target.type})`)
  const { bytes } = await getBlobBytes(org, {
    project: ref.project,
    repositoryId: pr.repository.id,
    objectId: target.targetBlob,
  })
  const targetText = new TextDecoder().decode(bytes)
  const eol = targetText.includes('\r\n') ? '\r\n' : '\n'
  const resolvedText = `${targetText}${targetText.endsWith('\n') || targetText.length === 0 ? '' : eol}# resolved by the azdiffs live check${eol}`
  const content = new TextEncoder().encode(resolvedText)
  const headBefore = await getBranchHead(org, {
    project: ref.project,
    repositoryId: pr.repository.id,
    branch: pr.sourceBranch,
  })
  console.log(`content ${content.byteLength} B; source head ${headBefore?.slice(0, 7) ?? 'none'}`)

  context.section('R2. Save the resolution (L2 encoding, L3 discriminator)')
  const url = conflictsUrl(ref, pr.repository.id, target.conflictId)
  const resolution = { kind: 'userMerged' as const, content }
  const full = (encoding: 'base64' | 'array') =>
    resolveConflictBody(target.conflictId, target.type, resolution, encoding)
  const attempts = [
    {
      label: 'base64, no conflictType',
      body: (({ conflictType: _type, ...rest }) => rest)(full('base64')),
    },
    { label: 'base64 with conflictType', body: full('base64') },
    { label: 'byte array with conflictType', body: full('array') },
  ]
  let accepted: string | null = null
  for (const attempt of attempts) {
    const answer = await send(context, url, 'PATCH', attempt.body)
    let stored: Conflict | null = null
    try {
      stored = answer.status < 300 ? parseConflict(answer.json) : null
    } catch {
      stored = null
    }
    console.log(
      `${attempt.label}: HTTP ${answer.status}${stored === null ? `, shape ${context.shape(answer.json)}` : `, resolutionStatus=${stored.resolutionStatus} resolutionError=${stored.resolutionError}${stored.kind === 'content' ? ` mergeType=${stored.mergeType}` : ''}`}`,
    )
    if (stored !== null && stored.resolutionError === 'none') {
      accepted = attempt.label
      break
    }
  }
  answers.l2_l3 = accepted ?? 'no body accepted'
  if (accepted === null) {
    console.log('STOP: Azure DevOps accepted no resolution body.')
    return 1
  }

  context.section('R3. Read back')
  const back = await send(context, url, 'GET')
  try {
    const conflict = parseConflict(back.json)
    console.log(
      `HTTP ${back.status} resolutionStatus=${conflict.resolutionStatus} ${conflict.kind === 'content' ? `mergeType=${conflict.mergeType}` : ''}`,
    )
  } catch (error) {
    console.log(`HTTP ${back.status}: ${context.describeError(error)}`)
  }

  context.section('R4. Does Azure DevOps merge again by itself? (L4)')
  const started = Date.now()
  let latest = pr
  while (Date.now() - started < 120_000) {
    latest = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    console.log(
      `+${Math.round((Date.now() - started) / 1000)}s mergeStatus=${latest.mergeStatus} lastMergeCommit=${latest.lastMergeCommit?.slice(0, 7) ?? 'none'}`,
    )
    if (latest.mergeStatus !== 'queued' && latest.lastMergeCommit !== pr.lastMergeCommit) break
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
  answers.l4 = `mergeStatus ${latest.mergeStatus}, merge commit ${latest.lastMergeCommit === pr.lastMergeCommit ? 'unchanged' : 'new'}`

  context.section('R5. The merge commit has the resolution; the source branch did not move (L5)')
  if (latest.lastMergeCommit !== null && latest.lastMergeCommit !== pr.lastMergeCommit) {
    try {
      const merged = await getItemBytesAtCommit(org, {
        project: ref.project,
        repositoryId: pr.repository.id,
        path: target.path,
        commitId: latest.lastMergeCommit,
      })
      const same = Buffer.from(merged.bytes).equals(Buffer.from(content))
      console.log(`file at the new merge commit: ${same ? 'MATCH' : 'DIFFERENT'}`)
      answers.l5 = same ? 'the merge commit holds the resolution' : 'the merge commit differs'
    } catch (error) {
      console.log(`file at the new merge commit: ${context.describeError(error)}`)
    }
  } else {
    console.log('no new merge commit to read')
    answers.l5 = 'NOT RUN (no new merge commit)'
  }
  const headAfter = await getBranchHead(org, {
    project: ref.project,
    repositoryId: pr.repository.id,
    branch: pr.sourceBranch,
  })
  const moved = headAfter !== headBefore
  console.log(`source head ${moved ? 'MOVED' : 'unchanged'}`)
  answers.l5 = `${answers.l5 ?? ''}; source branch ${moved ? 'MOVED' : 'unchanged'}`
  return moved ? 1 : 0
}
