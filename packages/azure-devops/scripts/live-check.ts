// Live check against a real Azure DevOps organization. Run:
//   AZDO_PR_URL=<pull request URL> bun run live-check                 (the operator's `az login`)
//   AZDO_PAT=<token> AZDO_PR_URL=<pull request URL> bun run live-check (a Personal Access Token)
// AZDO_ONLY=diff runs only the diff viewer section (Plan 005, D1–D6).
// AZDO_ONLY=overview runs only the overview section (Plan 007, O1–O6): policy evaluations,
// statuses, commit paging, commit changes, work items, activity thread types. Read-only.
//
// AZDO_ONLY=merge runs only the completion read section (Plan 008, M0–M3): the pull
// request's auto-complete and completion fields, merge-strategy policy settings keys (from
// evaluations and from the target branch's policy configurations), the CORS preflight for
// PATCH, and the "created by me" listing. Read-only.
//
// Read mode (the default) prints status codes and the *shape* of each response (keys and
// value types), never values that could identify people or code, never file contents
// (only byte counts, line lengths and content types), and never the access token, the
// PAT, or any part of them. A PAT is sent only to https://dev.azure.com. It writes
// nothing to disk and sends only GET/OPTIONS requests.
//
// Write mode (Plan 006) CHANGES THE PULL REQUEST. It runs only with AZDO_ALLOW_WRITES=1
// (AZDO_ONLY=write without it refuses), on a scratch pull request the operator approved:
//   AZDO_ALLOW_WRITES=1 AZDO_PAT=<token> AZDO_PR_URL=<url> bun run live-check
// Optional: AZDO_WRITE_PATH=/path/in/repo and AZDO_WRITE_LINE=<n> pick the file and line;
// otherwise the first edited file (else the first added one) and line 2 are used. It
// creates a right-side line thread, a right-side range thread, a left-side line thread
// (edited files only), and a file thread; replies, edits and deletes its own reply;
// resolves the first thread; sets a vote and restores the previous one. Every write is
// sent once (never retried). It prints the thread ids, the positions sent and read back,
// and the status codes; never tokens, and no content other than the fixed texts it wrote.
//
// Completion mode (Plan 008) MERGES THE PULL REQUEST, which cannot be undone. It runs only
// with AZDO_ONLY=complete AND AZDO_ALLOW_WRITES=1 AND AZDO_ALLOW_COMPLETE=1, on a scratch
// repository and pull request the operator created and approved for this purpose:
//   AZDO_ONLY=complete AZDO_ALLOW_WRITES=1 AZDO_ALLOW_COMPLETE=1 AZDO_PAT=<token> AZDO_PR_URL=<url> bun run live-check
// It prints the target first and exits 2 without sending anything when the pull request is
// not active, is a draft, has more than one reviewer, or targets main, master, develop or
// release/* in a repository whose name contains neither "scratch" nor "sandbox".
// Then: C1 a completion with a stale lastMergeSourceCommit (must be refused), C2 set
// auto-complete, C3 cancel it (empty GUID), C4 complete with the source commit read in C0,
// polling up to 2 minutes. Optional AZDO_MERGE_STRATEGY (noFastForward|squash|rebase|
// rebaseMerge, default noFastForward). The source branch is never deleted. Each PATCH is
// sent once; no completion option ever bypasses a policy.
//
// Suggestion mode (Plan 009) PUSHES A COMMIT TO THE PULL REQUEST'S SOURCE BRANCH and
// creates a thread. It runs only with AZDO_ONLY=suggest AND AZDO_ALLOW_WRITES=1 AND
// AZDO_ALLOW_PUSH=1, on a scratch pull request the operator approved:
//   AZDO_ONLY=suggest AZDO_ALLOW_WRITES=1 AZDO_ALLOW_PUSH=1 AZDO_PAT=<token> AZDO_PR_URL=<url> bun run live-check
// Optional AZDO_WRITE_PATH=/path and AZDO_WRITE_LINE=<n> (right side; default: the first
// edited, else added, file and line 2). It prints the target and exits 2 without sending
// anything when the pull request is not active, is a draft, its source branch is main,
// master, develop or release/*, the branch head is not the latest iteration's commit, or
// the file is not UTF-8 text. Then: S1 a thread on that right-side line whose comment is a
// ```suggestion block (the line kept, plus one marker line), S2 its read-back position,
// S3 the head check and the line check, S4 ONE push (Pushes - Create, base64 content,
// contentType base64Encoded, oldObjectId = head), S5 the new head and the file read back
// (changed lines and every other byte compared), S6 the thread resolved (fixed), S7 the
// same push again with the now stale oldObjectId: it must be refused (prints its status;
// if accepted it prints STOP and exits 1). Every write is sent once. It prints ids, line
// numbers, lengths and status codes; never tokens, and no file content.

// Conflict modes (Plan 013): AZDO_ONLY=conflicts reads; AZDO_ONLY=resolve AZDO_ALLOW_WRITES=1
// AZDO_ALLOW_RESOLVE=1 saves one resolution on a scratch/ pull request. See
// live-check-conflicts.ts.
//
// Edit mode (Plan 020): AZDO_ONLY=edit AZDO_ALLOW_WRITES=1 AZDO_WORK_ITEM=<id> changes the
// pull request's draft state, labels, title and description and links the work item, then
// restores all of it. See live-check-edit.ts.

import { getAzCliAccessToken, isAzCliError } from '../src/az-cli/index.ts'
import {
  type AzureDevOpsClient,
  type CommentThread,
  type CompletionChoices,
  cancelAutoComplete,
  completePullRequest,
  createAzureDevOpsClient,
  createThread,
  deleteComment,
  EMPTY_IDENTITY_ID,
  fileThreadContext,
  getAuthenticatedUser,
  getBlobBytes,
  getBranchHead,
  getCommit,
  getItemBytesAtCommit,
  getProfile,
  getPullRequest,
  getWorkItems,
  type IterationChange,
  isAzureDevOpsError,
  isBasicAuthorization,
  isMergeStrategy,
  isStaleBranchError,
  type LineSpan,
  listCommitChanges,
  listIterationChanges,
  listIterations,
  listOrganizations,
  listPolicyEvaluations,
  listPullRequestCommits,
  listPullRequestStatuses,
  listPullRequestsByCreator,
  listPullRequestsForReviewer,
  listPullRequestWorkItems,
  listThreads,
  POLICY_EVALUATIONS_API_VERSION,
  PUSH_CONTENT_TYPE,
  parsePullRequestUrl,
  patAuthorization,
  pullRequestArtifactId,
  pushFileEdit,
  replyToThread,
  setAutoComplete,
  setThreadStatus,
  setVote,
  type ThreadFileContext,
  type ThreadPosition,
  toCreatedByMe,
  toReviewQueue,
  updateComment,
  VOTES,
  type Vote,
} from '../src/index.ts'
import { conflictsReadSection, resolveSection } from './live-check-conflicts.ts'
import { editSection } from './live-check-edit.ts'

const prUrl = process.env.AZDO_PR_URL
if (prUrl === undefined || prUrl.length === 0) {
  console.error('Set AZDO_PR_URL to a pull request URL.')
  process.exit(2)
}
const ref = parsePullRequestUrl(prUrl)
if (ref === null) {
  console.error('AZDO_PR_URL is not a pull request URL azdiffs understands.')
  process.exit(2)
}

const answers: Record<string, string> = {}
const section = (title: string): void => console.log(`\n== ${title}`)
const onlyDiff = process.env.AZDO_ONLY === 'diff'
const onlyOverview = process.env.AZDO_ONLY === 'overview'
const onlyMerge = process.env.AZDO_ONLY === 'merge'
const completeMode = process.env.AZDO_ONLY === 'complete'
if (completeMode || process.env.AZDO_ALLOW_COMPLETE === '1') {
  if (
    !completeMode ||
    process.env.AZDO_ALLOW_WRITES !== '1' ||
    process.env.AZDO_ALLOW_COMPLETE !== '1'
  ) {
    console.error(
      'Refusing to complete: completion mode MERGES the pull request and cannot be undone. It needs AZDO_ONLY=complete, AZDO_ALLOW_WRITES=1 and AZDO_ALLOW_COMPLETE=1, and only on an operator-approved scratch repository.',
    )
    process.exit(2)
  }
}
const suggestMode = process.env.AZDO_ONLY === 'suggest'
if (suggestMode || process.env.AZDO_ALLOW_PUSH === '1') {
  if (
    !suggestMode ||
    process.env.AZDO_ALLOW_WRITES !== '1' ||
    process.env.AZDO_ALLOW_PUSH !== '1'
  ) {
    console.error(
      "Refusing to push: suggestion mode COMMITS to the pull request's source branch. It needs AZDO_ONLY=suggest, AZDO_ALLOW_WRITES=1 and AZDO_ALLOW_PUSH=1, and only on an operator-approved scratch pull request.",
    )
    process.exit(2)
  }
}
const onlyConflicts = process.env.AZDO_ONLY === 'conflicts'
const resolveMode = process.env.AZDO_ONLY === 'resolve'
if (resolveMode || process.env.AZDO_ALLOW_RESOLVE === '1') {
  if (
    !resolveMode ||
    process.env.AZDO_ALLOW_WRITES !== '1' ||
    process.env.AZDO_ALLOW_RESOLVE !== '1'
  ) {
    console.error(
      'Refusing to resolve: resolve mode SAVES A CONFLICT RESOLUTION on the pull request. It needs AZDO_ONLY=resolve, AZDO_ALLOW_WRITES=1 and AZDO_ALLOW_RESOLVE=1, and only on a pull request between scratch/ branches.',
    )
    process.exit(2)
  }
}
const editMode = process.env.AZDO_ONLY === 'edit'
if (editMode && process.env.AZDO_ALLOW_WRITES !== '1') {
  console.error(
    'Refusing to edit: edit mode changes the pull request and a work item (and restores them). It needs AZDO_ONLY=edit and AZDO_ALLOW_WRITES=1, and only on an operator-approved pull request.',
  )
  process.exit(2)
}
const writeMode =
  process.env.AZDO_ALLOW_WRITES === '1' &&
  !completeMode &&
  !suggestMode &&
  !resolveMode &&
  !editMode
if (process.env.AZDO_ONLY === 'write' && !writeMode) {
  console.error(
    'Refusing to write: write mode changes the pull request. Set AZDO_ALLOW_WRITES=1, and only on an approved scratch pull request.',
  )
  process.exit(2)
}

console.log(
  `Parsed: organization=${ref.organization} project=${ref.project} repository=${ref.repository} id=${ref.pullRequestId}`,
)
console.log(`API base: https://dev.azure.com/${encodeURIComponent(ref.organization)}`)

