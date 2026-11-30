import { describe, expect, test } from 'bun:test'
import { browserCommands, browserPlatform, openBrowser, spawnDetached } from './open-browser.ts'

const URL = 'http://127.0.0.1:4747/contoso/Big%20Project/_git/api/pullrequest/1'

describe('browserPlatform', () => {
  test('tells WSL from Linux by the kernel release', () => {
    expect(browserPlatform('linux', '6.6.87.2-microsoft-standard-WSL2')).toBe('wsl')
    expect(browserPlatform('linux', '4.4.0-19041-Microsoft')).toBe('wsl')
    expect(browserPlatform('linux', '6.8.0-45-generic')).toBe('linux')
    expect(browserPlatform('darwin', '23.5.0')).toBe('darwin')
  })
})

describe('browserCommands', () => {
  test('uses a fixed executable per platform with the URL as one argument', () => {
    expect(browserCommands('darwin', URL)).toEqual([{ command: 'open', args: [URL] }])
    expect(browserCommands('win32', URL)).toEqual([
      { command: 'cmd', args: ['/c', 'start', '""', URL] },
    ])
    expect(browserCommands('linux', URL)).toEqual([{ command: 'xdg-open', args: [URL] }])
  })

  test('asks Windows for the browser on WSL, then falls back to xdg-open', () => {
    expect(browserCommands('wsl', URL)).toEqual([
      { command: 'rundll32.exe', args: ['url.dll,FileProtocolHandler', URL] },
      { command: 'xdg-open', args: [URL] },
    ])
  })
})

describe('openBrowser', () => {
  test('passes the platform command to the spawner', async () => {
    const calls: Array<[string, string[]]> = []
    const opened = await openBrowser(URL, 'linux', async (command, args) => {
      calls.push([command, args])
      return true
    })
    expect(opened).toBe(true)
    expect(calls).toEqual([['xdg-open', [URL]]])
  })

  test('tries the next command when one fails', async () => {
    const commands: string[] = []
    const opened = await openBrowser(URL, 'wsl', async (command) => {
      commands.push(command)
      return command === 'xdg-open'
    })
    expect(opened).toBe(true)
    expect(commands).toEqual(['rundll32.exe', 'xdg-open'])
  })

  test('reports failure instead of throwing', async () => {
    expect(await openBrowser(URL, 'linux', async () => false)).toBe(false)
  })

  test('refuses URLs that are not plain http(s) or carry shell metacharacters', async () => {
    let spawned = false
    const spawner = async (): Promise<boolean> => {
      spawned = true
      return true
    }
    for (const url of [
      'file:///etc/passwd',
      'http://x/a&calc',
      'http://x/"a"',
      'http://x/ a',
      '-a',
    ]) {
      expect(await openBrowser(url, 'win32', spawner)).toBe(false)
    }
    expect(spawned).toBe(false)
  })
})

describe('spawnDetached', () => {
  test('resolves true when the executable exits cleanly', async () => {
    expect(await spawnDetached(process.execPath, ['--version'])).toBe(true)
  })

  test('resolves true when the executable is still running after the grace period', async () => {
    const idle = ['-e', 'setTimeout(() => {}, 1000)']
    expect(await spawnDetached(process.execPath, idle, 50)).toBe(true)
  })

  test('resolves false when the executable exits with an error', async () => {
    expect(await spawnDetached(process.execPath, ['-e', 'process.exit(3)'])).toBe(false)
  })

  test('resolves false for a missing executable', async () => {
    expect(await spawnDetached('azdiffs-no-such-executable', [])).toBe(false)
  })
})
