import { spawn } from 'node:child_process'

export interface BrowserCommand {
  command: string
  args: string[]
}

/** The fixed executable and argument list that opens `url` on each platform. No shell. */
export function browserCommand(platform: NodeJS.Platform, url: string): BrowserCommand {
  switch (platform) {
    case 'darwin':
      return { command: 'open', args: [url] }
    case 'win32':
      // `start` is a cmd built-in; the empty string is the window title it expects first.
      return { command: 'cmd', args: ['/c', 'start', '""', url] }
    default:
      return { command: 'xdg-open', args: [url] }
  }
}

export type Spawner = (command: string, args: string[]) => Promise<boolean>

/** Opens the default browser. Resolves false (never rejects) when it could not be started. */
export function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
  spawner: Spawner = spawnDetached,
): Promise<boolean> {
  if (!/^https?:\/\/[^\s"'^&|<>]+$/.test(url)) return Promise.resolve(false)
  const { command, args } = browserCommand(platform, url)
  return spawner(command, args)
}

/** Starts a detached child without a shell. Resolves false when it could not be started. */
export function spawnDetached(command: string, args: string[]): Promise<boolean> {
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
      child.once('error', () => resolvePromise(false))
      child.once('spawn', () => {
        child.unref()
        resolvePromise(true)
      })
    } catch {
      resolvePromise(false)
    }
  })
}
