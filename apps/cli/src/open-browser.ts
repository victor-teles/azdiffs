import { spawn } from 'node:child_process'
import { release } from 'node:os'

export interface BrowserCommand {
  command: string
  args: string[]
}

/** Where the browser lives: WSL is Linux whose browser is on the Windows side. */
export type BrowserPlatform = NodeJS.Platform | 'wsl'

/** How long an opener may keep running before it counts as having reached a browser. */
const OPENER_GRACE_MS = 3000

export function browserPlatform(
  platform: NodeJS.Platform = process.platform,
  kernelRelease: string = release(),
): BrowserPlatform {
  return platform === 'linux' && /microsoft/i.test(kernelRelease) ? 'wsl' : platform
}

/** The fixed executables and argument lists that open `url`, best first. No shell. */
export function browserCommands(platform: BrowserPlatform, url: string): BrowserCommand[] {
  const xdgOpen: BrowserCommand = { command: 'xdg-open', args: [url] }
  switch (platform) {
    case 'darwin':
      return [{ command: 'open', args: [url] }]
    case 'win32':
      // `start` is a cmd built-in; the empty string is the window title it expects first.
      return [{ command: 'cmd', args: ['/c', 'start', '""', url] }]
    case 'wsl':
      // xdg-open rarely knows a browser inside WSL, so hand the URL to Windows' default one.
      return [{ command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', url] }, xdgOpen]
    default:
      return [xdgOpen]
  }
}

export type Spawner = (command: string, args: string[]) => Promise<boolean>

/** Opens the default browser. Resolves false (never rejects) when no opener worked. */
export async function openBrowser(
  url: string,
  platform: BrowserPlatform = browserPlatform(),
  spawner: Spawner = spawnDetached,
): Promise<boolean> {
  if (!/^https?:\/\/[^\s"'^&|<>]+$/.test(url)) return false
  for (const { command, args } of browserCommands(platform, url)) {
    if (await spawner(command, args)) return true
  }
  return false
}

/**
 * Starts a detached child without a shell. Resolves false when it could not be started or
 * exited with an error (xdg-open that found no browser), and true when it exited cleanly
 * or is still running after the grace period (an opener that stays in front of the browser).
 */
export function spawnDetached(
  command: string,
  args: string[],
  graceMs: number = OPENER_GRACE_MS,
): Promise<boolean> {
  return new Promise((resolvePromise) => {
    try {
      const child = spawn(command, args, {
        stdio: 'ignore',
        detached: true,
        shell: false,
        windowsHide: true,
        // Node would escape the empty title as \"\", which cmd does not understand. The URL
        // is checked above to hold none of cmd's special characters, so passing it verbatim is safe.
        windowsVerbatimArguments: command === 'cmd',
      })
      const grace = setTimeout(settle, graceMs, true)
      function settle(opened: boolean): void {
        clearTimeout(grace)
        child.unref()
        resolvePromise(opened)
      }
      child.once('error', () => settle(false))
      child.once('exit', (code) => settle(code === 0))
    } catch {
      resolvePromise(false)
    }
  })
}
