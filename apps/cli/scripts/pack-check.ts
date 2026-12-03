// Proves the published package works: packs apps/cli, installs the tarball into a
// fresh directory with npm, and runs it under plain Node with Bun removed from PATH.
// Expects `bun run build` (without VITE_E2E) to have run; turbo runs it first.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const packageDir = join(import.meta.dirname, '..')
const webAssets = join(packageDir, 'dist', 'web', 'assets')
/** Strings that exist only in the development diff fixture. */
const FIXTURE_MARKERS = ['Diff engine fixture', 'legacy-retry.js']
const ALLOWED_FILE =
  /^(package\.json|README\.md|LICENSE(\.md|\.txt)?|THIRD_PARTY_NOTICES\.md|dist\/.+)$/
const FORBIDDEN_FILE = /(\.map$|\.test\.|\.spec\.|(^|\/)src\/|(^|\/)e2e\/|fixture)/i
/** Obviously fake; the fake `az` below prints it. */
const FAKE_TOKEN = 'fake-pack-check-access-token'

/** A preload for the packed CLI: answers connectionData and the pull request list. */
const FAKE_AZURE_DEVOPS = `
const me = '11111111-2222-3333-4444-555555555555'
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname !== 'dev.azure.com') return realFetch(input, init)
  if (new Headers(init?.headers).get('authorization') !== 'Bearer ${FAKE_TOKEN}') {
    return json({ message: 'refused' }, 401)
  }
  if (url.pathname === '/contoso/_apis/connectionData') {
    return json({ authenticatedUser: { id: me, providerDisplayName: 'Test User' } })
  }
  if (url.pathname === '/contoso/_apis/git/pullrequests') {
    return json({ count: 1, value: [{
      pullRequestId: 1234,
      title: 'Batch tenant \\u001b[31mevent\\u001b[0m processing\\u001b]0;pwned\\u0007',
      status: 'active',
      createdBy: { id: 'author', displayName: 'Ana Souza' },
      creationDate: '2026-11-20T10:00:00Z',
      sourceRefName: 'refs/heads/feature',
      targetRefName: 'refs/heads/main',
      reviewers: [{ id: me, displayName: 'Test User', vote: 0 }],
      repository: { id: 'r', name: 'payments-api', project: { id: 'p', name: 'Payments' } },
    }] })
  }
  return json({ message: 'not found' }, 404)
}
`

