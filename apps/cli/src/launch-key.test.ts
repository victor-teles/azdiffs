import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configDirectory } from './config-dir.ts'
import { LAUNCH_KEY_FILE, loadOrCreateLaunchKey } from './launch-key.ts'

const posix = process.platform !== 'win32'
let root: string
let dir: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'azdiffs-key-'))
  dir = join(root, 'config', 'azdiffs')
})

afterEach(async () => {
  await chmod(join(dir, LAUNCH_KEY_FILE), 0o600).catch(() => {})
  await rm(root, { recursive: true, force: true })
})

const mode = async (path: string): Promise<number> => (await stat(path)).mode & 0o777

describe('loadOrCreateLaunchKey', () => {
  test('creates a 32-byte base64url key, user-only file in a user-only directory', async () => {
    const key = await loadOrCreateLaunchKey(dir)
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(key, 'base64url')).toHaveLength(32)
    expect((await readFile(join(dir, LAUNCH_KEY_FILE), 'utf8')).trim()).toBe(key)
    if (posix) {
      expect(await mode(dir)).toBe(0o700)
      expect(await mode(join(dir, LAUNCH_KEY_FILE))).toBe(0o600)
    }
  })

  test('reuses the key on the next call', async () => {
    const first = await loadOrCreateLaunchKey(dir)
    expect(await loadOrCreateLaunchKey(dir)).toBe(first)
  })

  test('replaces a malformed file instead of trusting it', async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(join(dir, LAUNCH_KEY_FILE), 'short', { mode: 0o600 })
    const key = await loadOrCreateLaunchKey(dir)
    expect(key).not.toBe('short')
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  test.if(posix)('replaces an unreadable file', async () => {
    const first = await loadOrCreateLaunchKey(dir)
    await chmod(join(dir, LAUNCH_KEY_FILE), 0o000)
    const second = await loadOrCreateLaunchKey(dir)
    expect(second).not.toBe(first)
    expect(await mode(join(dir, LAUNCH_KEY_FILE))).toBe(0o600)
  })

  test.if(posix)(
    'replaces a key that group or others could read, and tightens the directory',
    async () => {
      const first = await loadOrCreateLaunchKey(dir)
      await chmod(join(dir, LAUNCH_KEY_FILE), 0o644)
      await chmod(dir, 0o755)
      const second = await loadOrCreateLaunchKey(dir)
      expect(second).not.toBe(first)
      expect(await mode(dir)).toBe(0o700)
      expect(await mode(join(dir, LAUNCH_KEY_FILE))).toBe(0o600)
    },
  )

  test.if(posix)('does not follow a symlink planted in place of the key', async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const elsewhere = join(root, 'elsewhere')
    const planted = 'A'.repeat(43)
    await writeFile(elsewhere, planted, { mode: 0o600 })
    await symlink(elsewhere, join(dir, LAUNCH_KEY_FILE))
    const key = await loadOrCreateLaunchKey(dir)
    expect(key).not.toBe(planted)
    expect(await readFile(elsewhere, 'utf8')).toBe(planted)
  })
})

describe('configDirectory', () => {
  test('uses XDG_CONFIG_HOME when absolute, else ~/.config, and APPDATA on Windows', () => {
    expect(configDirectory({ XDG_CONFIG_HOME: '/x/cfg' }, 'linux', '/home/u')).toBe(
      '/x/cfg/azdiffs',
    )
    expect(configDirectory({ XDG_CONFIG_HOME: 'relative' }, 'darwin', '/Users/u')).toBe(
      '/Users/u/.config/azdiffs',
    )
    expect(configDirectory({}, 'darwin', '/Users/u')).toBe('/Users/u/.config/azdiffs')
    expect(
      configDirectory({ APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', 'C:\\Users\\u'),
    ).toContain('azdiffs')
  })
})