const pat = process.env.AZDO_PAT ?? ''
const mode: 'pat' | 'azure-cli' = pat.length > 0 ? 'pat' : 'azure-cli'
let valid: string
let corrupted: string
if (mode === 'pat') {
  section('Personal Access Token (AZDO_PAT)')
  valid = patAuthorization(pat)
  // Same length, broken last characters: Azure DevOps must reject it.
  corrupted = patAuthorization(`${pat.slice(0, -6)}${'A'.repeat(Math.min(6, pat.length))}`)
  console.log('ok: using the PAT from AZDO_PAT (value hidden); it is sent only to dev.azure.com')
} else {
  section('Azure CLI token')
  try {
    const token = await getAzCliAccessToken({
      tenant: process.env.AZDIFFS_TENANT ?? null,
      executable: process.env.AZDIFFS_AZ_PATH ?? null,
    })
    const minutes = Math.round((token.expiresAt - Date.now()) / 60_000)
    console.log(
      `ok: token obtained (length hidden), tenant ${token.tenantId}, expires in ~${minutes} min`,
    )
    valid = `Bearer ${token.accessToken}`
    corrupted = `Bearer ${token.accessToken.slice(0, -12)}${'A'.repeat(12)}`
  } catch (error) {
    if (isAzCliError(error)) {
      console.log(`NOT RUN: Azure CLI ${error.kind}: ${error.message}`)
      process.exit(0)
    }
    throw error
  }
}

const orgBase = `https://dev.azure.com/${encodeURIComponent(ref.organization)}`

function client(authorization: string, organization: string | null): AzureDevOpsClient {
  return createAzureDevOpsClient({ organization, getAuthorization: () => authorization })
}

const org = client(valid, ref.organization)
const conflictContext = {
  org,
  ref,
  authorization: valid,
  answers,
  section,
  shape: (value: unknown) => shape(value),
  describeError,
}
if (onlyConflicts) {
  await conflictsReadSection(conflictContext)
  printAnswers()
  process.exit(0)
}
if (resolveMode) {
  const code = await resolveSection(conflictContext)
  printAnswers()
  process.exit(code)
}
if (editMode) {
  const code = await editSection({
    org,
    ref,
    authorization: valid,
    answers,
    section,
    describeError,
  })
  printAnswers()
  process.exit(code)
}
if (suggestMode) {
  const code = await suggestSection()
  printAnswers()
  process.exit(code)
}
if (completeMode) {
  const code = await completeSection()
  printAnswers()
  process.exit(code)
}
if (onlyMerge) {
  await mergeReadSection()
  printAnswers()
  process.exit(0)
}
if (writeMode) {
  await writeSection()
  printAnswers()
  process.exit(0)
}
if (onlyDiff) {
  await diffViewerSection()
  printAnswers()
  process.exit(0)
}
if (onlyOverview) {
  await overviewSection()
  printAnswers()
  process.exit(0)
}

section(
  `Q1. Does Azure DevOps accept the ${mode === 'pat' ? 'PAT' : 'CLI token'} for the organization?`,
)
try {
  const user = await getAuthenticatedUser(org)
  console.log(`getAuthenticatedUser: ok, shape ${shape(user)}`)
  answers.q1 = 'yes (connectionData returned a non-anonymous user)'
} catch (error) {
  console.log(`getAuthenticatedUser: ${describeError(error)}`)
  answers.q1 = `no: ${describeError(error)}`
}
try {
  const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
  console.log(
    `getPullRequest: ok, status=${pr.status} isDraft=${pr.isDraft} mergeStatus=${pr.mergeStatus}`,
  )
  console.log(`  domain shape ${shape(pr)}`)
  answers.q1 += '; pull request read ok'
} catch (error) {
  console.log(`getPullRequest: ${describeError(error)}`)
  answers.q1 += `; pull request read failed: ${describeError(error)}`
}
const rawPr = await raw(
  `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/pullrequests/${ref.pullRequestId}?api-version=7.1`,
  valid,
)
console.log(`raw GET pull request: ${rawPr.summary}`)
console.log(`  raw shape ${rawPr.shape}`)

section('Q2. connectionData with a valid, a corrupted, and no token')
const cdUrl = `${orgBase}/_apis/connectionData?api-version=7.1-preview.1`
const cdValid = await raw(cdUrl, valid)
console.log(`valid: ${cdValid.summary}`)
console.log(`  shape ${cdValid.shape}`)
const cdCorrupted = await raw(cdUrl, corrupted)
console.log(`corrupted: ${cdCorrupted.summary}`)
console.log(`  shape ${cdCorrupted.shape}`)
if (cdCorrupted.json !== undefined)
  console.log(`  identity markers ${identityMarkers(cdCorrupted.json)}`)
const cdAnonymous = await raw(cdUrl, null)
console.log(`no Authorization header: ${cdAnonymous.summary}`)
console.log(`  shape ${cdAnonymous.shape}`)
if (cdAnonymous.json !== undefined)
  console.log(`  identity markers ${identityMarkers(cdAnonymous.json)}`)
answers.q2 = `valid → ${cdValid.summary}; corrupted → ${cdCorrupted.summary}; anonymous → ${cdAnonymous.summary}`
try {
  await getAuthenticatedUser(client(corrupted, ref.organization))
  console.log('getAuthenticatedUser(corrupted): unexpectedly succeeded')
} catch (error) {
  console.log(`getAuthenticatedUser(corrupted): ${describeError(error)}`)
}

section('Q3. A normal REST call with a corrupted token')
const prCorrupted = await raw(
  `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/pullrequests/${ref.pullRequestId}?api-version=7.1`,
  corrupted,
)
console.log(`GET pull request (corrupted): ${prCorrupted.summary}`)
try {
  await getPullRequest(client(corrupted, ref.organization), {
    project: ref.project,
    pullRequestId: ref.pullRequestId,
  })
  console.log('getPullRequest(corrupted): unexpectedly succeeded')
} catch (error) {
  console.log(`getPullRequest(corrupted): ${describeError(error)}`)
}
answers.q3 = prCorrupted.summary

section(
  'Q3b. Same calls with X-TFS-FedAuthRedirect: Suppress (asks for 401 instead of a sign-in redirect)',
)
const suppress = { 'X-TFS-FedAuthRedirect': 'Suppress' }
console.log(`connectionData (valid, suppress): ${(await raw(cdUrl, valid, suppress)).summary}`)
console.log(
  `connectionData (corrupted, suppress): ${(await raw(cdUrl, corrupted, suppress)).summary}`,
)
console.log(`connectionData (none, suppress): ${(await raw(cdUrl, null, suppress)).summary}`)

const refusedAs: string[] = []
for (const [label, authorization] of [
  ['valid', valid],
  ['corrupted', corrupted],
] as const) {
  try {
    await getAuthenticatedUser(
      createAzureDevOpsClient({
        organization: ref.organization,
        getAuthorization: () => authorization,
      }),
    )
    console.log(`getAuthenticatedUser(${label}): ok`)
  } catch (error) {
    console.log(`getAuthenticatedUser(${label}) via transport: ${describeError(error)}`)
    refusedAs.push(
      error instanceof Error ? (/'([0-9a-f-]{36})'/i.exec(error.message)?.[1] ?? '') : '',
    )
  }
}
if (refusedAs.length === 2) {
  console.log(
    `valid and corrupted tokens refused as the same identity: ${refusedAs[0] === refusedAs[1]}`,
  )
}

section('Q4. profiles/me and accounts with the CLI token')
const account = client(valid, null)
if (mode === 'pat') {
  console.log('skipped: a PAT is never sent to app.vssps.visualstudio.com')
  answers.q4 = 'not applicable with a PAT'
} else {
  await accountLevelCalls()
}

async function accountLevelCalls(): Promise<void> {
  if (ref === null) return
  try {
    const profile = await getProfile(account)
    console.log(`getProfile: ok, shape ${shape(profile)}`)
    const organizations = await listOrganizations(account, profile.id)
    const includes = organizations.some(
      (name) => name.toLowerCase() === ref.organization.toLowerCase(),
    )
    console.log(
      `listOrganizations: ok, ${organizations.length} organization(s), includes this one: ${includes}`,
    )
    answers.q4 = `yes: profile ok, accounts ok (${organizations.length} org(s), includes this one: ${includes})`
  } catch (error) {
    console.log(`profile/accounts: ${describeError(error)}`)
    answers.q4 = `no: ${describeError(error)}`
  }
}

section('Q5. Pull request lists: organization-wide (undocumented) and per project')
const listQuery = 'searchCriteria.status=active&$top=1&api-version=7.1'
const orgWide = await raw(`${orgBase}/_apis/git/pullrequests?${listQuery}`, valid, suppress)
console.log(`organization-wide list: ${orgWide.summary}`)
console.log(`  item shape ${orgWide.shape}`)
const perProject = await raw(
  `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/pullrequests?${listQuery}`,
  valid,
  suppress,
)
console.log(`per-project list: ${perProject.summary}`)
console.log(`  item shape ${perProject.shape}`)
answers.q5 = `organization-wide → ${orgWide.summary}; per project → ${perProject.summary}`
try {
  const me = await getAuthenticatedUser(org)
  for (const project of [ref.project, null]) {
    const listed = await listPullRequestsForReviewer(org, me.id, { project })
    const queue = toReviewQueue(listed.pullRequests, me.id)
    const line = `scope=${listed.scope}, ${listed.pullRequests.length} with me as reviewer, ${queue.length} in the queue${listed.scope === 'projects' ? `, ${listed.projectsSearched}/${listed.projectsTotal} projects searched, capped=${listed.capped}, failed=${listed.failedProjects.length}` : ''}`
    console.log(
      `listPullRequestsForReviewer(${project === null ? 'all projects' : 'project'}): ${line}`,
    )
    answers.q5 += `; ${project === null ? 'all projects' : 'project'}: ${line}`
  }
} catch (error) {
  console.log(`listPullRequestsForReviewer: ${describeError(error)}`)
  answers.q5 += `; reviewer list failed: ${describeError(error)}`
}

section('CORS preflight from a loopback origin')
for (const url of [
  cdUrl,
  'https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1',
]) {
  const response = await fetch(url, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://127.0.0.1:4747',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,x-tfs-fedauthredirect',
    },
  })
  console.log(
    `${new URL(url).host}: ${response.status}, allow-origin=${response.headers.get('access-control-allow-origin')}, allow-headers=${response.headers.get('access-control-allow-headers')}`,
  )
}

await diffViewerSection()
await overviewSection()
await mergeReadSection()
printAnswers()

function printAnswers(): void {
  section('Answers')
  for (const [key, value] of Object.entries(answers)) console.log(`${key.toUpperCase()}: ${value}`)
}

// --- helpers ---------------------------------------------------------------

