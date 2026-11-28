import { randomBytes } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ensurePrivateDirectory, writePrivateFileAtomic } from './config-dir.ts'

export const LAUNCH_KEY_FILE = 'launch-key'
/** 32 random bytes, base64url without padding. */
const KEY_FORMAT = /^[A-Za-z0-9_-]{43}$/

/**
 * Returns the per-user launch key from the config directory, creating it on first
 * run. A file that is unreadable, malformed, not a regular file, owned by someone
 * else, or readable by group or others (POSIX) is replaced, never trusted.
 */
export async function loadOrCreateLaunchKey(
  dir: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  await ensurePrivateDirectory(dir, platform)
  const existing = await readTrustedKey(join(dir, LAUNCH_KEY_FILE), platform)
  if (existing !== null) return existing

  const key = randomBytes(32).toString('base64url')
  await writePrivateFileAtomic(dir, LAUNCH_KEY_FILE, `${key}\n`)
  return key
}

async function readTrustedKey(path: string, platform: NodeJS.Platform): Promise<string | null> {
  try {
    const info = await lstat(path)
    if (!info.isFile()) return null
    if (platform !== 'win32') {
      const uid = process.getuid?.()
      if (uid !== undefined && info.uid !== uid) return null
      if ((info.mode & 0o077) !== 0) return null
    }
    const key = (await readFile(path, 'utf8')).trim()
    return KEY_FORMAT.test(key) ? key : null
  } catch {
    return null
  }
}
