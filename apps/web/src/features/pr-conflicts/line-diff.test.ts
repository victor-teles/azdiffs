import { describe, expect, test } from 'bun:test'
import { diffArrays } from 'diff'
import { ANCHOR_THRESHOLD, type LineChange, lineDiff, uniqueAnchors } from './line-diff.ts'
import { merge3 } from './merge3.ts'

// Hand-written fixtures only: no real organization, person, or code.

/** Both versions rebuilt from the runs: kept + removed is `a`, kept + added is `b`. */
function sides(changes: readonly LineChange[]): { a: string[]; b: string[] } {
  const a: string[] = []
  const b: string[] = []
  for (const change of changes) {
    expect(change.count).toBe(change.value.length)
    if (!change.added) a.push(...change.value)
    if (!change.removed) b.push(...change.value)
  }
  return { a, b }
}

/** A lockfile-shaped file: one entry of five lines per package, with each package's version. */
function lockfile(count: number, version: (index: number) => string): string[] {
  const lines = ['{', '  "packages": {']
  for (let index = 0; index < count; index++) {
    const v = version(index)
    lines.push(
      `    "node_modules/pkg-${index}": {`,
      `      "version": "${v}",`,
      `      "resolved": "https://registry.example.test/pkg-${index}-${v}.tgz",`,
      '      "license": "MIT"',
      '    },',
    )
  }
  lines.push('  }', '}')
  return lines
}

describe('lineDiff', () => {
  test('small inputs are the plain Myers diff', () => {
    const a = ['one', 'two', 'three', 'two', 'four']
    const b = ['one', 'three', 'two', 'five', 'four']
    const expected = diffArrays(a, b).map((change) => ({
      value: change.value,
      count: change.count,
      added: change.added === true,
      removed: change.removed === true,
    }))
    expect(lineDiff(a, b)).toEqual(expected)
  })

  test('large inputs rebuild both versions exactly', () => {
    const a = lockfile(800, () => '1.0.0')
    const b = lockfile(800, (index) => (index % 7 === 0 ? '2.0.0' : '1.0.0'))
    expect(a.length + b.length).toBeGreaterThan(ANCHOR_THRESHOLD)
    const changes = lineDiff(a, b)
    expect(sides(changes)).toEqual({ a, b })
    // Only the changed packages' version and resolved lines differ.
    const removed = changes.filter((change) => change.removed).flatMap((change) => change.value)
    expect(removed.length).toBe(Math.ceil(800 / 7) * 2)
    // Runs of one kind are merged.
    for (let index = 1; index < changes.length; index++) {
      const [x, y] = [changes[index - 1], changes[index]]
      expect(x?.added === y?.added && x?.removed === y?.removed).toBe(false)
    }
  })

  test('large inputs with moved and repeated lines still rebuild both versions', () => {
    const a = Array.from({ length: 1500 }, (_, index) =>
      index % 10 === 0 ? '},' : `line ${index}`,
    )
    const b = [...a.slice(700), ...a.slice(0, 700).filter((_, index) => index % 3 !== 0), 'tail']
    expect(sides(lineDiff(a, b))).toEqual({ a, b })
  })

  test('a lockfile merge finds the same conflicts as before, fast', () => {
    const base = lockfile(6000, () => '1.0.0')
    const source = lockfile(6000, (index) => (index % 7 === 0 ? '2.0.0' : '1.0.0'))
    const target = lockfile(6000, (index) =>
      index % 7 === 0 || index % 11 === 0 ? '3.0.0' : '1.0.0',
    )
    const started = performance.now()
    const regions = merge3(base, source, target)
    expect(performance.now() - started).toBeLessThan(1500)
    const conflicts = regions.filter((region) => region.kind === 'conflict')
    // Every package both branches bumped differently is a conflict of its own.
    expect(conflicts.length).toBe(Math.ceil(6000 / 7))
    for (const conflict of conflicts) {
      expect(conflict.source[0]).toContain('2.0.0')
      expect(conflict.target[0]).toContain('3.0.0')
    }
  })
})

describe('uniqueAnchors', () => {
  test('keeps lines unique in both, in the same order', () => {
    const a = ['x', 'a', 'b', 'x', 'c', 'd']
    const b = ['c', 'a', 'x', 'b', 'd']
    // `x` repeats in `a`; `c` moved before `a` and `b`, so the longest ordered run is a, b, d.
    expect(uniqueAnchors(a, b)).toEqual([
      [1, 1],
      [2, 3],
      [5, 4],
    ])
  })
})
