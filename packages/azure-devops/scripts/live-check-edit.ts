// Live checks for Plan 020 (editing a pull request), run from live-check.ts.
//
// AZDO_ONLY=edit AZDO_ALLOW_WRITES=1 AZDO_WORK_ITEM=<id> CHANGES THE PULL REQUEST and the
// scratch work item, and restores both. Run it only on a pull request the operator owns and
// approved (no other reviewers: L1 resets every vote), and a scratch work item they named:
//   AZDO_ONLY=edit AZDO_ALLOW_WRITES=1 AZDO_WORK_ITEM=<id> AZDO_PAT=<token> AZDO_PR_URL=<url> bun run live-check
// E0 refuses (exit 2, nothing sent) unless the pull request is active and not a draft, and
// the work item is not linked to it yet.
// L1 draft: isDraft true, read; false, read. L2 labels: add `azdiffs-probe`, read the pull
// request's labels, remove it. L3 work item link: the existing link's url form (if any),
// link with the `%2F` url at the organization-level path, list the pull request's work
// items, unlink with `test /rev` + `remove`, list again. L4 title and description: a suffix
// and back, checking that each answer carries the new text.
// Every write is sent once (never retried). It prints statuses, booleans and lengths; never
// tokens, titles, descriptions or label names other than the probe's own.
import {
  type AzureDevOpsClient,
  addPullRequestLabel,
  getPullRequest,
  isPullRequestArtifactUrl,
  linkWorkItem,
  listPullRequestWorkItems,
  type PullRequest,
  type PullRequestRef,
  removePullRequestLabel,
  setPullRequestDraft,
  unlinkWorkItem,
  updatePullRequestText,
} from '../src/index.ts'

export interface EditCheckContext {
  org: AzureDevOpsClient
  ref: PullRequestRef
  /** The Authorization header value; only ever sent to dev.azure.com, never printed. */
  authorization: string
  answers: Record<string, string>
  section(title: string): void
  describeError(error: unknown): string
}

const PROBE_LABEL = 'azdiffs-probe'
const PROBE_SUFFIX = ' [azdiffs probe]'

async function step<T>(
  context: EditCheckContext,
  name: string,
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    const value = await run()
    console.log(`ok: ${name}`)
    return { ok: true, value }
  } catch (error) {
    console.log(`FAILED: ${name}: ${context.describeError(error)}`)
    return { ok: false }
  }
}

/** The relations of a work item, read raw so the url form on the wire can be recorded. */
async function readRelations(
  context: EditCheckContext,
  workItemId: number,
): Promise<{ status: number; urls: string[] }> {
  const url = `https://dev.azure.com/${encodeURIComponent(context.ref.organization)}/_apis/wit/workitems/${workItemId}?$expand=relations&api-version=7.1`
  if (new URL(url).origin !== 'https://dev.azure.com') throw new Error('not dev.azure.com')
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      Authorization: context.authorization,
      'X-TFS-FedAuthRedirect': 'Suppress',
    },
    redirect: 'manual',
  })
  const json = (await response.json().catch(() => null)) as {
    relations?: { rel?: string; url?: string }[] | null
  } | null
  const urls = (json?.relations ?? [])
    .filter((relation) => relation.rel === 'ArtifactLink' && typeof relation.url === 'string')
    .map((relation) => relation.url as string)
    .filter((relationUrl) => relationUrl.toLowerCase().startsWith('vstfs:///git/pullrequestid/'))
  return { status: response.status, urls }
}

const urlForm = (url: string) => (/%2f/i.test(url) ? '%2F' : url.includes('/', 27) ? '/' : '?')