interface RawResult {
  summary: string
  shape: string
  json?: unknown
}

/** A plain GET that reports status, content type and body shape. */
async function raw(
  url: string,
  authorization: string | null,
  extraHeaders: Record<string, string> = {},
): Promise<RawResult> {
  if (authorization !== null && isBasicAuthorization(authorization)) {
    if (new URL(url).origin !== 'https://dev.azure.com') {
      return { summary: 'skipped: a PAT is sent only to dev.azure.com', shape: '(not sent)' }
    }
  }
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      ...extraHeaders,
      ...(authorization === null ? {} : { Authorization: authorization }),
    },
    redirect: 'manual',
  })
  const type = response.headers.get('content-type') ?? '(none)'
  const text = await response.text()
  const summary = `HTTP ${response.status}, content-type ${type}, ${text.length} bytes`
  if (/json/i.test(type)) {
    try {
      const json: unknown = JSON.parse(text)
      return { summary, shape: shape(json), json }
    } catch {
      return { summary, shape: '(invalid JSON)' }
    }
  }
  const html = /<html|<!doctype html/i.test(text)
  const location = response.headers.get('location')
  const tenant = response.headers.get('x-vss-resourcetenant')
  const scheme = response.headers.get('www-authenticate')?.split(/[\s,]/)[0]
  return {
    summary: `${summary}${html ? ', HTML body' : ''}${location === null ? '' : `, redirect to ${new URL(location).host}${new URL(location).pathname}`}${tenant === null ? '' : `, x-vss-resourcetenant ${tenant}`}${scheme === undefined ? '' : `, www-authenticate ${scheme}`}`,
    shape: '(not JSON)',
  }
}

/** Keys and value types, not values. */
function shape(value: unknown, depth = 0): string {
  if (value === null) return 'null'
  if (Array.isArray(value))
    return value.length === 0 ? '[]' : `[${shape(value[0], depth + 1)}] (x${value.length})`
  if (typeof value === 'object') {
    if (depth >= 4) return '{…}'
    const entries = Object.entries(value).map(
      ([key, inner]) => `${key}: ${shape(inner, depth + 1)}`,
    )
    return `{ ${entries.join(', ')} }`
  }
  return typeof value
}

/** For anonymous identities only: the non-personal markers used to recognize them. */
function identityMarkers(json: unknown): string {
  if (typeof json !== 'object' || json === null || !('authenticatedUser' in json))
    return '(no authenticatedUser)'
  const user = json.authenticatedUser
  if (typeof user !== 'object' || user === null) return '(no authenticatedUser)'
  const pick = (key: string): string => {
    const value: unknown = Object.fromEntries(Object.entries(user))[key]
    return typeof value === 'string' ? value : String(value)
  }
  return `id=${pick('id')} descriptor=${pick('descriptor')} providerDisplayName=${pick('providerDisplayName')}`
}

/** Removes e-mail addresses and GUIDs from service messages before printing them. */
function redact(text: string): string {
  return text
    .replace(/[^\s'"<>@]+@[^\s'"<>@]+/g, '<email>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<guid>')
}

function describeError(error: unknown): string {
  return redact(describeErrorRaw(error))
}

function describeErrorRaw(error: unknown): string {
  if (isAzureDevOpsError(error))
    return `AzureDevOpsError ${error.kind}${error.status === undefined ? '' : ` (HTTP ${error.status})`}: ${error.message}`
  return error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'
}

// --- Plan 005: the diff viewer (D1–D6) --------------------------------------

async function diffViewerSection(): Promise<void> {
  if (ref === null) return
  section('D0. Pull request, iterations')
  let repositoryId: string
  try {
    const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    repositoryId = pr.repository.id
    console.log(`getPullRequest: ok, supportsIterations=${pr.supportsIterations}`)
  } catch (error) {
    console.log(`getPullRequest: ${describeError(error)}`)
    answers.d0 = `pull request read failed: ${describeError(error)}`
    return
  }
  const scope = { project: ref.project, repositoryId, pullRequestId: ref.pullRequestId }
  const repoBase = `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/repositories/${repositoryId}`
  const prBase = `${repoBase}/pullRequests/${ref.pullRequestId}`
  const suppress = { 'X-TFS-FedAuthRedirect': 'Suppress' }

  const rawIterations = await raw(`${prBase}/iterations?api-version=7.1`, valid, suppress)
  console.log(`raw GET iterations: ${rawIterations.summary}`)
  console.log(`  shape ${rawIterations.shape}`)
  const iterations = await listIterations(org, scope).catch((error: unknown) => {
    console.log(`listIterations: ${describeError(error)}`)
    return []
  })
  console.log(
    `listIterations: ${iterations.length} iteration(s), reasons ${iterations.map((it) => it.reason).join(',')}, every one has source/target/common commits: ${iterations.every((it) => it.sourceCommit !== null && it.targetCommit !== null && it.commonCommit !== null)}`,
  )
  const latest = iterations.at(-1)
  if (latest === undefined) {
    answers.d0 = 'no iterations; nothing more to check'
    return
  }
  const n = latest.id
  answers.d0 = `${iterations.length} iteration(s), latest ${n}`

  section('D1. Is item.originalObjectId present? ($compareTo=0, and $compareTo=1 when N ≥ 2)')
  const rawChanges0 = await raw(
    `${prBase}/iterations/${n}/changes?$top=2000&$compareTo=0&api-version=7.1`,
    valid,
    suppress,
  )
  console.log(`raw GET changes (iteration ${n}, $compareTo=0): ${rawChanges0.summary}`)
  console.log(`  top-level keys ${topLevelKeys(rawChanges0.json)}`)
  const entryShapes = changeEntryShapes(rawChanges0.json)
  for (const line of entryShapes) console.log(`  entry ${line}`)
  const changes0 = await listIterationChanges(org, { ...scope, iterationId: n }).catch(
    (error: unknown) => {
      console.log(`listIterationChanges($compareTo=0): ${describeError(error)}`)
      return [] as IterationChange[]
    },
  )
  const d1 = [`$compareTo=0: ${originalObjectIdSummary(changes0)}`]
  console.log(d1[0])
  let changes1: IterationChange[] = []
  if (n >= 2) {
    changes1 = await listIterationChanges(org, { ...scope, iterationId: n, compareTo: 1 }).catch(
      (error: unknown) => {
        console.log(`listIterationChanges($compareTo=1): ${describeError(error)}`)
        return [] as IterationChange[]
      },
    )
    const line = `$compareTo=1: ${originalObjectIdSummary(changes1)}`
    console.log(line)
    d1.push(line)
  } else {
    d1.push('$compareTo=1: not applicable (one iteration)')
  }
  answers.d1 = d1.join('; ')

  section('D2. Raw bytes for a blob and for an item at a commit')
  const sample =
    changes0.find((change) => /edit/.test(change.changeType) && change.objectId !== null) ??
    changes0.find((change) => change.objectId !== null && !/delete/.test(change.changeType))
  if (sample === undefined || sample.objectId === null) {
    console.log('no change with a blob id to try')
    answers.d2 = 'not checked (no change with a blob id)'
  } else {
    const blobUrl = `${repoBase}/blobs/${sample.objectId}`
    const variants: [string, string, Record<string, string>][] = [
      [
        'blob $format=octetstream, Accept octet-stream',
        `${blobUrl}?$format=octetstream&api-version=7.1`,
        { Accept: 'application/octet-stream' },
      ],
      [
        'blob $format=octetstream, Accept */*',
        `${blobUrl}?$format=octetstream&api-version=7.1`,
        { Accept: '*/*' },
      ],
      [
        'blob no $format, Accept octet-stream',
        `${blobUrl}?api-version=7.1`,
        { Accept: 'application/octet-stream' },
      ],
      ['blob $format=text', `${blobUrl}?$format=text&api-version=7.1`, { Accept: '*/*' }],
    ]
    const itemQuery = (path: string, commit: string, format: string) =>
      `${repoBase}/items?path=${encodeURIComponent(path)}&versionDescriptor.version=${commit}&versionDescriptor.versionType=commit&$format=${format}&download=false&api-version=7.1`
    if (latest.sourceCommit !== null) {
      variants.push(
        [
          'items at source commit $format=octetStream, Accept octet-stream',
          itemQuery(sample.path, latest.sourceCommit, 'octetStream'),
          { Accept: 'application/octet-stream' },
        ],
        [
          'items at source commit $format=octetStream, Accept */*',
          itemQuery(sample.path, latest.sourceCommit, 'octetStream'),
          { Accept: '*/*' },
        ],
        [
          'items at source commit $format=text',
          itemQuery(sample.path, latest.sourceCommit, 'text'),
          { Accept: '*/*' },
        ],
      )
    }
    const lines: string[] = []
    for (const [label, url, headers] of variants) {
      const result = await rawBytes(url, valid, { ...suppress, ...headers })
      console.log(`${label}: ${result}`)
      lines.push(`${label} → ${result}`)
    }
    const viaBlob = await getBlobBytes(org, { ...scope, objectId: sample.objectId }).then(
      (bytes) => `${bytes.bytes.byteLength} bytes, content-type ${bytes.contentType}`,
      (error: unknown) => describeError(error),
    )
    console.log(`getBlobBytes: ${viaBlob}`)
    if (latest.commonCommit !== null) {
      const oldPath = sample.originalPath ?? sample.path
      const viaItem = await getItemBytesAtCommit(org, {
        ...scope,
        path: oldPath,
        commitId: latest.commonCommit,
      }).then(
        (bytes) => `${bytes.bytes.byteLength} bytes, content-type ${bytes.contentType}`,
        (error: unknown) => describeError(error),
      )
      console.log(`getItemBytesAtCommit(old side at the common commit): ${viaItem}`)
      lines.push(`old side via items at common commit → ${viaItem}`)
    }
    const preflight = await fetch(`${blobUrl}?$format=octetstream&api-version=7.1`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://127.0.0.1:4747',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization,x-tfs-fedauthredirect',
      },
    })
    console.log(
      `blob CORS preflight: ${preflight.status}, allow-origin=${preflight.headers.get('access-control-allow-origin')}`,
    )
    answers.d2 = `getBlobBytes → ${viaBlob}; ${lines.join('; ')}; preflight ${preflight.status}`
  }

  section('D3. changeType values')
  const types = new Map<string, number>()
  for (const change of [...changes0, ...changes1]) {
    types.set(change.changeType, (types.get(change.changeType) ?? 0) + 1)
  }
  const typeLine = [...types].map(([type, count]) => `"${type}" x${count}`).join(', ')
  console.log(typeLine || '(no changes)')
  const renames = changes0.filter((change) => change.originalPath !== null).length
  console.log(`changes with an originalPath (renames): ${renames}`)
  answers.d3 = `${typeLine || '(none)'}; ${renames} with originalPath`

  section('D4. Thread positions: no iteration parameters vs $iteration')
  const plain = await listThreads(org, scope).catch((error: unknown) => {
    console.log(`listThreads(): ${describeError(error)}`)
    return [] as CommentThread[]
  })
  const tracked = await listThreads(org, { ...scope, iteration: n }).catch((error: unknown) => {
    console.log(`listThreads($iteration=${n}): ${describeError(error)}`)
    return [] as CommentThread[]
  })
  const trackedWithBase = await listThreads(org, {
    ...scope,
    iteration: n,
    baseIteration: 0,
  }).catch((error: unknown) => {
    console.log(`listThreads($iteration=${n}&$baseIteration=0): ${describeError(error)}`)
    return [] as CommentThread[]
  })
  const rawThreads = await raw(`${prBase}/threads?$iteration=${n}&api-version=7.1`, valid, suppress)
  console.log(`raw GET threads ($iteration=${n}): ${rawThreads.summary}`)
  for (const line of threadContextShapes(rawThreads.json)) console.log(`  ${line}`)
  const isFileThread = (thread: CommentThread) =>
    thread.threadContext !== null &&
    !thread.isDeleted &&
    thread.comments[0]?.commentType !== 'system'
  const fileThreads = plain.filter(isFileThread)
  const systemThreads = plain.filter((thread) => thread.comments[0]?.commentType === 'system')
  const prThreads = plain.filter(
    (thread) => thread.threadContext === null && thread.comments[0]?.commentType !== 'system',
  )
  console.log(
    `threads: ${plain.length} total, ${fileThreads.length} file, ${prThreads.length} pull-request-level, ${systemThreads.length} system, ${plain.filter((t) => t.isDeleted).length} deleted; statuses ${[...new Set(plain.map((t) => t.status ?? '(none)'))].join(',')}`,
  )
  const d4: string[] = []
  for (const thread of fileThreads.slice(0, 8)) {
    const other = tracked.find((candidate) => candidate.id === thread.id)
    const otherBase = trackedWithBase.find((candidate) => candidate.id === thread.id)
    const line = `thread ${thread.id}: none → ${positions(thread)} | $iteration=${n} → ${other === undefined ? '(absent)' : positions(other)} | +$baseIteration=0 → ${otherBase === undefined ? '(absent)' : positions(otherBase)}`
    console.log(line)
    d4.push(line)
  }
  answers.d4 = fileThreads.length === 0 ? 'no file threads on this pull request' : d4.join('; ')

  section(
    'D5. Iteration context of file threads (UI-created on the default view → first == second?)',
  )
  const d5: string[] = []
  for (const thread of fileThreads.slice(0, 8)) {
    const context = thread.pullRequestThreadContext?.iterationContext
    const line =
      context === null || context === undefined
        ? `thread ${thread.id}: no iterationContext`
        : `thread ${thread.id}: first=${context.firstComparingIteration} second=${context.secondComparingIteration} equal=${context.firstComparingIteration === context.secondComparingIteration} changeTrackingId=${thread.pullRequestThreadContext?.changeTrackingId ?? 'none'}`
    console.log(line)
    d5.push(line)
  }
  answers.d5 = d5.length === 0 ? 'no file threads' : d5.join('; ')

  section('D6. Offsets of whole-line comments vs the commented line lengths')
  const d6: string[] = []
  for (const thread of fileThreads.slice(0, 8)) {
    const context = thread.threadContext
    if (context === null) continue
    const right = context.rightFileStart !== null && context.rightFileEnd !== null
    const start = right ? context.rightFileStart : context.leftFileStart
    const end = right ? context.rightFileEnd : context.leftFileEnd
    if (start === null || end === null) {
      d6.push(`thread ${thread.id}: file-level (no positions)`)
      continue
    }
    const iterationContext = thread.pullRequestThreadContext?.iterationContext
    const second = iterations.find(
      (it) => it.id === (iterationContext?.secondComparingIteration ?? n),
    )
    const first = iterations.find((it) => it.id === iterationContext?.firstComparingIteration)
    const commit = right
      ? second?.sourceCommit
      : first === undefined || first.id === second?.id
        ? second?.commonCommit
        : first.sourceCommit
    let lengths = '(file not read)'
    if (commit !== null && commit !== undefined) {
      try {
        const bytes = await getItemBytesAtCommit(org, {
          ...scope,
          path: context.filePath,
          commitId: commit,
        })
        const fileLines = new TextDecoder().decode(bytes.bytes).split('\n')
        const length = (line: number) => (fileLines[line - 1] ?? '').replace(/\r$/, '').length
        lengths = `start line length ${length(start.line)}, end line length ${length(end.line)}`
      } catch (error) {
        lengths = `(file read failed: ${describeError(error)})`
      }
    }
    const line = `thread ${thread.id} (${right ? 'right' : 'left'}): start {line ${start.line}, offset ${start.offset}} end {line ${end.line}, offset ${end.offset}}; ${lengths}`
    console.log(line)
    d6.push(line)
  }
  answers.d6 = d6.length === 0 ? 'no file threads' : d6.join('; ')
}

