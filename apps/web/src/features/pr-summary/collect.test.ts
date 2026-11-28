import { describe, expect, test } from 'bun:test'
import type { ChangedFile, ChangeSet } from '../pr-files/change-set.ts'
import type { Source } from '../pr-files/use-file-contents.ts'
import {
  COLLECT_CONCURRENCY,
  collectPatch,
  MAX_FILE_PATCH_BYTES,
  MAX_PATCH_BYTES,
} from './collect.ts'

// Hand-written fixtures only: no real organization, person, or code.

const encoder = new TextEncoder()

function file(path: string, extra: Partial<ChangedFile> = {}): ChangedFile {
  const change = extra.change ?? 'modified'
  return {
    path,
    change,
    changeTrackingId: 1,
    ...(change === 'deleted' ? {} : { objectId: `new:${path}` }),
    ...(change === 'added' ? {} : { originalObjectId: `old:${path}` }),
    ...extra,
  }
}

function changeSet(files: ChangedFile[]): ChangeSet {
  return { baseCommit: 'b'.repeat(40), targetCommit: 'c'.repeat(40), files }
}

/** Serves `blob:<id>` versions from a map; records the keys asked for, and concurrency. */
function store(blobs: Record<string, string | Uint8Array>) {
  const asked: string[] = []
  let inFlight = 0
  let maxInFlight = 0
  const load = async (key: string, source: Source): Promise<Uint8Array> => {
    asked.push(key)
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    await Bun.sleep(1)
    inFlight--
    const id = source.kind === 'blob' ? source.objectId : key
    const value = blobs[id]
    if (value === undefined) throw new Error(`no version ${id}`)
    return typeof value === 'string' ? encoder.encode(value) : value
  }
  return { load, asked, maxInFlight: () => maxInFlight }
}

describe('collectPatch', () => {
  test('one unified diff per file in change-set order; a rename names both paths', async () => {
    const files = [
      file('src/a.ts'),
      file('src/new-name.ts', { change: 'renamed', originalPath: 'src/old-name.ts' }),
      file('src/added.ts', { change: 'added' }),
      file('src/gone.ts', { change: 'deleted' }),
    ]
    const { load } = store({
      'old:src/a.ts': 'one\ntwo\n',
      'new:src/a.ts': 'one\nTWO\n',
      'old:src/new-name.ts': 'same\n',
      'new:src/new-name.ts': 'same\nmore\n',
      'new:src/added.ts': 'hello\n',
      'old:src/gone.ts': 'bye\n',
    })
    const result = await collectPatch({ changeSet: changeSet(files), load })
    expect(result.files).toEqual({ included: 4, total: 4 })
    expect(result.skipped).toEqual([])
    expect(result.patch).toBe(
      [
        '--- a/src/a.ts',
        '+++ b/src/a.ts',
        '@@ -1,2 +1,2 @@',
        ' one',
        '-two',
        '+TWO',
        '--- a/src/old-name.ts',
        '+++ b/src/new-name.ts',
        '@@ -1,1 +1,2 @@',
        ' same',
        '+more',
        '--- /dev/null',
        '+++ b/src/added.ts',
        '@@ -0,0 +1,1 @@',
        '+hello',
        '--- a/src/gone.ts',
        '+++ /dev/null',
        '@@ -1,1 +0,0 @@',
        '-bye',
        '',
      ].join('\n'),
    )
  })

  test('generated, binary, unloadable and oversized files are left out with their reason', async () => {
    const big = Array.from({ length: 6000 }, (_, index) => `line ${index}`).join('\n')
    const files = [
      file('bun.lock'),
      file('dist/app.js'),
      file('img/logo.png'),
      file('src/missing.ts'),
      file('src/huge.ts'),
      file('src/ok.ts'),
    ]
    const { load, asked } = store({
      'old:img/logo.png': new Uint8Array([137, 80, 0, 1]),
      'new:img/logo.png': new Uint8Array([137, 80, 0, 2]),
      'new:src/missing.ts': 'x\n',
      'old:src/huge.ts': '',
      'new:src/huge.ts': big,
      'old:src/ok.ts': 'a\n',
      'new:src/ok.ts': 'b\n',
    })
    const result = await collectPatch({ changeSet: changeSet(files), load })
    expect(result.skipped).toEqual([
      { path: 'bun.lock', reason: 'generated' },
      { path: 'dist/app.js', reason: 'generated' },
      { path: 'img/logo.png', reason: 'binary' },
      { path: 'src/missing.ts', reason: 'unavailable' },
      { path: 'src/huge.ts', reason: 'too-large' },
    ])
    expect(result.files).toEqual({ included: 1, total: 6 })
    expect(result.patch).toContain('+++ b/src/ok.ts')
    expect(encoder.encode(big).byteLength).toBeGreaterThan(MAX_FILE_PATCH_BYTES)
    // Generated files are never loaded.
    expect(asked.some((key) => key.includes('bun.lock') || key.includes('dist/'))).toBe(false)
  })

  test('the 300 KB budget: files from the first that does not fit on are left out', async () => {
    // Each file's diff is a bit over 30 KB: ten fit, the eleventh does not.
    const body = (seed: number) =>
      Array.from({ length: 1000 }, (_, index) => `${seed}-${index}-${'x'.repeat(24)}`).join('\n')
    const files = Array.from({ length: 14 }, (_, index) =>
      file(`src/f${String(index).padStart(2, '0')}.ts`, {
        change: 'added',
      }),
    )
    const blobs: Record<string, string> = {}
    for (const [index, entry] of files.entries()) blobs[`new:${entry.path}`] = body(index)
    blobs['new:src/f12.ts'] = 'tiny\n'
    const { load, maxInFlight } = store(blobs)
    const result = await collectPatch({ changeSet: changeSet(files), load })
    expect(encoder.encode(result.patch).byteLength).toBeLessThanOrEqual(MAX_PATCH_BYTES)
    const included = result.files.included
    expect(included).toBeGreaterThan(5)
    expect(included).toBeLessThan(14)
    // Order is kept: the left-out files are exactly the tail, even the tiny one after the cut.
    expect(result.skipped).toEqual(
      files.slice(included).map((entry) => ({ path: entry.path, reason: 'over-budget' })),
    )
    expect(maxInFlight()).toBeLessThanOrEqual(COLLECT_CONCURRENCY)
  })

  test('aborting stops the collection', async () => {
    const controller = new AbortController()
    const files = [file('src/a.ts'), file('src/b.ts')]
    const pending = collectPatch({
      changeSet: changeSet(files),
      load: () => new Promise(() => {}),
      signal: controller.signal,
    })
    controller.abort()
    await expect(pending).rejects.toBeDefined()
  })
})
