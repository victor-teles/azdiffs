// Demo recording only: answers the CLI's Azure DevOps calls with made-up pull requests.
const USER = '00000000-0000-4000-8000-00000000a11c'
const day = 86_400_000
const ago = (days) => new Date(Date.now() - days * day).toISOString()
const person = (n, displayName) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, displayName })
const item = (id, title, repository, author, created, extra = {}) => ({
  pullRequestId: id, title, description: '', status: 'active', isDraft: false,
  createdBy: author, creationDate: created,
  sourceRefName: 'refs/heads/feature/x', targetRefName: 'refs/heads/main', mergeStatus: 'succeeded',
  reviewers: [{ id: USER, displayName: 'Li Wei', vote: 0, hasDeclined: false, isRequired: true }],
  repository: { id: `repo-${repository}`, name: repository, project: { id: 'project-Payments', name: 'Payments' } },
  ...extra,
})
const LIST = [
  item(1234, 'Add retry with backoff to the HTTP client', 'payments-api', person('e1', 'Ana Souza'), ago(2)),
  item(1229, 'Batch tenant event processing', 'payments-api', person('e2', 'João Lima'), ago(4), { isDraft: true }),
  item(88, 'Upgrade the router', 'web-portal', person('e3', 'Maya Chen'), ago(7), {
    reviewers: [{ id: USER, displayName: 'Li Wei', vote: 10, hasDeclined: false, isRequired: true }],
  }),
  item(1241, 'Cache exchange rates for 60 seconds', 'payments-api', person('e4', 'Tom Becker'), ago(1)),
]
const CONNECTION = { authenticatedUser: { id: USER, descriptor: 'x;demo\\li.wei@example.test', subjectDescriptor: 'aad.demo', providerDisplayName: 'Li Wei', isActive: true, properties: { Account: { $type: 'System.String', $value: 'li.wei@example.test' } }, resourceVersion: 2, metaTypeId: 0 }, instanceId: '00000000-0000-4000-8000-0000000001a5', deploymentId: '00000000-0000-4000-8000-0000000001a6', deploymentType: 'hosted' }
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== 'dev.azure.com') return realFetch(input, init)
  const json = { 'content-type': 'application/json; charset=utf-8' }
  if (process.env.DEMO_LOG) (await import('node:fs')).appendFileSync(process.env.DEMO_LOG, url.pathname + url.search + '\n')
  if (url.pathname.endsWith('/_apis/connectionData')) return new Response(JSON.stringify(CONNECTION), { headers: json })
  if (url.pathname.endsWith('/_apis/git/pullrequests')) {
    const skip = Number(url.searchParams.get('$skip') ?? 0)
    return new Response(JSON.stringify({ count: skip ? 0 : LIST.length, value: skip ? [] : LIST }), { headers: json })
  }
  return new Response(JSON.stringify({ message: 'demo: not mocked' }), { status: 404, headers: json })
}