function originalObjectIdSummary(changes: IterationChange[]): string {
  const present = changes.filter((change) => change.originalObjectId !== null).length
  const withObjectId = changes.filter((change) => change.objectId !== null).length
  const deletes = changes.filter((change) => /delete/.test(change.changeType))
  const deleteIds = deletes.filter((change) => change.objectId !== null).length
  return `${changes.length} file(s), originalObjectId present on ${present}, objectId present on ${withObjectId}; deletes: ${deletes.length} (objectId present on ${deleteIds})`
}

function positions(thread: CommentThread): string {
  const context = thread.threadContext
  if (context === null) return '(no context)'
  const p = (position: ThreadPosition | null) =>
    position === null ? '-' : `${position.line}:${position.offset}`
  return `L ${p(context.leftFileStart)}..${p(context.leftFileEnd)} R ${p(context.rightFileStart)}..${p(context.rightFileEnd)}`
}

function topLevelKeys(json: unknown): string {
  if (typeof json !== 'object' || json === null) return '(not an object)'
  return Object.keys(json).join(', ')
}

/** One shape line per distinct changeType: keys and value types only. */
function changeEntryShapes(json: unknown): string[] {
  if (typeof json !== 'object' || json === null || !('changeEntries' in json)) return []
  const entries = json.changeEntries
  if (!Array.isArray(entries)) return []
  const seen = new Map<string, string>()
  for (const entry of entries) {
    const type =
      typeof entry === 'object' && entry !== null && 'changeType' in entry
        ? String(entry.changeType)
        : '?'
    if (!seen.has(type)) seen.set(type, shape(entry))
  }
  return [...seen].map(([type, entryShape]) => `"${type}": ${entryShape}`)
}

function threadContextShapes(json: unknown): string[] {
  if (typeof json !== 'object' || json === null || !('value' in json)) return []
  const threads = json.value
  if (!Array.isArray(threads)) return []
  const lines = new Set<string>()
  for (const thread of threads) {
    if (typeof thread !== 'object' || thread === null) continue
    const record = Object.fromEntries(Object.entries(thread))
    if (record.threadContext === undefined || record.threadContext === null) continue
    lines.add(`threadContext ${shape(record.threadContext)}`)
    lines.add(`pullRequestThreadContext ${shape(record.pullRequestThreadContext)}`)
    lines.add(`properties keys ${topLevelKeys(record.properties)}`)
  }
  return [...lines]
}

/** Status, content type and byte count of a binary GET; never the body. */
async function rawBytes(
  url: string,
  authorization: string,
  headers: Record<string, string>,
): Promise<string> {
  if (new URL(url).origin !== 'https://dev.azure.com') return 'skipped (not dev.azure.com)'
  const response = await fetch(url, {
    headers: { ...headers, Authorization: authorization },
    redirect: 'manual',
  })
  const bytes = new Uint8Array(await response.arrayBuffer())
  const nul = bytes.subarray(0, 8000).includes(0)
  const jsonLike = bytes[0] === 0x7b
  return `HTTP ${response.status}, content-type ${response.headers.get('content-type') ?? '(none)'}, ${bytes.byteLength} bytes${nul ? ', NUL in first 8 KB' : ''}${jsonLike ? ', starts with {' : ''}`
}

// --- Plan 007: the overview (O1–O6) -----------------------------------------

/** Keys of an object, sorted; never values. */
function keysOf(value: unknown): string {
  if (typeof value !== 'object' || value === null) return '(none)'
  const keys = Object.keys(value).sort()
  return keys.length === 0 ? '(empty)' : keys.join(',')
}

/** "a×2, b×1": how often each value occurs. */
function tally(values: readonly string[]): string {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return counts.size === 0
    ? '(none)'
    : [...counts].map(([value, count]) => `${value}×${count}`).join(', ')
}

