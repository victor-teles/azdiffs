import { describe, expect, test } from 'bun:test'
import type { ToolRunResult } from './run-tool.ts'
import { AI_ADAPTERS, type AiAdapter, createToolDetector, findExecutable } from './tools.ts'

const OK: ToolRunResult = { kind: 'exited', code: 0, stdout: '1.0.0\n', stderr: '' }

function fileSystem(paths: readonly string[]): (path: string) => boolean {
  const set = new Set(paths)
  return (path) => set.has(path)
}

const CLAUDE = AI_ADAPTERS.find((adapter) => adapter.id === 'claude') as AiAdapter
const ENABLED_FAKE: AiAdapter = { ...CLAUDE, id: 'codex', name: 'Fake', command: 'fake-tool' }

describe('findExecutable', () => {
  test('scans PATH in order and skips empty and relative entries', () => {
    const env = { PATH: ':./bin:/opt/one:/opt/two' }
    const isExecutable = fileSystem(['bin/claude', '/opt/two/claude', '/opt/one/claude'])
    expect(findExecutable('claude', env, 'linux', isExecutable)).toBe('/opt/one/claude')
    expect(findExecutable('claude', { PATH: '' }, 'linux', isExecutable)).toBeNull()
    expect(findExecutable('claude', {}, 'linux', isExecutable)).toBeNull()
  })

  test('on Windows it tries each PATHEXT extension and reads Path case-insensitively', () => {
    const env = { Path: 'C:\\Tools;C:\\npm', PATHEXT: '.COM;.EXE;.CMD' }
    expect(findExecutable('claude', env, 'win32', fileSystem(['C:\\npm\\claude.cmd']))).toBe(
      'C:\\npm\\claude.cmd',
    )
    expect(
      findExecutable(
        'claude',
        env,
        'win32',
        fileSystem(['C:\\npm\\claude.cmd', 'C:\\Tools\\claude.exe']),
      ),
    ).toBe('C:\\Tools\\claude.exe')
    // Without PATHEXT the default list applies.
    expect(
      findExecutable('claude', { PATH: 'C:\\npm' }, 'win32', fileSystem(['C:\\npm\\claude.bat'])),
    ).toBe('C:\\npm\\claude.bat')
  })
})

describe('createToolDetector', () => {
  test('a tool on PATH whose --version exits 0 is detected; the answer is kept', async () => {
    const calls: string[] = []
    const detect = createToolDetector({
      env: { PATH: '/bin' },
      platform: 'linux',
      isExecutable: fileSystem(['/bin/claude']),
      runVersion: async (executable) => {
        calls.push(executable)
        return OK
      },
    })
    const first = await detect()
    expect(first).toEqual([
      { id: 'claude', name: 'Claude Code', provider: 'Anthropic', executable: '/bin/claude' },
    ])
    expect(await detect()).toBe(first)
    expect(calls).toEqual(['/bin/claude'])
  })

  test('a failing or timed-out --version means not detected', async () => {
    for (const result of [
      { kind: 'exited', code: 1, stdout: '', stderr: 'broken' },
      { kind: 'timeout' },
      { kind: 'not-found' },
    ] as const) {
      const detect = createToolDetector({
        env: { PATH: '/bin' },
        platform: 'linux',
        isExecutable: fileSystem(['/bin/claude']),
        runVersion: async () => result,
      })
      expect(await detect()).toEqual([])
    }
  })

  test('disabled adapters are never offered, even when installed', async () => {
    const versions: string[] = []
    const detect = createToolDetector({
      env: { PATH: '/bin' },
      platform: 'linux',
      isExecutable: fileSystem(['/bin/codex']),
      runVersion: async (executable) => {
        versions.push(executable)
        return OK
      },
    })
    expect(await detect()).toEqual([])
    expect(versions).toEqual([])
    expect(AI_ADAPTERS.find((adapter) => adapter.id === 'codex')?.disabled).toEqual(
      expect.any(String),
    )
  })

  test('Copilot is offered only on the version its flags were checked on', async () => {
    const detectWith = (stdout: string) =>
      createToolDetector({
        env: { PATH: '/bin' },
        platform: 'linux',
        isExecutable: fileSystem(['/bin/copilot']),
        runVersion: async () => ({ kind: 'exited', code: 0, stdout, stderr: '' }),
      })()
    expect((await detectWith('GitHub Copilot CLI 1.0.18.\n')).map((tool) => tool.id)).toEqual([
      'copilot',
    ])
    expect(await detectWith('GitHub Copilot CLI 1.0.19.\n')).toEqual([])
    expect(await detectWith('GitHub Copilot CLI 1.0.180\n')).toEqual([])
  })

  test('Copilot gets no tools: a tool name that exists nowhere, never an empty list', () => {
    const copilot = AI_ADAPTERS.find((adapter) => adapter.id === 'copilot')
    const args = copilot?.args('answer.md') ?? []
    const allow = args.filter((arg) => arg.startsWith('--available-tools'))
    expect(allow).toEqual(['--available-tools=azdiffs-no-tools'])
    // The prompt goes through stdin: no `-p`.
    expect(args).not.toContain('-p')
  })

  test('a Windows batch shim is unavailable when its fixed arguments cannot pass cmd.exe', async () => {
    const shimmed = { PATH: 'C:\\npm', PATHEXT: '.CMD' }
    // Claude's `--tools ""` is an empty argument, which a cmd.exe command line would drop.
    const claude = createToolDetector({
      env: shimmed,
      platform: 'win32',
      isExecutable: fileSystem(['C:\\npm\\claude.cmd']),
      runVersion: async () => OK,
    })
    expect(await claude()).toEqual([])
    const plain = createToolDetector({
      env: shimmed,
      platform: 'win32',
      adapters: [{ ...ENABLED_FAKE, args: () => ['--print', '--quiet'] }],
      isExecutable: fileSystem(['C:\\npm\\fake-tool.cmd']),
      runVersion: async () => OK,
    })
    expect((await plain()).map((tool) => tool.executable)).toEqual(['C:\\npm\\fake-tool.cmd'])
  })
})
