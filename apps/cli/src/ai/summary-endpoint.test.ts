import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { request as httpRequest } from 'node:http'
import { type RunningServer, startServer } from '../server.ts'
import { GUIDE_SCHEMA } from './prompt.ts'
import { type AnswerOptions, GUIDE_TIMEOUT_MS, type SummaryOutcome } from './run-tool.ts'
import { createAiRoutes, MAX_PATCH_BYTES } from './summary-endpoint.ts'
import type { DetectedTool } from './tools.ts'

const KEY = 'fake-launch-key-for-ai-summary-tests-00000'
const CLAUDE: DetectedTool = {
  id: 'claude',
  name: 'Claude Code',
  provider: 'Anthropic',
  executable: '/fake/bin/claude',
}

interface Raw {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

function summaryBody(extra: Record<string, unknown> = {}) {
  return {
    tool: 'claude',
    pullRequest: {
      organization: 'Fixture-Org',
      project: 'Fixture Project',
      repository: 'fixture-repo',
      pullRequestId: 7,
    },
    iterationId: 2,
    sourceCommit: '1'.repeat(40),
    title: 'Add retry',
    description: 'Retries twice.',
    targetBranch: 'main',
    sourceBranch: 'feature/retry',
    patch: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n',
    includedFiles: 1,
    skipped: [{ path: 'bun.lock', reason: 'generated' }],
    ...extra,
  }
}

describe('AI routes', () => {
  let running: RunningServer
  let prompts: string[] = []
  let answers: Array<AnswerOptions | undefined> = []
  let next: (signal: AbortSignal) => Promise<SummaryOutcome>
  let tools: DetectedTool[] = [CLAUDE]
  let now = Date.parse('2026-11-28T10:00:00Z')

  beforeAll(async () => {
    running = await startServer(
      {
        version: '0.0.0',
        webRoot: null,
        apiRoutes: createAiRoutes({
          launchKey: KEY,
          detectTools: async () => tools,
          summarize: async (_tool, prompt, signal, answer) => {
            prompts.push(prompt)
            answers.push(answer)
            signal.addEventListener('abort', () => prompts.push('aborted'))
            return next(signal)
          },
          now: () => now,
        }),
      },
      0,
    )
  })
  afterAll(() => running.close())
  beforeEach(() => {
    prompts = []
    answers = []
    tools = [CLAUDE]
    next = async () => ({ kind: 'ok', text: '**In short:** fine.' })
  })

  function post(
    path: string,
    body: unknown,
    headers: Record<string, string> = { 'x-azdiffs-key': KEY },
    method = 'POST',
  ): Promise<Raw> {
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: running.port,
          method,
          path,
          headers: {
            host: `127.0.0.1:${running.port}`,
            'content-type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk: string) => {
            text += chunk
          })
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }),
          )
        },
      )
      req.on('error', reject)
      req.end(typeof body === 'string' ? body : JSON.stringify(body))
    })
  }

  const json = (raw: Raw): unknown => JSON.parse(raw.body)

  test('both routes refuse with an empty 403 when the guard fails', async () => {
    const port = running.port
    const cases: Array<[Record<string, string>, string?]> = [
      [{}],
      [{ 'x-azdiffs-key': 'wrong' }],
      [{ 'x-azdiffs-key': KEY, origin: 'http://evil.example' }],
      [{ 'x-azdiffs-key': KEY, origin: `http://127.0.0.1:${port + 1}` }],
      [{ 'x-azdiffs-key': KEY, 'sec-fetch-site': 'cross-site' }],
      [{ 'x-azdiffs-key': KEY, host: `evil.example:${port}` }],
      [{ 'x-azdiffs-key': KEY }, 'PUT'],
    ]
    for (const path of ['/api/ai/tools', '/api/ai/summary']) {
      for (const [headers, method] of cases) {
        const response = await post(path, summaryBody(), headers, method)
        expect(response.status).toBe(403)
        expect(response.body).toBe('')
        expect(response.headers['access-control-allow-origin']).toBeUndefined()
      }
    }
    expect(prompts).toEqual([])
  })

  test('/api/ai/tools lists the detected tools without their paths', async () => {
    const response = await post(
      '/api/ai/tools',
      {},
      {
        'x-azdiffs-key': KEY,
        origin: `http://127.0.0.1:${running.port}`,
        'sec-fetch-site': 'same-origin',
      },
    )
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(json(response)).toEqual({
      tools: [
        {
          id: 'claude',
          name: 'Claude Code',
          provider: 'Anthropic',
          models: [
            { id: 'opus', name: 'Opus' },
            { id: 'sonnet', name: 'Sonnet' },
            { id: 'haiku', name: 'Haiku' },
          ],
        },
      ],
    })
    tools = []
    expect(json(await post('/api/ai/tools', {}))).toEqual({ tools: [] })
  })

  test('a summary runs, is cached per update, and Regenerate runs again', async () => {
    const body = summaryBody({ sourceCommit: 'a'.repeat(40) })
    const first = await post('/api/ai/summary', body)
    expect(first.status).toBe(200)
    expect(first.headers['cache-control']).toBe('no-store')
    expect(json(first)).toEqual({
      summary: '**In short:** fine.',
      tool: 'claude',
      model: null,
      generatedAt: '2026-11-28T10:00:00.000Z',
      iterationId: 2,
      sourceCommit: 'a'.repeat(40),
      language: 'en',
      coverage: {
        included: 1,
        total: 2,
        skipped: { generated: 1, binary: 0, 'too-large': 0, 'over-budget': 0, unavailable: 0 },
      },
    })
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Repository: Fixture-Org/Fixture Project/fixture-repo')
    expect(prompts[0]).toContain('- bun.lock: generated')

    // The same update again, organization spelled differently: from the cache.
    const again = await post('/api/ai/summary', {
      ...body,
      pullRequest: { ...body.pullRequest, organization: 'fixture-org' },
    })
    expect(json(again)).toEqual(json(first))
    expect(prompts).toHaveLength(1)

    now += 60_000
    next = async () => ({ kind: 'ok', text: 'Second.' })
    const regenerated = await post('/api/ai/summary', { ...body, regenerate: true })
    expect(json(regenerated)).toMatchObject({
      summary: 'Second.',
      generatedAt: '2026-11-28T10:01:00.000Z',
    })
    expect(prompts).toHaveLength(2)
  })

  test('cachedOnly never runs a tool: a miss, this update, or the newest earlier one', async () => {
    const pullRequest = { ...summaryBody().pullRequest, pullRequestId: 99 }
    const lookup = (iterationId: number) =>
      post('/api/ai/summary', {
        ...summaryBody({ pullRequest, iterationId, sourceCommit: `${iterationId}`.repeat(40) }),
        title: '',
        description: '',
        patch: '',
        includedFiles: 0,
        skipped: [],
        cachedOnly: true,
      })
    const miss = await lookup(3)
    expect(miss.status).toBe(200)
    expect(json(miss)).toEqual({ summary: null })
    expect(prompts).toEqual([])

    await post(
      '/api/ai/summary',
      summaryBody({ pullRequest, iterationId: 2, sourceCommit: '2'.repeat(40) }),
    )
    expect(prompts).toHaveLength(1)
    // Update 3 has none yet: the page gets update 2's and says it is stale.
    expect(json(await lookup(3))).toMatchObject({ iterationId: 2, summary: '**In short:** fine.' })
    expect(json(await lookup(2))).toMatchObject({ iterationId: 2 })
    expect(json(await lookup(1))).toEqual({ summary: null })
    expect(prompts).toHaveLength(1)
  })

  test('the summary is written and cached in the language the page asks for', async () => {
    const body = summaryBody({ sourceCommit: 'b'.repeat(40), language: 'pt-BR' })
    const portuguese = await post('/api/ai/summary', body)
    expect(portuguese.status).toBe(200)
    expect(json(portuguese)).toMatchObject({ language: 'pt-BR' })
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Brazilian Portuguese (pt-BR)')
    expect(prompts[0]).toContain('### O que mudou')

    // Another language is another summary: not served from the pt-BR one.
    const spanishLookup = await post('/api/ai/summary', {
      ...body,
      language: 'es',
      cachedOnly: true,
    })
    expect(json(spanishLookup)).toEqual({ summary: null })
    await post('/api/ai/summary', { ...body, language: 'es' })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('### Qué cambió')

    // The same language again: from the cache.
    expect(json(await post('/api/ai/summary', body))).toEqual(json(portuguese))
    expect(prompts).toHaveLength(2)
  })

  test('invalid requests are 400; an unknown or missing tool is 404', async () => {
    for (const body of [
      'not json',
      '[]',
      { ...summaryBody(), tool: 3 },
      { ...summaryBody(), iterationId: 0 },
      { ...summaryBody(), sourceCommit: 'nothex' },
      { ...summaryBody(), pullRequest: { organization: 'x' } },
      { ...summaryBody(), skipped: [{ path: 'a', reason: 'because' }] },
      { ...summaryBody(), regenerate: 'yes' },
      { ...summaryBody(), patch: '' },
      { ...summaryBody(), language: 'fr' },
      { ...summaryBody(), language: 'pt' },
      { ...summaryBody(), model: 3 },
      { ...summaryBody(), model: '' },
      { ...summaryBody(), model: 'claude-opus-5-6' },
      { ...summaryBody(), model: '--tools' },
      { ...summaryBody(), mode: 'map' },
      { ...summaryBody(), mode: 'summary' },
      { ...summaryBody(), mode: null },
      { ...summaryBody(), mode: 'guide', cachedOnly: true },
      { ...summaryBody(), mode: 'guide', patch: '' },
    ]) {
      const response = await post('/api/ai/summary', body)
      expect(response.status).toBe(400)
      expect(json(response)).toEqual({ error: 'invalid-request' })
    }
    expect(
      (
        await post('/api/ai/summary', summaryBody(), {
          'x-azdiffs-key': KEY,
          'content-type': 'text/plain',
        })
      ).status,
    ).toBe(400)
    const unknown = await post('/api/ai/summary', { ...summaryBody(), tool: 'gemini' })
    expect(unknown.status).toBe(404)
    expect(json(unknown)).toEqual({ error: 'tool-missing' })
    tools = []
    expect((await post('/api/ai/summary', summaryBody())).status).toBe(404)
    expect(prompts).toEqual([])
  })

  test('a body over 1 MiB or a diff over the budget is 413', async () => {
    const huge = await post('/api/ai/summary', {
      ...summaryBody(),
      description: 'x'.repeat(1024 * 1024),
    })
    expect(huge.status).toBe(413)
    expect(json(huge)).toEqual({ error: 'too-large' })
    const patch = await post('/api/ai/summary', {
      ...summaryBody(),
      patch: 'y'.repeat(MAX_PATCH_BYTES + 1),
    })
    expect(patch.status).toBe(413)
    expect(prompts).toEqual([])
  })

  test('a second run while one is in flight is 429', async () => {
    let release: (outcome: SummaryOutcome) => void = () => {}
    next = () => new Promise((resolve) => (release = resolve))
    const first = post(
      '/api/ai/summary',
      summaryBody({ iterationId: 5, sourceCommit: '5'.repeat(40) }),
    )
    while (prompts.length === 0) await Bun.sleep(5)
    const busy = await post(
      '/api/ai/summary',
      summaryBody({ iterationId: 6, sourceCommit: '6'.repeat(40) }),
    )
    expect(busy.status).toBe(429)
    expect(json(busy)).toEqual({ error: 'busy' })
    release({ kind: 'ok', text: 'Done.' })
    expect((await first).status).toBe(200)
  })

  test('a guide has its own answer and never reads or writes the summary cache', async () => {
    const pullRequest = { ...summaryBody().pullRequest, pullRequestId: 98 }
    const body = summaryBody({ pullRequest, iterationId: 8, sourceCommit: '8'.repeat(40) })
    const guide = { ...body, mode: 'guide' }
    const lookup = () => post('/api/ai/summary', { ...body, cachedOnly: true })

    next = async () => ({ kind: 'ok', text: '{"groups":[]}' })
    const first = await post('/api/ai/summary', guide)
    expect(first.status).toBe(200)
    expect(first.headers['cache-control']).toBe('no-store')
    expect(json(first)).toEqual({
      guide: '{"groups":[]}',
      tool: 'claude',
      model: null,
      generatedAt: new Date(now).toISOString(),
      iterationId: 8,
      sourceCommit: '8'.repeat(40),
      language: 'en',
    })
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Answer with one JSON value in exactly this shape')
    expect(answers).toEqual([{ schema: GUIDE_SCHEMA, timeoutMs: GUIDE_TIMEOUT_MS }])
    // The guide is not this update's summary...
    expect(json(await lookup())).toEqual({ summary: null })

    // ...asking again runs again...
    await post('/api/ai/summary', guide)
    expect(prompts).toHaveLength(2)

    // ...and a cached summary is not a guide.
    next = async () => ({ kind: 'ok', text: 'A summary.' })
    await post('/api/ai/summary', body)
    expect(prompts).toHaveLength(3)
    expect(prompts[2]).toContain('### What changed')
    expect(answers[2]).toEqual({})
    next = async () => ({ kind: 'ok', text: '{"groups":[1]}' })
    expect(json(await post('/api/ai/summary', guide))).toMatchObject({ guide: '{"groups":[1]}' })
    expect(prompts).toHaveLength(4)
    expect(json(await lookup())).toMatchObject({ summary: 'A summary.' })
  })

  test('the chosen model reaches the tool, and the answer says which one wrote it', async () => {
    const body = summaryBody({ iterationId: 60, sourceCommit: '6'.repeat(40), mode: 'guide' })
    const chosen = await post('/api/ai/summary', { ...body, model: 'sonnet' })
    expect(answers[0]).toMatchObject({ model: 'sonnet', schema: GUIDE_SCHEMA })
    expect(json(chosen)).toMatchObject({ model: 'Sonnet' })

    // What the tool reports is more exact than the name that was picked.
    next = async () => ({ kind: 'ok', text: '{}', model: 'Sonnet 5.6' })
    const reported = await post('/api/ai/summary', { ...body, model: 'sonnet' })
    expect(json(reported)).toMatchObject({ model: 'Sonnet 5.6' })

    await post('/api/ai/summary', { ...body, model: null })
    expect(answers[2]).not.toHaveProperty('model')

    // A tool without a list takes only its default.
    tools = [{ ...CLAUDE, id: 'copilot' }]
    const refused = await post('/api/ai/summary', { ...body, tool: 'copilot', model: 'sonnet' })
    expect(refused.status).toBe(400)
    expect(prompts).toHaveLength(3)
  })

  test('a guide and a summary share the run lock, in both directions', async () => {
    const summary = summaryBody({ iterationId: 50, sourceCommit: '5'.repeat(40) })
    const guide = { ...summary, mode: 'guide' }
    for (const [running, refused] of [
      [guide, summary],
      [{ ...summary, regenerate: true }, guide],
    ] as const) {
      prompts = []
      let release: (outcome: SummaryOutcome) => void = () => {}
      next = () => new Promise((resolve) => (release = resolve))
      const first = post('/api/ai/summary', running)
      while (prompts.length === 0) await Bun.sleep(5)
      const busy = await post('/api/ai/summary', refused)
      expect(busy.status).toBe(429)
      expect(json(busy)).toEqual({ error: 'busy' })
      release({ kind: 'ok', text: 'Done.' })
      expect((await first).status).toBe(200)
      expect(prompts).toHaveLength(1)
    }
  })

  test('tool failures map to statuses', async () => {
    const cases: Array<[SummaryOutcome, number, string]> = [
      [{ kind: 'error', error: 'failed' }, 502, 'failed'],
      [{ kind: 'error', error: 'not-signed-in' }, 502, 'not-signed-in'],
      [{ kind: 'error', error: 'timeout' }, 504, 'timeout'],
      [{ kind: 'error', error: 'tool-missing' }, 404, 'tool-missing'],
    ]
    let iteration = 10
    for (const [outcome, status, error] of cases) {
      next = async () => outcome
      iteration++
      const response = await post(
        '/api/ai/summary',
        summaryBody({ iterationId: iteration, sourceCommit: 'b'.repeat(40) }),
      )
      expect(response.status).toBe(status)
      expect(json(response)).toEqual({ error })
    }
  })

  test('the page going away aborts the run', async () => {
    let started = false
    next = (signal) => {
      started = true
      return new Promise((resolve) =>
        signal.addEventListener('abort', () => resolve({ kind: 'error', error: 'aborted' })),
      )
    }
    const req = httpRequest({
      host: '127.0.0.1',
      port: running.port,
      method: 'POST',
      path: '/api/ai/summary',
      headers: {
        host: `127.0.0.1:${running.port}`,
        'content-type': 'application/json',
        'x-azdiffs-key': KEY,
      },
    })
    req.on('error', () => {})
    req.end(JSON.stringify(summaryBody({ iterationId: 40, sourceCommit: 'c'.repeat(40) })))
    while (!started) await Bun.sleep(5)
    req.destroy()
    while (!prompts.includes('aborted')) await Bun.sleep(5)
    expect(prompts.at(-1)).toBe('aborted')
    // The server is free for the next run.
    next = async () => ({ kind: 'ok', text: 'After.' })
    expect((await post('/api/ai/summary', summaryBody({ iterationId: 41 }))).status).toBe(200)
  })
})