async function overviewSection(): Promise<void> {
  if (ref === null) return
  section('O0. Pull request')
  let repositoryId: string
  let projectId: string
  try {
    const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    repositoryId = pr.repository.id
    projectId = pr.repository.projectId
    console.log(
      `getPullRequest: ok, mergeStatus=${pr.mergeStatus}, reviewers=${pr.reviewers.length} (required ${pr.reviewers.filter((r) => r.isRequired).length}, groups ${pr.reviewers.filter((r) => r.isContainer === true).length}, declined ${pr.reviewers.filter((r) => r.hasDeclined).length}), votes ${tally(pr.reviewers.map((r) => String(r.vote)))}, labels=${pr.labels.length}, description length=${pr.description.length}`,
    )
  } catch (error) {
    console.log(`getPullRequest: ${describeError(error)}`)
    answers.o0 = `pull request read failed: ${describeError(error)}`
    return
  }
  const scope = { project: ref.project, repositoryId, pullRequestId: ref.pullRequestId }
  const repoBase = `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/repositories/${repositoryId}`
  const prBase = `${repoBase}/pullRequests/${ref.pullRequestId}`
  const suppress = { 'X-TFS-FedAuthRedirect': 'Suppress' }
  const loopback = { Origin: 'http://127.0.0.1:4747' }

  section('O1. Policy evaluations (preview api-version), settings and context keys')
  const artifact = encodeURIComponent(pullRequestArtifactId(projectId, ref.pullRequestId))
  const evaluationsBase = `${orgBase}/${encodeURIComponent(ref.project)}/_apis/policy/evaluations?artifactId=${artifact}`
  const withPreview = await raw(
    `${evaluationsBase}&api-version=${POLICY_EVALUATIONS_API_VERSION}`,
    valid,
    suppress,
  )
  console.log(`raw GET evaluations (${POLICY_EVALUATIONS_API_VERSION}): ${withPreview.summary}`)
  const withoutPreview = await raw(`${evaluationsBase}&api-version=7.1`, valid, suppress)
  console.log(`raw GET evaluations (7.1, no preview): ${withoutPreview.summary}`)
  const evaluationsPreflight = await fetch(
    `${evaluationsBase}&api-version=${POLICY_EVALUATIONS_API_VERSION}`,
    {
      method: 'OPTIONS',
      headers: {
        ...loopback,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization,x-tfs-fedauthredirect',
      },
    },
  )
  console.log(
    `CORS preflight (evaluations): ${evaluationsPreflight.status}, allow-origin=${evaluationsPreflight.headers.get('access-control-allow-origin')}`,
  )
  try {
    const evaluations = await listPolicyEvaluations(org, {
      project: ref.project,
      projectId,
      pullRequestId: ref.pullRequestId,
    })
    console.log(
      `listPolicyEvaluations: ${evaluations.length} evaluation(s), statuses ${tally(evaluations.map((e) => e.status))}`,
    )
    for (const evaluation of evaluations) {
      const config = evaluation.configuration
      console.log(
        `  type "${config.type.displayName}": status=${evaluation.status} blocking=${config.isBlocking} enabled=${config.isEnabled} deleted=${config.isDeleted}, settings keys ${keysOf(config.settings)}, settings.displayName ${typeof config.settings.displayName === 'string' ? 'present' : 'absent'}, context keys ${keysOf(evaluation.context)}`,
      )
    }
    answers.o1 = `preview → ${withPreview.summary}; 7.1 → ${withoutPreview.summary}; ${evaluations.length} evaluation(s) (${tally(evaluations.map((e) => e.status))}); preflight ${evaluationsPreflight.status}`
  } catch (error) {
    console.log(`listPolicyEvaluations: ${describeError(error)}`)
    answers.o1 = `failed: ${describeError(error)}`
  }

  section('O2. Pull request statuses')
  try {
    const statuses = await listPullRequestStatuses(org, scope)
    const contexts = new Set(
      statuses.map((status) => `${status.context.genre}/${status.context.name}`),
    )
    console.log(
      `listPullRequestStatuses: ${statuses.length} status(es), ${contexts.size} distinct context(s), states ${tally(statuses.map((s) => s.state))}, with targetUrl ${statuses.filter((s) => s.targetUrl !== null).length}, with iterationId ${statuses.filter((s) => s.iterationId !== null).length}, with genre ${statuses.filter((s) => s.context.genre.length > 0).length}`,
    )
    const rawStatuses = await raw(`${prBase}/statuses?api-version=7.1`, valid, suppress)
    console.log(`  raw shape ${rawStatuses.shape}`)
    answers.o2 = `${statuses.length} status(es), ${contexts.size} context(s), states ${tally(statuses.map((s) => s.state))}`
  } catch (error) {
    console.log(`listPullRequestStatuses: ${describeError(error)}`)
    answers.o2 = `failed: ${describeError(error)}`
  }

  section('O3. Commits: paging header, CORS exposure, order')
  let newest: string | null = null
  try {
    const response = await fetch(`${prBase}/commits?$top=2&api-version=7.1`, {
      headers: { Accept: 'application/json', Authorization: valid, ...suppress, ...loopback },
      redirect: 'manual',
    })
    const token = response.headers.get('x-ms-continuationtoken')
    const exposed = response.headers.get('access-control-expose-headers') ?? ''
    await response.arrayBuffer()
    console.log(
      `raw GET commits ($top=2): HTTP ${response.status}, x-ms-continuationtoken ${token === null ? 'absent' : `present (length ${token.length})`}, access-control-allow-origin=${response.headers.get('access-control-allow-origin')}, expose-headers lists it: ${/x-ms-continuationtoken/i.test(exposed)}`,
    )
    const first = await listPullRequestCommits(org, { ...scope, top: 2 })
    newest = first.commits[0]?.commitId ?? null
    const dates = first.commits.map((commit) =>
      Date.parse(commit.committer?.date ?? commit.author?.date ?? ''),
    )
    const order =
      dates.length < 2 || dates.some(Number.isNaN)
        ? 'undetermined'
        : dates[0] !== undefined && dates[1] !== undefined && dates[0] >= dates[1]
          ? 'newest first'
          : 'oldest first'
    console.log(
      `listPullRequestCommits(top 2): ${first.commits.length} commit(s), next token ${first.continuationToken === null ? 'none' : 'present'}, order ${order}, truncated comments ${first.commits.filter((c) => c.commentTruncated).length}`,
    )
    let pages = 1
    let total = first.commits.length
    let token2 = first.continuationToken
    while (token2 !== null && pages < 10) {
      const page = await listPullRequestCommits(org, {
        ...scope,
        top: 2,
        continuationToken: token2,
      })
      pages++
      total += page.commits.length
      token2 = page.continuationToken
    }
    console.log(
      `  followed tokens: ${pages} page(s), ${total} commit(s)${token2 === null ? '' : ' (stopped at 10 pages)'}`,
    )
    answers.o3 = `header ${token === null ? 'absent' : 'present'}, exposed ${/x-ms-continuationtoken/i.test(exposed)}; ${pages} page(s) of 2 → ${total} commit(s); order ${order}`
  } catch (error) {
    console.log(`commits: ${describeError(error)}`)
    answers.o3 = `failed: ${describeError(error)}`
  }

  section('O4. Newest commit: parents and changes')
  if (newest === null) {
    answers.o4 = 'no commit to read'
  } else {
    try {
      const commit = await getCommit(org, { project: ref.project, repositoryId, commitId: newest })
      const rawChanges = await raw(
        `${repoBase}/commits/${newest}/changes?top=1000&api-version=7.1`,
        valid,
        suppress,
      )
      console.log(`raw GET commit changes: ${rawChanges.summary}`)
      const json = rawChanges.json
      const entries =
        typeof json === 'object' &&
        json !== null &&
        'changes' in json &&
        Array.isArray(json.changes)
          ? (json.changes as unknown[])
          : []
      const itemKeys = tally(
        entries.map((entry) =>
          keysOf(
            typeof entry === 'object' && entry !== null && 'item' in entry ? entry.item : null,
          ),
        ),
      )
      console.log(`  top-level keys ${topLevelKeys(json)}; item key sets ${itemKeys}`)
      const changes = await listCommitChanges(org, {
        project: ref.project,
        repositoryId,
        commitId: newest,
      })
      console.log(
        `getCommit: parents=${commit.parents.length}; listCommitChanges: ${originalObjectIdSummary(changes)}; changeTypes ${tally(changes.map((c) => c.changeType))}`,
      )
      answers.o4 = `parents ${commit.parents.length}; ${originalObjectIdSummary(changes)}`
    } catch (error) {
      console.log(`commit: ${describeError(error)}`)
      answers.o4 = `failed: ${describeError(error)}`
    }
  }

  section('O5. Linked work items')
  try {
    const refs = await listPullRequestWorkItems(org, scope)
    console.log(`listPullRequestWorkItems: ${refs.length} linked`)
    if (refs.length === 0) {
      answers.o5 = '0 linked; batch not exercised'
    } else {
      try {
        const items = await getWorkItems(org, { ids: refs.map((item) => item.id) })
        console.log(
          `getWorkItems: ${items.length} of ${refs.length} returned, types ${tally(items.map((i) => i.type))}, states ${tally(items.map((i) => i.state))}, with title ${items.filter((i) => i.title.length > 0).length}`,
        )
        answers.o5 = `${refs.length} linked, batch returned ${items.length}`
      } catch (error) {
        console.log(`getWorkItems: ${describeError(error)}`)
        answers.o5 = `${refs.length} linked, batch failed: ${describeError(error)}`
      }
    }
  } catch (error) {
    console.log(`listPullRequestWorkItems: ${describeError(error)}`)
    answers.o5 = `failed: ${describeError(error)}`
  }

  section('O6. Activity records (system threads): CodeReviewThreadType values')
  try {
    const threads = await listThreads(org, scope)
    const system = threads.filter((thread) => thread.comments[0]?.commentType === 'system')
    const pullRequestLevel = threads.filter(
      (thread) => thread.threadContext === null && thread.comments[0]?.commentType !== 'system',
    )
    console.log(
      `${threads.length} thread(s): ${system.length} system (${tally(system.map((t) => t.threadType ?? '(no type)'))}), ${pullRequestLevel.length} pull-request-level human`,
    )
    answers.o6 = `system thread types ${tally(system.map((t) => t.threadType ?? '(no type)'))}`
  } catch (error) {
    console.log(`listThreads: ${describeError(error)}`)
    answers.o6 = `failed: ${describeError(error)}`
  }
}

// --- Plan 006: the guarded write check (W0–W8) -------------------------------

