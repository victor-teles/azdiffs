import { afterEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AzRunner, AzRunResult } from '@azdiffs/azure-devops/az-cli'
import { GIT_TIMEOUT_MS, readRepository } from './git-repository.ts'

// Hand-written fixtures: no real organization or repository.
const AZURE = 'https://dev.azure.com/contoso/Payments/_git/payments-api'
const PAYMENTS = { organization: 'contoso', project: 'Payments', repository: 'payments-api' }

interface FakeGit {
  inside?: boolean
  /** `name url` pairs, in config order. */
  remotes?: Array<[string, string]>
  /** null: detached HEAD. */
  branch?: string | null
  /** null: no upstream. */
  upstream?: string | null
}

function ok(stdout: string): AzRunResult {
  return { kind: 'exited', code: 0, stdout: `${stdout}\n`, stderr: '' }
}

const failed: AzRunResult = { kind: 'exited', code: 128, stdout: '', stderr: 'fatal' }

/** Answers the probe's four commands; records every argument list. */
function fakeGit({
  inside = true,
  remotes = [['origin', AZURE]],
  branch = 'feature/retry',
  upstream = null,
}: FakeGit = {}) {
  const calls: Array<{ executable: string; args: readonly string[]; timeoutMs: number }> = []
  const run: AzRunner = async (executable, args, { timeoutMs }) => {
    calls.push({ executable, args, timeoutMs })
    const command = args.slice(4).join(' ')
    if (command === 'rev-parse --is-inside-work-tree') return inside ? ok('true') : failed
    if (command.startsWith('config --get-regexp')) {
      return remotes.length === 0
        ? { kind: 'exited', code: 1, stdout: '', stderr: '' }
        : ok(remotes.map(([name, url]) => `remote.${name}.url ${url}`).join('\n'))
    }
    if (command === 'symbolic-ref --quiet --short HEAD')
      return branch === null ? failed : ok(branch)
    if (command.startsWith('rev-parse --abbrev-ref')) {
      return upstream === null ? failed : ok(upstream)
    }
    throw new Error(`unexpected git command: ${command}`)
  }
  return { run, calls }
}

describe('readRepository', () => {
  test('origin on Azure DevOps: the repository and the current branch', async () => {
    const git = fakeGit()
    expect(await readRepository({ cwd: '/work/payments-api', run: git.run })).toEqual({
      remote: PAYMENTS,
      branch: 'feature/retry',
    })
  })

  test('git runs with -C, fsmonitor off, the short timeout, and never status, diff or fetch', async () => {
    const git = fakeGit({ upstream: 'origin/feature/retry' })
    await readRepository({ cwd: '/work/payments-api', run: git.run })
    expect(git.calls).toHaveLength(4)
    for (const call of git.calls) {
      expect(call.executable).toBe('git')
      expect(call.args.slice(0, 4)).toEqual([
        '-C',
        '/work/payments-api',
        '-c',
        'core.fsmonitor=false',
      ])
      expect(call.timeoutMs).toBe(GIT_TIMEOUT_MS)
      for (const forbidden of ['status', 'diff', 'fetch', 'pull', 'log']) {
        expect(call.args).not.toContain(forbidden)
      }
    }
  })

  test('the upstream remote is preferred over origin', async () => {
    const git = fakeGit({
      remotes: [
        ['origin', 'https://dev.azure.com/contoso/Payments/_git/fork'],
        ['team', AZURE],
      ],
      upstream: 'team/feature/retry',
    })
    expect(await readRepository({ cwd: '.', run: git.run })).toMatchObject({ remote: PAYMENTS })
  })

  test('the upstream branch name wins over a local branch with another name', async () => {
    const git = fakeGit({ branch: 'retry', upstream: 'origin/feature/retry' })
    expect(await readRepository({ cwd: '.', run: git.run })).toMatchObject({
      branch: 'feature/retry',
    })
  })

  test('remote names holding a slash: the longest matching name is the upstream remote', async () => {
    const git = fakeGit({
      remotes: [
        ['team', 'https://dev.azure.com/contoso/Payments/_git/other'],
        ['team/eu', AZURE],
      ],
      upstream: 'team/eu/feature/retry',
    })
    expect(await readRepository({ cwd: '.', run: git.run })).toEqual({
      remote: PAYMENTS,
      branch: 'feature/retry',
    })
  })

  test('an upstream on GitHub falls through to origin', async () => {
    const git = fakeGit({
      remotes: [
        ['github', 'git@github.com:contoso/payments-api.git'],
        ['origin', AZURE],
      ],
      branch: 'main',
      upstream: 'github/main',
    })
    expect(await readRepository({ cwd: '.', run: git.run })).toEqual({
      remote: PAYMENTS,
      branch: 'main',
    })
  })

  test('without origin: the first Azure DevOps remote in config order', async () => {
    const git = fakeGit({
      remotes: [
        ['github', 'https://github.com/contoso/payments-api.git'],
        ['azure', 'git@ssh.dev.azure.com:v3/contoso/Payments/payments-api'],
        ['other', 'https://dev.azure.com/contoso/Payments/_git/other'],
      ],
    })
    expect(await readRepository({ cwd: '.', run: git.run })).toMatchObject({ remote: PAYMENTS })
  })

  test('GitHub-only, no remote, or not a work tree: null', async () => {
    const github = fakeGit({ remotes: [['origin', 'https://github.com/contoso/payments-api']] })
    expect(await readRepository({ cwd: '.', run: github.run })).toBeNull()
    expect(await readRepository({ cwd: '.', run: fakeGit({ remotes: [] }).run })).toBeNull()
    expect(await readRepository({ cwd: '.', run: fakeGit({ inside: false }).run })).toBeNull()
  })

  test('an organization name that could not be saved is not used', async () => {
    const git = fakeGit({ remotes: [['origin', 'https://dev.azure.com/a_b/P/_git/r']] })
    expect(await readRepository({ cwd: '.', run: git.run })).toBeNull()
  })

  test('detached HEAD: the repository without a branch', async () => {
    const git = fakeGit({ branch: null })
    expect(await readRepository({ cwd: '.', run: git.run })).toEqual({
      remote: PAYMENTS,
      branch: null,
    })
  })

  test('git missing or timing out: null', async () => {
    for (const result of [{ kind: 'not-found' }, { kind: 'timeout' }] as const) {
      const run: AzRunner = async () => result
      expect(await readRepository({ cwd: '.', run })).toBeNull()
    }
  })
})

const hasGit = spawnSync('git', ['--version']).status === 0
const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(!hasGit)('readRepository with the real git', () => {
  function gitIn(cwd: string, ...args: string[]): void {
    const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
    if (result.status !== 0) throw new Error(result.stderr)
  }

  test('a fresh clone-like folder with an Azure DevOps origin', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'azdiffs-git-'))
    tempDirs.push(dir)
    gitIn(dir, 'init', '--quiet', '--initial-branch=feature/retry')
    gitIn(dir, 'remote', 'add', 'origin', `https://someone:fake-token@${AZURE.slice(8)}`)
    expect(await readRepository({ cwd: dir })).toEqual({
      remote: PAYMENTS,
      branch: 'feature/retry',
    })
  })

  test('a folder that is not a repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'azdiffs-nogit-'))
    tempDirs.push(dir)
    expect(await readRepository({ cwd: dir })).toBeNull()
  })
})