export async function editSection(context: EditCheckContext): Promise<number> {
  const { org, ref, answers } = context
  const workItemId = Number(process.env.AZDO_WORK_ITEM ?? '')
  if (!Number.isSafeInteger(workItemId) || workItemId <= 0) {
    console.error('Set AZDO_WORK_ITEM to the id of a scratch work item the operator named.')
    return 2
  }
  const read = () => getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })

  context.section('E0. The target')
  const before = await read()
  const scope = {
    project: ref.project,
    repositoryId: before.repository.id,
    pullRequestId: ref.pullRequestId,
  }
  const artifact = {
    projectId: before.repository.projectId,
    repositoryId: before.repository.id,
    pullRequestId: ref.pullRequestId,
  }
  const linkedBefore = (await listPullRequestWorkItems(org, scope)).map((item) => item.id)
  console.log(
    `pull request: status=${before.status} isDraft=${before.isDraft} reviewers=${before.reviewers.length} labels=${before.labels.length} work items=${linkedBefore.length}`,
  )
  if (before.status !== 'active' || before.isDraft) {
    console.log('Refusing: the pull request must be active and not a draft. Nothing was sent.')
    return 2
  }
  if (linkedBefore.includes(workItemId)) {
    console.log('Refusing: the work item is already linked to this pull request. Nothing was sent.')
    return 2
  }
  if (before.labels.some((name) => name.toLowerCase() === PROBE_LABEL)) {
    console.log(
      `Refusing: the pull request already has the label ${PROBE_LABEL}. Nothing was sent.`,
    )
    return 2
  }
  let restored = true

  context.section('L1. Draft and publish')
  const toDraft = await step(context, 'PATCH { isDraft: true }', () =>
    setPullRequestDraft(org, { ...scope, isDraft: true }),
  )
  if (toDraft.ok) {
    const answer = toDraft.value
    const after = await read()
    console.log(`answer isDraft=${answer?.isDraft ?? 'no body'}; read isDraft=${after.isDraft}`)
    const votes = after.reviewers.filter((reviewer) => reviewer.vote !== 0).length
    console.log(`reviewers with a vote after: ${votes}`)
    const back = await step(context, 'PATCH { isDraft: false }', () =>
      setPullRequestDraft(org, { ...scope, isDraft: false }),
    )
    const final = await read()
    console.log(
      `answer isDraft=${back.ok ? (back.value?.isDraft ?? 'no body') : 'failed'}; read isDraft=${final.isDraft}`,
    )
    if (final.isDraft) restored = false
    answers.l1 = `draft answer ${answer?.isDraft}, read ${after.isDraft}; publish read ${final.isDraft}`
  } else {
    answers.l1 = 'PATCH isDraft refused'
  }

  context.section('L2. Labels')
  const added = await step(context, `POST labels { name: '${PROBE_LABEL}' }`, () =>
    addPullRequestLabel(org, { ...scope, name: PROBE_LABEL }),
  )
  if (added.ok) {
    const withLabel = await read()
    const listed = withLabel.labels.some((name) => name.toLowerCase() === PROBE_LABEL)
    console.log(
      `answer name=${added.value.name} id=${added.value.id.length > 0 ? 'present' : 'none'}`,
    )
    console.log(`GET pull request lists it in labels: ${listed}`)
    const removed = await step(context, `DELETE labels/${PROBE_LABEL}`, () =>
      removePullRequestLabel(org, { ...scope, name: PROBE_LABEL }),
    )
    const after = await read()
    const gone = !after.labels.some((name) => name.toLowerCase() === PROBE_LABEL)
    console.log(`after DELETE, gone from labels: ${gone}`)
    if (!removed.ok || !gone) restored = false
    answers.l2 = `listed after POST: ${listed}; gone after DELETE: ${gone}`
  } else {
    answers.l2 = 'POST label refused'
  }

  context.section('L3. Work item link')
  const relations = await readRelations(context, workItemId)
  console.log(
    `GET work item relations: HTTP ${relations.status}, pull request links: ${relations.urls.length}, url forms: ${[...new Set(relations.urls.map(urlForm))].join(', ') || 'none'}`,
  )
  const linked = await step(context, 'PATCH add ArtifactLink (%2F url, organization path)', () =>
    linkWorkItem(org, { ...artifact, workItemId }),
  )
  if (linked.ok) {
    const listed = (await listPullRequestWorkItems(org, scope)).some(
      (item) => item.id === workItemId,
    )
    const afterLink = await readRelations(context, workItemId)
    const matching = afterLink.urls.filter((url) => isPullRequestArtifactUrl(url, artifact))
    console.log(`pull request work items list it: ${listed}`)
    console.log(
      `the link as read back: ${matching.length} matching, form ${[...new Set(matching.map(urlForm))].join(', ') || 'none'}`,
    )
    const unlinked = await step(context, 'unlink (test /rev + remove)', () =>
      unlinkWorkItem(org, { ...artifact, workItemId }),
    )
    const stillListed = (await listPullRequestWorkItems(org, scope)).some(
      (item) => item.id === workItemId,
    )
    console.log(
      `unlink answer: ${unlinked.ok ? unlinked.value : 'failed'}; still listed: ${stillListed}`,
    )
    if (!unlinked.ok || stillListed) restored = false
    answers.l3 = `listed after link: ${listed}; read-back matches: ${matching.length}; unlink ${unlinked.ok ? unlinked.value : 'failed'}, still listed ${stillListed}`
  } else {
    answers.l3 = 'link refused'
  }

  context.section('L4. Title and description')
  const titled = await step(context, 'PATCH { title } with a suffix', () =>
    updatePullRequestText(org, { ...scope, title: `${before.title}${PROBE_SUFFIX}` }),
  )
  const titleCarried = titled.ok && titled.value?.title === `${before.title}${PROBE_SUFFIX}`
  const titleBack = await step(context, 'PATCH { title } back', () =>
    updatePullRequestText(org, { ...scope, title: before.title }),
  )
  const description = before.description.length + PROBE_SUFFIX.length <= 4000
  const described = description
    ? await step(context, 'PATCH { description } with a suffix', () =>
        updatePullRequestText(org, {
          ...scope,
          description: `${before.description}${PROBE_SUFFIX}`,
        }),
      )
    : ({ ok: false } as const)
  const descriptionCarried =
    described.ok && described.value?.description === `${before.description}${PROBE_SUFFIX}`
  const descriptionBack = description
    ? await step(context, 'PATCH { description } back', () =>
        updatePullRequestText(org, { ...scope, description: before.description }),
      )
    : ({ ok: true } as const)
  const final: PullRequest = await read()
  const textRestored = final.title === before.title && final.description === before.description
  console.log(
    `answers carry the new text: title ${titleCarried}, description ${description ? descriptionCarried : 'skipped (too long)'}`,
  )
  console.log(`title and description restored: ${textRestored}`)
  if (!titleBack.ok || !descriptionBack.ok || !textRestored) restored = false
  answers.l4 = `title carried ${titleCarried}; description carried ${descriptionCarried}; restored ${textRestored}`

  context.section('E9. Restored')
  console.log(
    restored
      ? 'ok: everything this run changed is back'
      : 'STOP: something was not restored (see above)',
  )
  return restored ? 0 : 1
}