async function writeSection(): Promise<void> {
  if (ref === null) return
  console.log('\nWRITE MODE: this run creates threads, comments and a vote on the pull request.')
  section('W0. Pull request, user, iteration, target file')
  let pr: Awaited<ReturnType<typeof getPullRequest>>
  let me: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    me = await getAuthenticatedUser(org)
  } catch (error) {
    console.log(`read failed: ${describeError(error)}`)
    answers.w0 = `read failed: ${describeError(error)}`
    return
  }
  const scope = {
    project: ref.project,
    repositoryId: pr.repository.id,
    pullRequestId: ref.pullRequestId,
  }
  const iterations = await listIterations(org, scope)
  const latest = iterations.at(-1)
  if (latest === undefined) {
    answers.w0 = 'no iterations: nothing to comment on'
    console.log(answers.w0)
    return
  }
  const N = latest.id
  const changes = await listIterationChanges(org, { ...scope, iterationId: N, compareTo: 0 })
  const wantedPath = process.env.AZDO_WRITE_PATH
  const files = changes.filter(
    (change) => change.objectId !== null && !/delete/.test(change.changeType),
  )
  const target =
    wantedPath !== undefined && wantedPath.length > 0
      ? files.find(
          (change) => change.path === (wantedPath.startsWith('/') ? wantedPath : `/${wantedPath}`),
        )
      : (files.find((change) => /edit/.test(change.changeType) && !/add/.test(change.changeType)) ??
        files.find((change) => /add/.test(change.changeType)))
  if (target === undefined || target.objectId === null) {
    answers.w0 =
      'no added or edited file to comment on (or AZDO_WRITE_PATH not in the pull request)'
    console.log(answers.w0)
    return
  }
  const edited = !/add/.test(target.changeType)
  const decoder = new TextDecoder()
  const linesOf = (bytes: ArrayBuffer) => decoder.decode(bytes).replace(/\r\n/g, '\n').split('\n')
  const newLines = linesOf((await getBlobBytes(org, { ...scope, objectId: target.objectId })).bytes)
  let oldLines: string[] | null = null
  if (edited) {
    try {
      oldLines =
        target.originalObjectId !== null
          ? linesOf(
              (await getBlobBytes(org, { ...scope, objectId: target.originalObjectId })).bytes,
            )
          : latest.commonCommit === null
            ? null
            : linesOf(
                (
                  await getItemBytesAtCommit(org, {
                    ...scope,
                    path: target.originalPath ?? target.path,
                    commitId: latest.commonCommit,
                  })
                ).bytes,
              )
    } catch (error) {
      console.log(`old version read failed (left-side thread skipped): ${describeError(error)}`)
    }
  }
  const requested = Number(process.env.AZDO_WRITE_LINE ?? '2')
  const pick = (lines: string[]) =>
    Math.max(1, Math.min(Number.isInteger(requested) ? requested : 2, lines.length))
  const rightLine = pick(newLines)
  console.log(
    `iteration N=${N}; file ${target.path} (${target.changeType}, changeTrackingId ${target.changeTrackingId}); right line ${rightLine} (length ${newLines[rightLine - 1]?.length ?? 0})`,
  )
  const pullRequestThreadContext = {
    changeTrackingId: target.changeTrackingId,
    iterationContext: { firstComparingIteration: N, secondComparingIteration: N },
  }
  const created: { label: string; id: number; sent: ThreadFileContext }[] = []
  const tag = 'azdiffs live write check'

  const create = async (key: string, label: string, span: LineSpan | null) => {
    const sent = fileThreadContext(target.path, span)
    try {
      const thread = await createThread(org, {
        ...scope,
        content: `${tag}: ${label} (safe to delete)`,
        threadContext: sent,
        pullRequestThreadContext,
      })
      created.push({ label, id: thread.id, sent })
      answers[key] =
        `thread ${thread.id}, sent ${contextPositions(sent)}, answer ${positions(thread)}, status ${thread.status}`
    } catch (error) {
      answers[key] = `failed: ${describeError(error)}`
    }
    console.log(`${label}: ${answers[key]}`)
  }

  section('W1. Right-side single-line thread')
  await create('w1', 'right line', {
    side: 'right',
    startLine: rightLine,
    endLine: rightLine,
    endLineLength: newLines[rightLine - 1]?.length ?? 0,
  })

  section('W2. Right-side range thread (3 lines)')
  const rangeEnd = Math.min(newLines.length, rightLine + 2)
  if (rangeEnd > rightLine) {
    await create('w2', 'right range', {
      side: 'right',
      startLine: rightLine,
      endLine: rangeEnd,
      endLineLength: newLines[rangeEnd - 1]?.length ?? 0,
    })
  } else {
    answers.w2 = 'skipped: the file has a single line'
    console.log(answers.w2)
  }

  section('W3. Left-side single-line thread')
  if (oldLines !== null && oldLines.length > 0) {
    const leftLine = pick(oldLines)
    await create('w3', 'left line', {
      side: 'left',
      startLine: leftLine,
      endLine: leftLine,
      endLineLength: oldLines[leftLine - 1]?.length ?? 0,
    })
  } else {
    answers.w3 = edited
      ? 'skipped: old version not readable'
      : 'skipped: added file has no old version'
    console.log(answers.w3)
  }

  section('W4. File thread')
  await create('w4', 'file', null)

  const first = created[0]
  section('W5. Reply, edit, delete (own comment)')
  if (first !== undefined) {
    try {
      const reply = await replyToThread(org, {
        ...scope,
        threadId: first.id,
        parentCommentId: 1,
        content: `${tag}: reply`,
      })
      const edit = await updateComment(org, {
        ...scope,
        threadId: first.id,
        commentId: reply.id,
        content: `${tag}: reply (edited)`,
      })
      await deleteComment(org, { ...scope, threadId: first.id, commentId: reply.id })
      const after = (await listThreads(org, { ...scope, iteration: N })).find(
        (thread) => thread.id === first.id,
      )
      const deleted = after?.comments.find((comment) => comment.id === reply.id)?.isDeleted
      answers.w5 = `reply ${reply.id} (type ${reply.commentType}, author is me: ${reply.author.id === me.id}); edit ok (content updated: ${edit.content.endsWith('(edited)')}); delete ok (read back isDeleted=${deleted})`
    } catch (error) {
      answers.w5 = `failed: ${describeError(error)}`
    }
  } else {
    answers.w5 = 'skipped: no thread was created'
  }
  console.log(answers.w5)

  section('W6. Status: fixed (integer 2 on the wire)')
  if (first !== undefined) {
    try {
      const answer = await setThreadStatus(org, { ...scope, threadId: first.id, status: 'fixed' })
      const readBack = (await listThreads(org, { ...scope, iteration: N })).find(
        (thread) => thread.id === first.id,
      )
      answers.w6 = `answer status ${answer.status}; read back ${readBack?.status ?? '(missing)'}`
    } catch (error) {
      answers.w6 = `failed: ${describeError(error)}`
    }
  } else {
    answers.w6 = 'skipped'
  }
  console.log(answers.w6)

  section('W7. Vote: approve, then restore the previous vote')
  if (pr.status !== 'active') {
    answers.w7 = `skipped: the pull request is ${pr.status}`
  } else {
    const previous = (pr.reviewers.find(
      (reviewer) => reviewer.id.toLowerCase() === me.id.toLowerCase(),
    )?.vote ?? 0) as Vote
    try {
      const approved = await setVote(org, { ...scope, reviewerId: me.id, vote: VOTES.approved })
      const seen = (
        await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
      ).reviewers.find((reviewer) => reviewer.id.toLowerCase() === me.id.toLowerCase())?.vote
      const restored = await setVote(org, { ...scope, reviewerId: me.id, vote: previous })
      answers.w7 = `previous ${previous}; set 10 → answer ${approved.vote}, read back ${seen}; restored → ${restored.vote}`
    } catch (error) {
      answers.w7 = `failed: ${describeError(error)}`
    }
  }
  console.log(answers.w7)

  section('W8. Read back every created thread ($iteration=N): positions and context')
  try {
    const threads = await listThreads(org, { ...scope, iteration: N })
    const lines: string[] = []
    for (const entry of created) {
      const thread = threads.find((candidate) => candidate.id === entry.id)
      if (thread === undefined) {
        lines.push(`${entry.label} thread ${entry.id}: not found`)
        continue
      }
      const same = contextPositions(entry.sent) === positions(thread)
      const context = thread.pullRequestThreadContext
      lines.push(
        `${entry.label} thread ${entry.id}: sent ${contextPositions(entry.sent)} read ${positions(thread)} ${same ? 'MATCH' : 'DIFFERENT'}; changeTrackingId ${context?.changeTrackingId ?? '-'}, iterationContext ${context?.iterationContext === null || context?.iterationContext === undefined ? '-' : `{ ${context.iterationContext.firstComparingIteration}, ${context.iterationContext.secondComparingIteration} }`}; status ${thread.status}`,
      )
    }
    for (const line of lines) console.log(line)
    answers.w8 = lines.join('; ')
  } catch (error) {
    answers.w8 = `failed: ${describeError(error)}`
    console.log(answers.w8)
  }
  console.log(
    `\nCompare in the Azure DevOps web UI (Files, All changes): ${created.map((entry) => `${entry.label} = thread ${entry.id}`).join(', ')}. Delete them there when done.`,
  )
}

function contextPositions(context: ThreadFileContext): string {
  const p = (position: ThreadPosition | null) =>
    position === null ? '-' : `${position.line}:${position.offset}`
  return `L ${p(context.leftFileStart)}..${p(context.leftFileEnd)} R ${p(context.rightFileStart)}..${p(context.rightFileEnd)}`
}

// --- Plan 008: completion (M0–M3 read-only; C0–C4 guarded) --------------------------

// Functions, not constants: the sections run from top-level awaits above this point.

/** The policy type id of "Require a merge strategy". */
function mergeStrategyPolicyTypeId(): string {
  return 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab'
}

function strategyFlags(settings: Readonly<Record<string, unknown>>): string {
  return ['allowNoFastForward', 'allowSquash', 'allowRebase', 'allowRebaseMerge', 'useSquashMerge']
    .map(
      (key) =>
        `${key}=${key in settings ? `${typeof settings[key]}:${String(settings[key])}` : 'absent'}`,
    )
    .join(' ')
}

