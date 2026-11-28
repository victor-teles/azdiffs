import { describe, expect, test } from 'bun:test'
import { DEFAULT_PORT, parseArgs } from './args.ts'

const PR_URL = 'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234'
const PR_REF = {
  organization: 'contoso',
  project: 'Payments',
  repository: 'payments-api',
  pullRequestId: 1234,
}

describe('parseArgs', () => {
  test('a pull request URL only', () => {
    expect(parseArgs([PR_URL])).toEqual({
      kind: 'serve',
      options: { port: DEFAULT_PORT, open: true, pullRequest: PR_REF, tenant: null },
    })
  })

  const PICK = {
    port: DEFAULT_PORT,
    open: true,
    tenant: null,
    organizations: [],
    project: undefined,
    list: false,
    useRepository: true,
  }

  test('no arguments: the pull request picker on the default port', () => {
    expect(parseArgs([])).toEqual({ kind: 'pick', options: PICK })
  })

  test('--port, -p, and --port=', () => {
    for (const argv of [['--port', '5000'], ['-p', '5000'], ['--port=5000']]) {
      expect(parseArgs(argv)).toEqual({ kind: 'pick', options: { ...PICK, port: 5000 } })
    }
  })

  test('--org (repeatable, names or URLs, lower-cased, no repeats)', () => {
    expect(
      parseArgs(['--org', 'Contoso', '--org=https://dev.azure.com/fabrikam', '--org', 'contoso']),
    ).toEqual({
      kind: 'pick',
      options: { ...PICK, organizations: ['contoso', 'fabrikam'], useRepository: false },
    })
    for (const argv of [['--org'], ['--org', 'not valid'], ['--org=']]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('--project, --all-projects, and not both', () => {
    expect(parseArgs(['--project', 'Big Project'])).toEqual({
      kind: 'pick',
      options: { ...PICK, project: 'Big Project', useRepository: false },
    })
    expect(parseArgs(['--all-projects'])).toEqual({
      kind: 'pick',
      options: { ...PICK, project: null, useRepository: false },
    })
    expect(parseArgs(['--project', 'P', '--all-projects'])).toMatchObject({
      kind: 'invalid',
      exitCode: 2,
      message: 'Choose either --project or --all-projects, not both.',
    })
    for (const argv of [['--project'], ['--project', '--list'], ['--project=']]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('--list', () => {
    expect(parseArgs(['--list', '--org', 'contoso'])).toEqual({
      kind: 'pick',
      options: { ...PICK, list: true, organizations: ['contoso'], useRepository: false },
    })
    expect(parseArgs(['--list'])).toEqual({ kind: 'pick', options: { ...PICK, list: true } })
  })

  test('--no-repo turns repository detection off and changes nothing else', () => {
    expect(parseArgs(['--no-repo'])).toEqual({
      kind: 'pick',
      options: { ...PICK, useRepository: false },
    })
    expect(parseArgs(['--no-repo', '--list', '-p', '5000'])).toEqual({
      kind: 'pick',
      options: { ...PICK, list: true, port: 5000, useRepository: false },
    })
  })

  test('--web: the home page, as `azdiffs` without a URL did before the picker', () => {
    expect(parseArgs(['--web', '--no-open', '-p', '4800'])).toEqual({
      kind: 'serve',
      options: { port: 4800, open: false, pullRequest: null, tenant: null },
    })
    for (const argv of [
      ['--web', '--list'],
      ['--web', '--org', 'contoso'],
      ['--web', '--no-repo'],
      ['--web', PR_URL],
    ]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('a URL with a list option is a usage error', () => {
    for (const flag of [
      ['--list'],
      ['--org', 'contoso'],
      ['--project', 'P'],
      ['--all-projects'],
      ['--no-repo'],
    ]) {
      expect(parseArgs([PR_URL, ...flag])).toMatchObject({
        kind: 'invalid',
        exitCode: 2,
        message: `${flag[0]} applies to the pull request list, not to a pull request URL.`,
      })
    }
  })

  test('--no-open combined with a URL in any order', () => {
    expect(parseArgs(['--no-open', PR_URL, '-p', '4800'])).toEqual({
      kind: 'serve',
      options: { port: 4800, open: false, pullRequest: PR_REF, tenant: null },
    })
  })

  test('--tenant accepts a GUID or a domain, in both forms', () => {
    for (const tenant of ['72f988bf-86f1-41af-91ab-2d7cd011db47', 'contoso.onmicrosoft.com']) {
      for (const argv of [['--tenant', tenant], [`--tenant=${tenant}`]]) {
        expect(parseArgs([PR_URL, ...argv])).toEqual({
          kind: 'serve',
          options: { port: DEFAULT_PORT, open: true, pullRequest: PR_REF, tenant },
        })
      }
    }
  })

  test('--tenant rejects anything else with exit code 2', () => {
    for (const argv of [
      ['--tenant'],
      ['--tenant', 'contoso'],
      ['--tenant=a;b.com'],
      ['--tenant', '--no-open'],
    ]) {
      const command = parseArgs(argv)
      expect(command.kind).toBe('invalid')
      if (command.kind === 'invalid') expect(command.message).toContain('--tenant')
    }
  })

  test('--help and -h win over everything else', () => {
    expect(parseArgs(['--help'])).toEqual({ kind: 'help' })
    expect(parseArgs([PR_URL, '-h'])).toEqual({ kind: 'help' })
  })

  test('--version and -v', () => {
    expect(parseArgs(['--version'])).toEqual({ kind: 'version' })
    expect(parseArgs(['-v'])).toEqual({ kind: 'version' })
  })

  test('an invalid URL is an exit-code-2 command explaining the expected form', () => {
    const command = parseArgs(['https://github.com/a/b/pull/1'])
    expect(command.kind).toBe('invalid')
    if (command.kind !== 'invalid') return
    expect(command.exitCode).toBe(2)
    expect(command.message).toContain('/_git/{repo}/pullrequest/{id}')
    expect(command.message).not.toContain('\n')
  })

  test('an unknown flag is invalid', () => {
    const command = parseArgs(['--verbose'])
    expect(command).toMatchObject({ kind: 'invalid', exitCode: 2 })
    if (command.kind === 'invalid') expect(command.message).toContain('--verbose')
  })

  test('non-numeric, out-of-range, and missing ports are invalid', () => {
    for (const argv of [
      ['--port', 'abc'],
      ['--port', '0'],
      ['--port', '70000'],
      ['-p', '12a'],
      ['--port'],
      ['--port='],
    ]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('two URLs, or three positional arguments, are invalid', () => {
    expect(parseArgs([PR_URL, PR_URL])).toMatchObject({ kind: 'invalid', exitCode: 2 })
    expect(parseArgs(['repo', '1', '2'])).toMatchObject({ kind: 'invalid', exitCode: 2 })
  })
})

describe('parseArgs: a pull request by id', () => {
  const BY_ID = {
    port: DEFAULT_PORT,
    open: true,
    tenant: null,
    repository: null,
    pullRequestId: 1234,
    organization: null,
    project: null,
  }

  test('<id>: the current clone repository', () => {
    expect(parseArgs(['1234'])).toEqual({ kind: 'serve-id', options: BY_ID })
    expect(parseArgs(['--no-open', '1234', '-p', '5000'])).toEqual({
      kind: 'serve-id',
      options: { ...BY_ID, open: false, port: 5000 },
    })
  })

  test('<repo> <id>, with --org and --project', () => {
    expect(parseArgs(['payments-api', '1234'])).toEqual({
      kind: 'serve-id',
      options: { ...BY_ID, repository: 'payments-api' },
    })
    expect(
      parseArgs(['payments-api', '1234', '--org', 'https://dev.azure.com/Contoso', '--project=P']),
    ).toEqual({
      kind: 'serve-id',
      options: { ...BY_ID, repository: 'payments-api', organization: 'contoso', project: 'P' },
    })
  })

  test('an id that is not a positive whole number is invalid', () => {
    for (const argv of [
      ['repo', 'abc'],
      ['repo', '0'],
      ['repo', '12a'],
      ['repo', '99999999999999999999'],
    ]) {
      expect(parseArgs(argv)).toMatchObject({
        kind: 'invalid',
        exitCode: 2,
        message: 'A pull request id is a positive whole number, such as 1234.',
      })
    }
  })

  test('a repository name that is a URL or a path is invalid', () => {
    for (const argv of [
      [PR_URL, '1'],
      ['a/b', '1'],
      ['a\\b', '1'],
    ]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('list options are usage errors; <id> takes neither --org nor --project', () => {
    for (const flag of [['--list'], ['--no-repo'], ['--all-projects']]) {
      expect(parseArgs(['repo', '1', ...flag])).toMatchObject({
        kind: 'invalid',
        message: `${flag[0]} applies to the pull request list, not to <repo> <id>.`,
      })
    }
    for (const flag of [['--org', 'contoso'], ['--project', 'P'], ['--list']]) {
      expect(parseArgs(['1', ...flag])).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
    expect(parseArgs(['repo', '1', '--org', 'a', '--org', 'b'])).toMatchObject({
      kind: 'invalid',
      message: 'Give at most one --org with <repo> <id>.',
    })
    expect(parseArgs(['repo', '1', '--web'])).toMatchObject({ kind: 'invalid', exitCode: 2 })
  })
})

describe('parseArgs: setup', () => {
  test('every flag, in both forms', () => {
    expect(
      parseArgs([
        'setup',
        '--org',
        'https://dev.azure.com/Contoso',
        '--project=Payments',
        '--auth',
        'azure-cli',
        '--tenant',
        'contoso.onmicrosoft.com',
      ]),
    ).toEqual({
      kind: 'setup',
      options: {
        organization: 'contoso',
        project: 'Payments',
        auth: 'azure-cli',
        tenant: 'contoso.onmicrosoft.com',
      },
    })
    expect(
      parseArgs(['setup', '--org=fabrikam.visualstudio.com', '--all-projects', '--auth=pat']),
    ).toEqual({
      kind: 'setup',
      options: { organization: 'fabrikam', project: null, auth: 'pat', tenant: null },
    })
    expect(parseArgs(['setup'])).toEqual({
      kind: 'setup',
      options: { organization: null, project: undefined, auth: null, tenant: null },
    })
  })

  test('invalid combinations and values exit 2', () => {
    for (const argv of [
      ['setup', '--org', 'not an org'],
      ['setup', '--org'],
      ['setup', '--auth', 'password'],
      ['setup', '--project'],
      ['setup', '--project', '--all-projects'],
      ['setup', '--project', 'A', '--all-projects'],
      ['setup', '--auth', 'pat', '--tenant', 'contoso.onmicrosoft.com'],
      ['setup', '--tenant', 'not a tenant'],
    ]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })

  test('a token is never accepted as an argument, and is not echoed back', () => {
    const fake = 'fake-token-typed-on-the-command-line'
    for (const argv of [
      ['setup', '--pat', fake],
      ['setup', `--pat=${fake}`],
      ['setup', `--token=${fake}`],
      ['setup', '--org', 'fabrikam', '--auth', 'pat', fake],
      ['setup', `-${fake}`],
    ]) {
      const command = parseArgs(argv)
      expect(command).toMatchObject({ kind: 'invalid', exitCode: 2 })
      if (command.kind === 'invalid') {
        expect(command.message).not.toContain(fake)
        expect(command.message).toContain('AZDIFFS_PAT')
      }
    }
  })

  test('setup --help', () => {
    expect(parseArgs(['setup', '--help'])).toEqual({ kind: 'help' })
  })
})

describe('parseArgs: config', () => {
  test('show, and --remove in both forms', () => {
    expect(parseArgs(['config'])).toEqual({ kind: 'config', remove: null })
    expect(parseArgs(['config', '--remove', 'Fabrikam'])).toEqual({
      kind: 'config',
      remove: 'fabrikam',
    })
    expect(parseArgs(['config', '--remove=https://dev.azure.com/fabrikam'])).toEqual({
      kind: 'config',
      remove: 'fabrikam',
    })
  })

  test('anything else is invalid', () => {
    for (const argv of [
      ['config', '--remove'],
      ['config', 'x'],
      ['config', '--remove', '../x'],
    ]) {
      expect(parseArgs(argv)).toMatchObject({ kind: 'invalid', exitCode: 2 })
    }
  })
})