const failures: string[] = []
function check(condition: boolean, message: string): void {
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${message}`)
  if (!condition) failures.push(message)
}

interface PackedFile {
  path: string
}
interface PackResult {
  filename: string
  files: PackedFile[]
}

const workDir = await mkdtemp(join(tmpdir(), 'azdiffs-pack-'))
let server: ChildProcess | null = null

try {
  // Our own package.json; its version field is always a string.
  const { version } = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')) as {
    version: string
  }

  // 1. The normal build has no fixture code.
  const assetNames = await readdir(webAssets)
  let fixtureFound = false
  for (const name of assetNames) {
    const text = await readFile(join(webAssets, name), 'utf8')
    if (FIXTURE_MARKERS.some((marker) => text.includes(marker))) fixtureFound = true
  }
  check(!fixtureFound, 'the normal build contains no /dev/diff fixture code')

  // 2. Pack and inspect the file list.
  const pack = spawnSync('npm', ['pack', '--json', '--pack-destination', workDir], {
    cwd: packageDir,
    encoding: 'utf8',
  })
  if (pack.status !== 0) throw new Error(`npm pack failed:\n${pack.stderr}`)
  // npm pack --json prints an array with one entry per packed package.
  const [packed] = JSON.parse(pack.stdout) as PackResult[]
  if (packed === undefined) throw new Error('npm pack returned no package')
  const files = packed.files.map((file) => file.path)
  const unexpected = files.filter((file) => !ALLOWED_FILE.test(file) || FORBIDDEN_FILE.test(file))
  check(
    unexpected.length === 0,
    `the tarball holds only dist/**, package.json, README.md, LICENSE${unexpected.length > 0 ? ` (unexpected: ${unexpected.join(', ')})` : ''}`,
  )
  check(files.includes('dist/cli.js'), 'the tarball contains dist/cli.js')
  check(files.includes('dist/web/index.html'), 'the tarball contains dist/web/index.html')
  check(files.includes('README.md'), 'the tarball contains README.md')
  check(
    files.some((file) => file.startsWith('LICENSE')),
    'the tarball contains a license file',
  )
  // The interface bundles Apache-2.0 packages (@pierre/*), whose license and NOTICE
  // texts must travel with it.
  const notices = await readFile(join(packageDir, 'THIRD_PARTY_NOTICES.md'), 'utf8')
  check(
    files.includes('THIRD_PARTY_NOTICES.md') &&
      [
        '@pierre/diffs',
        '@pierre/trees',
        '@pierre/theme',
        '@shikijs/themes',
        'Apache License',
        'headless-tree',
      ].every((marker) => notices.includes(marker)),
    'the tarball contains THIRD_PARTY_NOTICES.md with the @pierre licenses and notices',
  )

  // 3. Install it into a fresh directory with npm.
  const tarball = join(workDir, packed.filename)
  const installDir = join(workDir, 'install')
  const env = withoutBun(process.env)
  check(!onPath('bun', env.PATH ?? ''), 'bun is not on PATH for the install and run steps')
  check(onPath('node', env.PATH ?? ''), 'node is on PATH for the install and run steps')

  await mkdir(installDir, { recursive: true })
  const init = spawnSync('npm', ['init', '-y'], { cwd: installDir, env, encoding: 'utf8' })
  if (init.status !== 0) throw new Error(`npm init failed:\n${init.stderr}`)
  const install = spawnSync('npm', ['install', '--no-audit', '--no-fund', tarball], {
    cwd: installDir,
    env,
    encoding: 'utf8',
  })
  if (install.status !== 0) throw new Error(`npm install failed:\n${install.stderr}`)
  const installed = (await readdir(join(installDir, 'node_modules'))).filter(
    (name) => !name.startsWith('.'),
  )
  check(
    installed.length === 1 && installed[0] === 'azdiffs',
    `installing pulls in no runtime dependencies (node_modules: ${installed.join(', ')})`,
  )

  // 4. Run it under Node through npx.
  const versionRun = spawnSync('npx', ['--no-install', 'azdiffs', '--version'], {
    cwd: installDir,
    env,
    encoding: 'utf8',
  })
  check(
    versionRun.status === 0 && versionRun.stdout.trim() === version,
    `npx azdiffs --version prints ${version} (got "${versionRun.stdout.trim()}")`,
  )

  // A fake Azure CLI and a private config directory, so the check never touches the
  // machine's real `az login` session or ~/.config.
  const fakeAz = join(workDir, 'fake-az')
  await writeFile(
    fakeAz,
    `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ accessToken: '${FAKE_TOKEN}', expires_on: Math.floor(Date.now() / 1000) + 3600, tenant: 'fake-tenant', tokenType: 'Bearer' }))\n`,
  )
  await chmod(fakeAz, 0o755)
  const configHome = join(workDir, 'config')
  const serveEnv = { ...env, AZDIFFS_AZ_PATH: fakeAz, XDG_CONFIG_HOME: configHome }

  // Nothing saved and no terminal: `azdiffs` alone asks for setup; setup needs its flags.
  const firstRun = spawnSync('npx', ['--no-install', 'azdiffs', '--no-open'], {
    cwd: installDir,
    env: serveEnv,
    encoding: 'utf8',
  })
  check(
    firstRun.status === 1 && firstRun.stderr.trim() === 'Run: npx azdiffs setup',
    `npx azdiffs with nothing saved prints "Run: npx azdiffs setup" and exits 1 (got ${firstRun.status}: ${firstRun.stderr.trim()})`,
  )
  const setupRun = spawnSync('npx', ['--no-install', 'azdiffs', 'setup', '--org', 'contoso'], {
    cwd: installDir,
    env: serveEnv,
    encoding: 'utf8',
  })
  check(
    setupRun.status === 2 && setupRun.stderr.includes('--auth'),
    'npx azdiffs setup without --auth and without a terminal exits 2 naming --auth',
  )

  // A saved Azure CLI organization (what `azdiffs setup` writes), so the no-URL run serves.
  await mkdir(join(configHome, 'azdiffs'), { recursive: true, mode: 0o700 })
  await writeFile(
    join(configHome, 'azdiffs', 'config.json'),
    JSON.stringify({
      version: 1,
      defaultOrganization: 'contoso',
      organizations: { contoso: { project: null, auth: { method: 'azure-cli', tenant: null } } },
    }),
    { mode: 0o600 },
  )
  const configRun = spawnSync('npx', ['--no-install', 'azdiffs', 'config'], {
    cwd: installDir,
    env: serveEnv,
    encoding: 'utf8',
  })
  check(
    configRun.status === 0 && configRun.stdout.includes('contoso (default)'),
    'npx azdiffs config shows the saved organization',
  )

  const helpRun = spawnSync('npx', ['--no-install', 'azdiffs', '--help'], {
    cwd: installDir,
    env,
    encoding: 'utf8',
  })
  check(
    helpRun.status === 0 &&
      ['--list', '--web', '--all-projects', '--org <name>'].every((flag) =>
        helpRun.stdout.includes(flag),
      ),
    'npx azdiffs --help shows the pull request list options',
  )

  // The review queue under plain Node, piped and with --list: a preloaded fake Azure
  // DevOps answers instead of the network. The title carries escape sequences.
  const fakeAzureDevOps = join(workDir, 'fake-azure-devops.mjs')
  await writeFile(fakeAzureDevOps, FAKE_AZURE_DEVOPS)
  const listEnv = { ...serveEnv, NODE_OPTIONS: `--import ${pathToFileURL(fakeAzureDevOps).href}` }
  const expectedList =
    'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234\tBatch tenant event processing\tAna Souza\n'
  for (const args of [[], ['--list']]) {
    const listRun = spawnSync('npx', ['--no-install', 'azdiffs', ...args], {
      cwd: installDir,
      env: listEnv,
      encoding: 'utf8',
    })
    check(
      listRun.status === 0 && listRun.stdout === expectedList,
      `npx azdiffs ${args.join(' ') || '(piped)'} prints one sanitized tab-separated line per pull request (got ${listRun.status}: ${JSON.stringify(listRun.stdout)} ${JSON.stringify(listRun.stderr.trim())})`,
    )
    check(!listRun.stdout.includes('azdiffs is serving'), 'the list starts no server')
  }

  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  server = spawn('npx', ['--no-install', 'azdiffs', '--web', '--no-open', '--port', String(port)], {
    cwd: installDir,
    env: serveEnv,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const banner = await waitForOutput(server, 'azdiffs is serving', 15_000)
  check(
    banner.includes('Signed in via Azure CLI (tenant fake-tenant)'),
    'the start-up sign-in check ran',
  )
  const key = /#key=([A-Za-z0-9_-]{43})/.exec(banner)?.[1]
  check(
    banner.includes(`${origin}/#key=`) && key !== undefined,
    `npx azdiffs --web --no-open prints ${origin}/#key=…`,
  )
  check(!banner.includes(FAKE_TOKEN), 'the access token is not printed')
  const keyFile = join(configHome, 'azdiffs', 'launch-key')
  check(
    ((await stat(keyFile)).mode & 0o777) === 0o600 &&
      ((await stat(join(configHome, 'azdiffs'))).mode & 0o777) === 0o700,
    'the launch key file is 0600 in a 0700 directory',
  )

  const health = await fetch(`${origin}/api/health`)
  check(
    JSON.stringify(await health.json()) === JSON.stringify({ name: 'azdiffs', version }),
    'GET /api/health answers from the installed package',
  )
  const home = await fetch(`${origin}/`)
  const html = await home.text()
  check(home.status === 200 && html.includes('<div id="app">'), 'GET / serves the interface')
  check(
    (home.headers.get('content-security-policy') ?? '').includes("script-src 'self'"),
    'HTML responses carry the Content Security Policy',
  )
  const tokenRequest = (headers: Record<string, string>) =>
    fetch(`${origin}/api/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ organization: 'contoso' }),
    })
  check((await tokenRequest({})).status === 403, 'POST /api/token without the launch key is 403')
  const granted = await tokenRequest({ 'x-azdiffs-key': key ?? '' })
  check(
    granted.status === 200 &&
      JSON.stringify(await granted.json()).includes(`"authorization":"Bearer ${FAKE_TOKEN}"`),
    'POST /api/token with the launch key returns the Azure CLI token',
  )
  const settingsRequest = (headers: Record<string, string>) =>
    fetch(`${origin}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: '{}',
    })
  check(
    (await settingsRequest({})).status === 403,
    'POST /api/settings without the launch key is 403',
  )
  const settings = await settingsRequest({ 'x-azdiffs-key': key ?? '' })
  const settingsText = settings.status === 200 ? await settings.text() : ''
  check(
    settingsText ===
      JSON.stringify({
        defaultOrganization: 'contoso',
        organizations: [{ name: 'contoso', project: null, method: 'azure-cli' }],
      }) && !settingsText.includes(FAKE_TOKEN),
    'POST /api/settings with the launch key returns the saved organizations, no credential',
  )
  const devDiff = await fetch(`${origin}/dev/diff`)
  check(
    devDiff.status === 200 && (await devDiff.text()) === html,
    'GET /dev/diff gets the plain app shell, whose router shows not-found',
  )
} finally {
  if (server?.pid !== undefined) await stopGroup(server)
  await rm(workDir, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`\npack:check failed: ${failures.length} check(s)`)
  process.exit(1)
}
console.log('\npack:check passed')

function withoutBun(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const path = (source.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir !== '' && !existsSync(join(dir, 'bun')))
    .join(delimiter)
  const env: NodeJS.ProcessEnv = { ...source, PATH: path }
  for (const key of Object.keys(env)) {
    if (key.startsWith('BUN_') || key === 'npm_execpath' || key === 'npm_config_user_agent') {
      delete env[key]
    }
  }
  return env
}

function onPath(executable: string, path: string): boolean {
  return path.split(delimiter).some((dir) => dir !== '' && existsSync(join(dir, executable)))
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function waitForOutput(child: ChildProcess, text: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for "${text}":\n${output}`)),
      timeoutMs,
    )
    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8')
      if (output.includes(text)) {
        clearTimeout(timer)
        resolve(output)
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`azdiffs exited early with code ${code}:\n${output}`))
    })
  })
}

/** Stops npx and the node process it started (same process group). */
function stopGroup(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.pid === undefined) return resolve()
    const timer = setTimeout(() => {
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL')
      resolve()
    }, 5000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    process.kill(-child.pid, 'SIGINT')
  })
}