async function mergeReadSection(): Promise<void> {
  if (ref === null) return
  section('M0. Completion fields of the pull request')
  let pr: Awaited<ReturnType<typeof getPullRequest>>
  try {
    pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
  } catch (error) {
    answers.m0 = `pull request read failed: ${describeError(error)}`
    console.log(answers.m0)
    return
  }
  const prUrl = `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/repositories/${pr.repository.id}/pullRequests/${ref.pullRequestId}`
  const rawPr = await raw(`${prUrl}?api-version=7.1`, valid, {
    'X-TFS-FedAuthRedirect': 'Suppress',
  })
  const rawJson = (rawPr.json ?? {}) as Record<string, unknown>
  console.log(
    `status=${pr.status} isDraft=${pr.isDraft} mergeStatus=${pr.mergeStatus} reviewers=${pr.reviewers.length} autoCompleteSetBy=${pr.autoCompleteSetBy === null ? 'not set' : 'set'} mergeFailureMessage=${pr.mergeFailureMessage === null ? 'absent' : 'present'} lastMergeSourceCommit=${pr.lastMergeSourceCommit === null ? 'absent' : 'present'}`,
  )
  console.log(
    `  raw keys: completionOptions ${keysOf(rawJson.completionOptions)}; autoCompleteSetBy ${keysOf(rawJson.autoCompleteSetBy)}; mergeOptions ${keysOf(rawJson.mergeOptions)}`,
  )
  answers.m0 = `status=${pr.status}, mergeStatus=${pr.mergeStatus}, autoCompleteSetBy ${pr.autoCompleteSetBy === null ? 'not set' : 'set'}, completionOptions keys ${keysOf(rawJson.completionOptions)}`

  section('M1. Merge-strategy policy settings keys in the evaluations')
  try {
    const evaluations = await listPolicyEvaluations(org, {
      project: ref.project,
      projectId: pr.repository.projectId,
      pullRequestId: ref.pullRequestId,
    })
    const strategy = evaluations.filter(
      (e) =>
        e.configuration.type.id.toLowerCase() === mergeStrategyPolicyTypeId() ||
        e.configuration.type.displayName.trim().toLowerCase() === 'require a merge strategy',
    )
    console.log(
      `policy types seen: ${tally(evaluations.map((e) => `${e.configuration.type.displayName} (${e.configuration.type.id})`))}`,
    )
    for (const evaluation of strategy) {
      console.log(
        `  merge strategy policy: status=${evaluation.status} enabled=${evaluation.configuration.isEnabled} blocking=${evaluation.configuration.isBlocking}, settings keys ${keysOf(evaluation.configuration.settings)}; ${strategyFlags(evaluation.configuration.settings)}`,
      )
    }
    answers.m1 =
      strategy.length === 0
        ? `no merge-strategy policy among ${evaluations.length} evaluation(s): the dialog offers all four types`
        : strategy.map((e) => `settings keys ${keysOf(e.configuration.settings)}`).join('; ')
  } catch (error) {
    answers.m1 = `failed: ${describeError(error)}`
    console.log(answers.m1)
  }

  section(
    'M2. Merge-strategy policy configurations for the target branch (git/policy/configurations)',
  )
  const configurations = await raw(
    `${orgBase}/${encodeURIComponent(ref.project)}/_apis/git/policy/configurations?repositoryId=${pr.repository.id}&refName=${encodeURIComponent(pr.targetRefName)}&policyType=${mergeStrategyPolicyTypeId()}&api-version=7.1`,
    valid,
    { 'X-TFS-FedAuthRedirect': 'Suppress' },
  )
  console.log(`raw GET policy configurations: ${configurations.summary}`)
  const items = (configurations.json as { value?: unknown[] } | undefined)?.value ?? []
  for (const item of items) {
    const config = item as {
      isEnabled?: boolean
      isDeleted?: boolean
      settings?: Record<string, unknown>
    }
    console.log(
      `  configuration: enabled=${config.isEnabled} deleted=${config.isDeleted}, settings keys ${keysOf(config.settings)}; ${strategyFlags(config.settings ?? {})}`,
    )
  }
  answers.m2 = `${configurations.summary}; ${items.length} merge-strategy configuration(s)${items.length === 0 ? '' : `: settings keys ${items.map((item) => keysOf((item as { settings?: unknown }).settings)).join(' | ')}`}`

  section('M3. CORS preflight for PATCH, and "created by me"')
  const preflight = await fetch(`${prUrl}?api-version=7.1`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://127.0.0.1:4747',
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type,x-tfs-fedauthredirect',
    },
  })
  console.log(
    `CORS preflight (PATCH pull request): ${preflight.status}, allow-origin=${preflight.headers.get('access-control-allow-origin')}, allow-methods=${preflight.headers.get('access-control-allow-methods')}`,
  )
  try {
    const me = await getAuthenticatedUser(org)
    const created = await listPullRequestsByCreator(org, me.id)
    const mine = toCreatedByMe(created.pullRequests, me.id)
    console.log(
      `listPullRequestsByCreator: scope=${created.scope}, ${created.pullRequests.length} listed, ${mine.length} in "Created by me"`,
    )
    answers.m3 = `preflight ${preflight.status} (${preflight.headers.get('access-control-allow-methods')}); created by me: scope=${created.scope}, ${mine.length}`
  } catch (error) {
    answers.m3 = `preflight ${preflight.status}; created-by-me failed: ${describeError(error)}`
    console.log(answers.m3)
  }
}

/** main, master, develop or release/*: never completed outside a scratch repository. */
// --- Plan 009: applying a suggestion (S0–S7) --------------------------------------

interface LiveTextFile {
  lines: string[]
  bom: boolean
  eol: '\n' | '\r\n'
  finalNewline: boolean
}

/** UTF-8 text with what is needed to write it back byte for byte; null for anything else. */
function decodeText(bytes: Uint8Array): LiveTextFile | null {
  if (bytes.includes(0)) return null
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bom ? bytes.subarray(3) : bytes,
    )
  } catch {
    return null
  }
  const crlf = text.match(/\r\n/g)?.length ?? 0
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf
  const finalNewline = text.endsWith('\n')
  const body = finalNewline ? text.replace(/\r?\n$/, '') : text
  return {
    lines: text.length === 0 ? [] : body.split(/\r?\n/),
    bom,
    eol: crlf > 0 && crlf >= lf ? '\r\n' : '\n',
    finalNewline,
  }
}

function encodeText(file: LiveTextFile): Uint8Array {
  const text =
    file.lines.length === 0
      ? ''
      : `${file.lines.join(file.eol)}${file.finalNewline ? file.eol : ''}`
  const encoded = new TextEncoder().encode(text)
  if (!file.bom) return encoded
  const out = new Uint8Array(encoded.length + 3)
  out.set([0xef, 0xbb, 0xbf], 0)
  out.set(encoded, 3)
  return out
}

/** Returns the exit code. The thread, the push and the status are each sent once. */
async function suggestSection(): Promise<number> {
  if (ref === null) return 2
  console.log(
    "\nSUGGESTION MODE: this run creates a thread and PUSHES ONE COMMIT to the pull request's source branch.",
  )
  section('S0. Target (nothing is sent before the guards pass)')
  let pr: Awaited<ReturnType<typeof getPullRequest>>
  let me: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    me = await getAuthenticatedUser(org)
  } catch (error) {
    answers.s0 = `read failed: ${describeError(error)}`
    console.log(answers.s0)
    return 1
  }
  const scope = {
    project: ref.project,
    repositoryId: pr.repository.id,
    pullRequestId: ref.pullRequestId,
  }
  const repository = { project: ref.project, repositoryId: pr.repository.id }
  const iterations = await listIterations(org, scope)
  const latest = iterations.at(-1)
  console.log(
    `Target: organization=${ref.organization} project=${ref.project} repository=${pr.repository.name} pull request=!${pr.pullRequestId} source=${pr.sourceBranch} → ${pr.targetBranch}; status=${pr.status} isDraft=${pr.isDraft}; viewer is author: ${pr.author.id.toLowerCase() === me.id.toLowerCase()}; iterations=${iterations.length}`,
  )
  const refusals: string[] = []
  if (pr.status !== 'active') refusals.push(`it is ${pr.status}, not active`)
  if (pr.isDraft) refusals.push('it is a draft')
  if (isProtectedBranch(pr.sourceBranch)) refusals.push(`its source branch is ${pr.sourceBranch}`)
  if (latest === undefined || latest.sourceCommit === null)
    refusals.push('no iteration source commit')
  if (refusals.length > 0 || latest === undefined || latest.sourceCommit === null) {
    answers.s0 = `REFUSED, nothing sent: ${refusals.join('; ')}`
    console.log(answers.s0)
    return 2
  }
  const N = latest.id
  const expectedHead = latest.sourceCommit
  const changes = await listIterationChanges(org, { ...scope, iterationId: N, compareTo: 0 })
  const wantedPath = process.env.AZDO_WRITE_PATH
  const files = changes.filter(
    (change) => change.objectId !== null && !/delete/.test(change.changeType),
  )
  const target =
    wantedPath !== undefined && wantedPath.length > 0
      ? files.find(
          (change) => change.path === (wantedPath.startsWith('/') ? wantedPath : `/${wantedPath}`),
        )
      : (files.find((change) => /edit/.test(change.changeType) && !/add/.test(change.changeType)) ??
        files.find((change) => /add/.test(change.changeType)))
  if (target === undefined) {
    answers.s0 =
      'REFUSED, nothing sent: no added or edited file (or AZDO_WRITE_PATH not in the pull request)'
    console.log(answers.s0)
    return 2
  }
  const head = await getBranchHead(org, { ...repository, branch: pr.sourceRefName })
  console.log(
    `head check: branch head ${head === null ? '(branch missing)' : head.slice(0, 8)}, latest iteration ${N} source ${expectedHead.slice(0, 8)} → ${head === expectedHead.toLowerCase() ? 'MATCH' : 'DIFFERENT'}`,
  )
  if (head === null || head !== expectedHead.toLowerCase()) {
    answers.s0 = 'REFUSED, nothing sent: the branch head is not the latest iteration commit'
    console.log(answers.s0)
    return 2
  }
  const before = new Uint8Array(
    (await getItemBytesAtCommit(org, { ...repository, path: target.path, commitId: head })).bytes,
  )
  const file = decodeText(before)
  if (file === null || file.lines.length === 0) {
    answers.s0 = 'REFUSED, nothing sent: the file is not UTF-8 text (or is empty)'
    console.log(answers.s0)
    return 2
  }
  const requested = Number(process.env.AZDO_WRITE_LINE ?? '2')
  const line = Math.max(1, Math.min(Number.isInteger(requested) ? requested : 2, file.lines.length))
  const original = file.lines[line - 1] ?? ''
  const marker = 'azdiffs live suggestion check (safe to revert)'
  const suggestion = [original, marker]
  console.log(
    `file ${target.path} (${target.changeType}, changeTrackingId ${target.changeTrackingId}), ${before.length} bytes, ${file.lines.length} lines, eol ${file.eol === '\r\n' ? 'CRLF' : 'LF'}, BOM ${file.bom}, final newline ${file.finalNewline}; right line ${line} (length ${original.length})`,
  )
  answers.s0 = `target ok: line ${line} of the first suitable file at head ${head.slice(0, 8)}`

  section('S1. Thread with a ```suggestion block on that right-side line')
  const sent = fileThreadContext(target.path, {
    side: 'right',
    startLine: line,
    endLine: line,
    endLineLength: original.length,
  })
  let threadId: number
  try {
    const fence = original.includes('```') || marker.includes('```') ? '````' : '```'
    const thread = await createThread(org, {
      ...scope,
      content: `azdiffs live suggestion check (safe to delete)\n\n${fence}suggestion\n${suggestion.join('\n')}\n${fence}`,
      threadContext: sent,
      pullRequestThreadContext: {
        changeTrackingId: target.changeTrackingId,
        iterationContext: { firstComparingIteration: N, secondComparingIteration: N },
      },
    })
    threadId = thread.id
    answers.s1 = `thread ${thread.id}, sent ${contextPositions(sent)}`
  } catch (error) {
    answers.s1 = `failed: ${describeError(error)}`
    console.log(answers.s1)
    return 1
  }
  console.log(answers.s1)

  section('S2. Read the thread back ($iteration=N)')
  try {
    const thread = (await listThreads(org, { ...scope, iteration: N })).find(
      (candidate) => candidate.id === threadId,
    )
    answers.s2 =
      thread === undefined
        ? 'not found'
        : `read ${positions(thread)} ${positions(thread) === contextPositions(sent) ? 'MATCH' : 'DIFFERENT'}`
  } catch (error) {
    answers.s2 = `failed: ${describeError(error)}`
  }
  console.log(answers.s2)

  section('S3. Head check and line check again, right before the push')
  const headNow = await getBranchHead(org, { ...repository, branch: pr.sourceRefName })
  const now = decodeText(
    new Uint8Array(
      (await getItemBytesAtCommit(org, { ...repository, path: target.path, commitId: head })).bytes,
    ),
  )
  const linesSame = now !== null && now.lines[line - 1] === original
  answers.s3 = `head ${headNow === head ? 'unchanged' : 'MOVED'}; line ${linesSame ? 'unchanged' : 'CHANGED'}`
  console.log(answers.s3)
  if (headNow !== head || !linesSame) {
    console.log('Nothing pushed.')
    return 2
  }

  section(`S4. One push (contentType ${PUSH_CONTENT_TYPE}, oldObjectId = head)`)
  const nextLines = [...file.lines.slice(0, line - 1), ...suggestion, ...file.lines.slice(line)]
  const after = encodeText({ ...file, lines: nextLines })
  let commitId: string
  try {
    const pushed = await pushFileEdit(org, {
      ...repository,
      branch: pr.sourceRefName,
      oldObjectId: head,
      path: target.path,
      contentBase64: Buffer.from(after).toString('base64'),
      message: `Apply suggestion from ${me.displayName}\n\nPull request #${pr.pullRequestId}, thread ${threadId} (azdiffs live check)`,
    })
    commitId = pushed.commitId
    answers.s4 = `push ${pushed.pushId ?? '?'} ok, new commit ${commitId}`
  } catch (error) {
    answers.s4 = `failed: ${describeError(error)}`
    console.log(answers.s4)
    return 1
  }
  console.log(answers.s4)

  section('S5. Verify: new head, changed lines, and every other byte')
  try {
    const newHead = await getBranchHead(org, { ...repository, branch: pr.sourceRefName })
    const readBack = new Uint8Array(
      (await getItemBytesAtCommit(org, { ...repository, path: target.path, commitId })).bytes,
    )
    const decoded = decodeText(readBack)
    const changedOk =
      decoded !== null &&
      decoded.lines[line - 1] === suggestion[0] &&
      decoded.lines[line] === suggestion[1]
    const bytesOk =
      readBack.length === after.length && readBack.every((value, index) => value === after[index])
    answers.s5 = `head ${newHead === commitId ? 'is the new commit' : `is ${newHead?.slice(0, 8) ?? 'missing'}`}; lines ${changedOk ? 'MATCH' : 'DIFFERENT'}; whole file ${bytesOk ? 'MATCH' : 'DIFFERENT'} (${readBack.length} bytes, expected ${after.length})`
  } catch (error) {
    answers.s5 = `failed: ${describeError(error)}`
  }
  console.log(answers.s5)

  section('S6. Resolve the thread (fixed)')
  try {
    const answer = await setThreadStatus(org, { ...scope, threadId, status: 'fixed' })
    answers.s6 = `status ${answer.status}`
  } catch (error) {
    answers.s6 = `failed: ${describeError(error)}`
  }
  console.log(answers.s6)

  section('S7. The same push with the now stale oldObjectId (must be refused)')
  try {
    await pushFileEdit(org, {
      ...repository,
      branch: pr.sourceRefName,
      oldObjectId: head,
      path: target.path,
      contentBase64: Buffer.from(after).toString('base64'),
      message: 'azdiffs live check: stale push (must be refused)',
    })
    answers.s7 = 'STOP: a push with a stale oldObjectId was ACCEPTED'
    console.log(answers.s7)
    return 1
  } catch (error) {
    answers.s7 = `refused as expected: ${describeError(error)}; recognised as stale: ${isStaleBranchError(error)}`
  }
  console.log(answers.s7)
  console.log(
    `\nCheck in the Azure DevOps web UI: thread ${threadId} (resolved) and commit ${commitId} on ${pr.sourceBranch}. Revert the commit and delete the thread when done.`,
  )
  return 0
}

