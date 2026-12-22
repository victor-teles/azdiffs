import { afterEach, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  childEnvironment,
  cleanOutput,
  createSummarizer,
  GUIDE_TIMEOUT_MS,
  MAX_ANSWER_BYTES,
  runToolProcess,
} from './run-tool.ts'
import { AI_ADAPTERS, type DetectedTool } from './tools.ts'

// A fake tool: records what it was given (argv, cwd and its contents, AZDIFFS_* names,
// stdin, pid) to FAKE_RECORD, then behaves as FAKE_MODE says.
const FAKE_TOOL = `#!${process.execPath}
const fs = require('node:fs')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  fs.writeFileSync(process.env.FAKE_RECORD, JSON.stringify({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    cwdEntries: fs.readdirSync(process.cwd()),
    azdiffsNames: Object.keys(process.env).filter((name) => /^AZDIFFS_/i.test(name)),
    path: process.env.PATH,
    safeMode: process.env.CLAUDE_CODE_SAFE_MODE ?? null,
    stdin: input,
    pid: process.pid,
  }))
  switch (process.env.FAKE_MODE) {
    case 'echo':
      process.stdout.write('\\u001b[1m**In short:**\\u001b[0m it works.\\r\\n')
      break
    case 'big':
      process.stdout.write('x'.repeat(100 * 1024))
      break
    case 'schema':
      process.stdout.write(JSON.stringify({
        result: 'done',
        structured_output: { groups: [] },
        modelUsage: {
          'claude-haiku-5-5-20260901': { outputTokens: 12 },
          'claude-opus-5-6': { outputTokens: 900 },
        },
      }))
      break
    case 'declined':
      process.stdout.write(JSON.stringify({ result: 'I cannot answer that.' }))
      break
    case 'empty':
      break
    case 'sleep':
      setTimeout(() => process.stdout.write('late'), 30000)
      break
    case 'login':
      process.stderr.write('Invalid API key · Please run /login\\n')
      process.exit(1)
      break
    case 'file':
      fs.writeFileSync(process.argv[process.argv.indexOf('-o') + 1], 'From the file.')
      break
    default:
      process.stderr.write('\\u001b[31mboom\\u001b[0m ' + 'e'.repeat(1000))
      process.exit(3)
  }
})
`

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup(mode: string) {
  const dir = mkdtempSync(join(tmpdir(), 'azdiffs-run-tool-test-'))
  dirs.push(dir)
  const executable = join(dir, 'fake-tool')
  writeFileSync(executable, FAKE_TOOL)
  chmodSync(executable, 0o755)
  const record = join(dir, 'record.json')
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    FAKE_RECORD: record,
    FAKE_MODE: mode,
    AZDIFFS_PAT: 'fake-pat-must-not-reach-the-tool',
    azdiffs_tenant: 'fake-tenant',
  }
  const read = () =>
    JSON.parse(readFileSync(record, 'utf8')) as {
      argv: string[]
      cwd: string
      safeMode: string | null
      cwdEntries: string[]
      azdiffsNames: string[]
      stdin: string
      pid: number
    }
  return { executable, env, read }
}

