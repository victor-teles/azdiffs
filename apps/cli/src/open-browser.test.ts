import { describe, expect, test } from 'bun:test'
import { browserCommand, openBrowser, spawnDetached } from './open-browser.ts'

const URL = 'http://127.0.0.1:4747/contoso/Big%20Project/_git/api/pullrequest/1'

describe('browserCommand', () => {
  test('uses a fixed executable per platform with the URL as one argument', () => {
    expect(browserCommand('darwin', URL)).toEqual({ command: 'open', args: [URL] })
    expect(browserCommand('win32', URL)).toEqual({
      command: 'cmd',
      args: ['/c', 'start', '""', URL],
    })
    expect(browserCommand('linux', URL)).toEqual({ command: 'xdg-open', args: [URL] })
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
  test('resolves true once a real executable starts', async () => {
    expect(await spawnDetached(process.execPath, ['--version'])).toBe(true)
  })

  test('resolves false for a missing executable', async () => {
    expect(await spawnDetached('azdiffs-no-such-executable', [])).toBe(false)
  })
})