function isProtectedBranch(branch: string): boolean {
  return /^(main|master|develop|release\/.*)$/i.test(branch)
}

function isScratchRepository(name: string): boolean {
  return /scratch|sandbox/i.test(name)
}

/** Returns the exit code. Every PATCH is sent once. */
async function completeSection(): Promise<number> {
  if (ref === null) return 2
  section('C0. Target (nothing is sent before the guard passes)')
  let pr: Awaited<ReturnType<typeof getPullRequest>>
  let me: Awaited<ReturnType<typeof getAuthenticatedUser>>
  try {
    pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    me = await getAuthenticatedUser(org)
  } catch (error) {
    answers.c0 = `read failed: ${describeError(error)}`
    console.log(answers.c0)
    return 1
  }
  console.log(
    `Target: organization=${ref.organization} project=${ref.project} repository=${pr.repository.name} pull request=!${pr.pullRequestId} ${pr.sourceBranch} → ${pr.targetBranch}; status=${pr.status} isDraft=${pr.isDraft} reviewers=${pr.reviewers.length} mergeStatus=${pr.mergeStatus}`,
  )
  const refusals: string[] = []
  if (pr.status !== 'active') refusals.push(`it is ${pr.status}, not active`)
  if (pr.isDraft) refusals.push('it is a draft')
  if (pr.reviewers.length > 1) refusals.push(`it has ${pr.reviewers.length} reviewers (at most 1)`)
  if (isProtectedBranch(pr.targetBranch) && !isScratchRepository(pr.repository.name)) {
    refusals.push(
      `it targets ${pr.targetBranch} in "${pr.repository.name}", whose name contains neither "scratch" nor "sandbox"`,
    )
  }
  if (pr.lastMergeSourceCommit === null) refusals.push('Azure DevOps reports no source commit')
  if (refusals.length > 0) {
    answers.c0 = `REFUSED, nothing sent: ${refusals.join('; ')}`
    console.log(answers.c0)
    return 2
  }
  const strategyEnv = process.env.AZDO_MERGE_STRATEGY ?? 'noFastForward'
  if (!isMergeStrategy(strategyEnv)) {
    answers.c0 = `REFUSED, nothing sent: AZDO_MERGE_STRATEGY=${strategyEnv} is not a merge strategy`
    console.log(answers.c0)
    return 2
  }
  const choices: CompletionChoices = {
    mergeStrategy: strategyEnv,
    deleteSourceBranch: false,
    transitionWorkItems: false,
    mergeCommitMessage: `Merged PR ${pr.pullRequestId}: azdiffs live completion check`,
  }
  const shownCommit = pr.lastMergeSourceCommit as string
  console.log(
    `Guard passed. Source commit shown: ${shownCommit.slice(0, 7)}; strategy ${choices.mergeStrategy}; the source branch is kept.`,
  )
  answers.c0 = `guard passed (repository "${pr.repository.name}", target ${pr.targetBranch}, ${pr.reviewers.length} reviewer(s))`
  const scope = {
    project: ref.project,
    repositoryId: pr.repository.id,
    pullRequestId: ref.pullRequestId,
  }
  const reread = () =>
    getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })

  section('C1. Completion with a stale lastMergeSourceCommit (must be refused)')
  const stale =
    pr.lastMergeTargetCommit !== null && pr.lastMergeTargetCommit !== shownCommit
      ? pr.lastMergeTargetCommit
      : null
  if (stale === null) {
    answers.c1 = 'NOT RUN: no other commit id to use as a stale one'
    console.log(answers.c1)
  } else {
    try {
      await completePullRequest(org, { ...scope, lastMergeSourceCommit: stale, options: choices })
      const after = await reread()
      answers.c1 = `STOP: the service ACCEPTED a stale lastMergeSourceCommit (status=${after.status} mergeStatus=${after.mergeStatus}). Shipping completion without that guard is an owner decision.`
      console.log(answers.c1)
      return 1
    } catch (error) {
      const after = await reread()
      answers.c1 = `refused as expected: ${describeError(error)}; afterwards status=${after.status} mergeStatus=${after.mergeStatus}`
      console.log(answers.c1)
      if (after.status !== 'active') return 1
    }
  }

  section('C2. Set auto-complete (current user)')
  try {
    const answer = await setAutoComplete(org, { ...scope, userId: me.id, options: choices })
    const after = await reread()
    const matches = after.autoCompleteSetBy?.id.toLowerCase() === me.id.toLowerCase()
    answers.c2 = `answer ${answer === null ? 'unreadable' : 'read'}; read back autoCompleteSetBy ${matches ? 'MATCH (current user)' : after.autoCompleteSetBy === null ? 'NOT SET' : 'DIFFERENT'}; completionOptions.mergeStrategy=${after.completionOptions?.mergeStrategy ?? 'absent'}; status=${after.status} mergeStatus=${after.mergeStatus}`
    console.log(answers.c2)
    if (after.status !== 'active' || after.mergeStatus === 'queued') {
      answers.c3 = 'NOT RUN: auto-complete started completing at once (nothing was blocking)'
      console.log(answers.c3)
      return pollCompletion('c4')
    }
  } catch (error) {
    answers.c2 = `failed: ${describeError(error)}`
    console.log(answers.c2)
  }

  section('C3. Cancel auto-complete (empty GUID)')
  try {
    await cancelAutoComplete(org, scope)
    const after = await reread()
    answers.c3 = `read back autoCompleteSetBy ${after.autoCompleteSetBy === null ? `cleared (sent ${EMPTY_IDENTITY_ID})` : 'STILL SET'}`
    console.log(answers.c3)
  } catch (error) {
    answers.c3 = `failed: ${describeError(error)}`
    console.log(answers.c3)
  }

  section('C4. Complete with the source commit shown in C0, then poll')
  try {
    const answer = await completePullRequest(org, {
      ...scope,
      lastMergeSourceCommit: shownCommit,
      options: choices,
    })
    console.log(
      `PATCH accepted; answer status=${answer?.status ?? 'unreadable'} mergeStatus=${answer?.mergeStatus ?? 'unreadable'}`,
    )
  } catch (error) {
    answers.c4 = `refused: ${describeError(error)}`
    console.log(answers.c4)
    return 1
  }
  return pollCompletion('c4')
}

async function pollCompletion(key: string): Promise<number> {
  if (ref === null) return 2
  const pollMs = 3_000
  const limitMs = 120_000
  const started = Date.now()
  while (Date.now() - started < limitMs) {
    await new Promise((resolve) => setTimeout(resolve, pollMs))
    const pr = await getPullRequest(org, { project: ref.project, pullRequestId: ref.pullRequestId })
    if (pr.status === 'completed') {
      answers[key] =
        `completed after ~${Math.round((Date.now() - started) / 1000)} s (lastMergeCommit ${pr.lastMergeCommit === null ? 'absent' : 'present'})`
      console.log(answers[key])
      return 0
    }
    if (['conflicts', 'failure', 'rejectedByPolicy'].includes(pr.mergeStatus)) {
      answers[key] =
        `not completed: mergeStatus=${pr.mergeStatus}, failure message ${pr.mergeFailureMessage === null ? 'absent' : 'present'}`
      console.log(answers[key])
      return 1
    }
  }
  answers[key] = 'still completing after 2 minutes (check in Azure DevOps)'
  console.log(answers[key])
  return 1
}