function tool(id: DetectedTool['id'], executable: string): DetectedTool {
  const adapter = AI_ADAPTERS.find((candidate) => candidate.id === id)
  if (adapter === undefined) throw new Error('no adapter')
  return { id, name: adapter.name, provider: adapter.provider, executable }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('createSummarizer', () => {
  test('stdin carries the prompt; argv is the fixed list; no AZDIFFS_* env; an empty cwd that is removed', async () => {
    const fake = setup('echo')
    const logs: string[] = []
    const summarize = createSummarizer({ env: fake.env, log: (line) => logs.push(line) })
    const prompt = 'Summarize this <pull_request>diff</pull_request> ✦'
    const outcome = await summarize(
      tool('claude', fake.executable),
      prompt,
      new AbortController().signal,
    )

    expect(outcome).toEqual({ kind: 'ok', text: '**In short:** it works.' })
    const seen = fake.read()
    expect(seen.stdin).toBe(prompt)
    expect(seen.argv).toEqual([
      '-p',
      '--output-format',
      'text',
      '--tools',
      '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
    ])
    expect(seen.argv.join(' ')).not.toContain('Summarize')
    expect(seen.azdiffsNames).toEqual([])
    expect(seen.safeMode).toBe('1')
    expect(seen.cwdEntries).toEqual([])
    expect(seen.cwd).not.toBe(process.cwd())
    expect(existsSync(seen.cwd)).toBe(false)
    expect(logs).toEqual([])
  })

  test('with a schema, Claude Code enforces it and the answer comes from its envelope', async () => {
    for (const [mode, answer] of [
      // The model that wrote most of it, not the one that did a side task.
      ['schema', { text: '{"groups":[]}', model: 'Opus 5.6' }],
      ['declined', { text: 'I cannot answer that.' }],
    ] as const) {
      const fake = setup(mode)
      const summarize = createSummarizer({ env: fake.env, log: () => {} })
      const claude = tool('claude', fake.executable)
      const outcome = await summarize(claude, 'p', new AbortController().signal, {
        schema: '{"type":"object"}',
      })
      expect(outcome).toEqual({ kind: 'ok', ...answer })
      const { argv } = fake.read()
      expect(argv.slice(-2)).toEqual(['--json-schema', '{"type":"object"}'])
      expect(argv[argv.indexOf('--output-format') + 1]).toBe('json')
      expect(argv[argv.indexOf('--tools') + 1]).toBe('')
    }
  })

  test('a chosen model is added to the fixed arguments', async () => {
    const fake = setup('schema')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    await summarize(tool('claude', fake.executable), 'p', new AbortController().signal, {
      schema: '{}',
      model: 'sonnet',
    })
    expect(fake.read().argv.slice(-4)).toEqual(['--json-schema', '{}', '--model', 'sonnet'])
  })

  test('a tool that cannot enforce a schema runs with its usual arguments', async () => {
    const fake = setup('echo')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    const copilot = tool('copilot', fake.executable)
    const outcome = await summarize(copilot, 'p', new AbortController().signal, {
      schema: '{"type":"object"}',
    })
    expect(outcome).toEqual({ kind: 'ok', text: '**In short:** it works.' })
    expect(fake.read().argv.join(' ')).not.toContain('schema')
  })

  test('a file-answer adapter is read from its answer file', async () => {
    const fake = setup('file')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    const outcome = await summarize(
      tool('codex', fake.executable),
      'p',
      new AbortController().signal,
    )
    expect(outcome).toEqual({ kind: 'ok', text: 'From the file.' })
    expect(fake.read().safeMode).toBeNull()
    expect(fake.read().cwdEntries).toEqual([])
  })

  test('an answer over 64 KB is cut', async () => {
    const fake = setup('big')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    const outcome = await summarize(
      tool('claude', fake.executable),
      'p',
      new AbortController().signal,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.text).toHaveLength(MAX_ANSWER_BYTES)
  })

  test('an empty answer is a failure', async () => {
    const fake = setup('empty')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    expect(
      await summarize(tool('claude', fake.executable), 'p', new AbortController().signal),
    ).toEqual({ kind: 'error', error: 'failed' })
  })

  test('a run stops after 3 minutes, or after the time its answer needs', async () => {
    const limits: number[] = []
    const summarize = createSummarizer({
      env: {},
      log: () => {},
      run: async ({ timeoutMs }) => {
        limits.push(timeoutMs)
        return { kind: 'timeout' }
      },
    })
    const claude = tool('claude', '/fake')
    await summarize(claude, 'p', new AbortController().signal)
    await summarize(claude, 'p', new AbortController().signal, { timeoutMs: GUIDE_TIMEOUT_MS })
    expect(limits).toEqual([180_000, 300_000])
  })

  test('a timeout kills the tool', async () => {
    const fake = setup('sleep')
    const summarize = createSummarizer({ env: fake.env, log: () => {}, timeoutMs: 500 })
    const outcome = await summarize(
      tool('claude', fake.executable),
      'p',
      new AbortController().signal,
    )
    expect(outcome).toEqual({ kind: 'error', error: 'timeout' })
    const { pid } = fake.read()
    await Bun.sleep(100)
    expect(isRunning(pid)).toBe(false)
  })

  test('aborting kills the tool and removes its directory', async () => {
    const fake = setup('sleep')
    const summarize = createSummarizer({ env: fake.env, log: () => {} })
    const controller = new AbortController()
    const pending = summarize(tool('claude', fake.executable), 'p', controller.signal)
    while (!existsSync(fake.env.FAKE_RECORD)) await Bun.sleep(20)
    controller.abort()
    expect(await pending).toEqual({ kind: 'error', error: 'aborted' })
    const { pid, cwd } = fake.read()
    await Bun.sleep(100)
    expect(isRunning(pid)).toBe(false)
    expect(existsSync(cwd)).toBe(false)
  })

  test('a sign-in message maps to not-signed-in; other failures log a short, clean excerpt', async () => {
    const login = setup('login')
    const logs: string[] = []
    const summarize = createSummarizer({ env: login.env, log: (line) => logs.push(line) })
    expect(
      await summarize(tool('claude', login.executable), 'p', new AbortController().signal),
    ).toEqual({ kind: 'error', error: 'not-signed-in' })

    const broken = setup('fail')
    logs.length = 0
    const other = createSummarizer({ env: broken.env, log: (line) => logs.push(line) })
    expect(
      await other(tool('claude', broken.executable), 'secret prompt', new AbortController().signal),
    ).toEqual({ kind: 'error', error: 'failed' })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toStartWith('Claude Code could not summarize (exit 3): boom eee')
    expect(logs[0]).not.toContain('\u001b')
    expect(logs[0]).not.toContain('secret prompt')
    expect(logs[0]?.length).toBeLessThan(360)
  })

  test('a missing executable is tool-missing', async () => {
    const summarize = createSummarizer({ env: {}, log: () => {} })
    expect(
      await summarize(tool('claude', '/nonexistent/claude'), 'p', new AbortController().signal),
    ).toEqual({ kind: 'error', error: 'tool-missing' })
  })
})

describe('runToolProcess', () => {
  test('refuses a Windows batch shim with an empty argument instead of building a cmd.exe line', async () => {
    expect(
      await runToolProcess({
        executable: 'C:\\npm\\claude.cmd',
        args: ['--tools', ''],
        stdin: '',
        cwd: tmpdir(),
        env: {},
        timeoutMs: 1000,
        maxOutputBytes: 100,
        platform: 'win32',
      }),
    ).toEqual({ kind: 'not-found' })
  })
})

describe('childEnvironment and cleanOutput', () => {
  test('every AZDIFFS_ variable is removed, in any case; the rest stays', () => {
    expect(
      childEnvironment({
        HOME: '/home/fake',
        AZDIFFS_PAT: 'x',
        Azdiffs_Tenant: 'y',
        KEEP: undefined,
      }),
    ).toEqual({ HOME: '/home/fake' })
  })

  test('escape sequences and control characters go; line breaks and tabs stay', () => {
    expect(cleanOutput('\u001b[32m### What\u001b[0m\r\n-\tone\u0007\u001b]0;title\u0007\n')).toBe(
      '### What\n-\tone',
    )
  })
})
