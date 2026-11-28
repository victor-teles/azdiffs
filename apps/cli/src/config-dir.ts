import { randomBytes } from 'node:crypto'
import { chmod, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

export const APP_DIRECTORY = 'azdiffs'
export const PRIVATE_DIRECTORY_MODE = 0o700
export const PRIVATE_FILE_MODE = 0o600

/**
 * The user's azdiffs config directory: `%APPDATA%\azdiffs\` on Windows, otherwise
 * `$XDG_CONFIG_HOME/azdiffs/` (when set to an absolute path) or `~/.config/azdiffs/`.
 */
export function configDirectory(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  home: string,
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA
    return join(
      appData !== undefined && appData.length > 0 ? appData : join(home, 'AppData', 'Roaming'),
      APP_DIRECTORY,
    )
  }
  const xdg = env.XDG_CONFIG_HOME
  // The XDG spec says relative paths are invalid and must be ignored.
  const base = xdg !== undefined && isAbsolute(xdg) ? xdg : join(home, '.config')
  return join(base, APP_DIRECTORY)
}

/**
 * Creates the directory (mode 0700) if needed and, on POSIX, makes sure it is a real
 * directory owned by this user with no group or other access, tightening the mode
 * when it is looser. On Windows, access is left to the user profile's ACLs.
 */
export async function ensurePrivateDirectory(
  dir: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  await mkdir(dir, { recursive: true, mode: PRIVATE_DIRECTORY_MODE })
  if (platform === 'win32') return
  const info = await lstat(dir)
  if (!info.isDirectory()) throw new Error(`${dir} is not a directory`)
  const uid = process.getuid?.()
  if (uid !== undefined && info.uid !== uid) throw new Error(`${dir} belongs to another user`)
  if ((info.mode & 0o077) !== 0) await chmod(dir, PRIVATE_DIRECTORY_MODE)
}

/**
 * Writes `name` inside `dir` atomically with mode 0600 from the moment it exists: a
 * temporary file is created exclusively with that mode in the same directory, then
 * renamed over the target.
 */
export async function writePrivateFileAtomic(
  dir: string,
  name: string,
  contents: string,
): Promise<void> {
  const temporary = join(dir, `.${name}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    await writeFile(temporary, contents, { mode: PRIVATE_FILE_MODE, flag: 'wx' })
    await rename(temporary, join(dir, name))
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}
