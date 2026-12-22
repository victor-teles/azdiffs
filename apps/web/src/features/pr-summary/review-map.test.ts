import { describe, expect, test } from 'bun:test'
import type { GuideLink, GuideStep, Relation } from './guide.ts'
import {
  arrowPath,
  type Box,
  connectorPath,
  LINE_CLEARANCE,
  layoutMap,
  type MapLayout,
  NODE_WIDTH,
  overlaps,
  rankSteps,
  segmentBoxes,
} from './review-map.ts'

const labelWidth = (relations: readonly Relation[]) => relations.join(' · ').length * 6 + 8

/** `graph(4, '0>1 1>2 3>1:tests')` */
function graph(count: number, links: string) {
  const steps: GuideStep[] = Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    label: `Step ${index}`,
    path: `src/${index}.ts`,
    reason: 'Changed.',
  }))
  return {
    steps,
    links: links
      .split(' ')
      .filter((link) => link.length > 0)
      .map((link): GuideLink => {
        const [ends = '', relation = 'calls'] = link.split(':')
        const [from, to] = ends.split('>')
        return { from: `s${from}`, to: `s${to}`, relation: relation as Relation }
      }),
  }
}

function drawn(count: number, links: string, width = 788): MapLayout {
  const result = layoutMap(graph(count, links), width, labelWidth)
  if (result.kind !== 'map') throw new Error(`not drawn: ${result.reason}`)
  return result.layout
}

const inflate = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
})

/** What a reader needs from any drawn map, whatever its shape. */
function expectReadable(layout: MapLayout): void {
  const bounds = { x: 0, y: 0, width: layout.width, height: layout.height }
  for (const box of [...layout.nodes, ...layout.connectors.map((entry) => entry.label)]) {
    expect(box.x).toBeGreaterThanOrEqual(bounds.x)
    expect(box.y).toBeGreaterThanOrEqual(bounds.y)
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.width)
    expect(box.y + box.height).toBeLessThanOrEqual(bounds.height)
  }
  for (const [index, node] of layout.nodes.entries()) {
    for (const other of layout.nodes.slice(index + 1)) expect(overlaps(node, other)).toBe(false)
    for (const { label, points } of layout.connectors) {
      expect(overlaps(node, label)).toBe(false)
      // Lines end at a step's edge and never run behind one.
      for (const piece of segmentBoxes(points)) {
        expect(overlaps(inflate(node, -1), inflate(piece, 0.5))).toBe(false)
      }
    }
  }
  for (const [index, connector] of layout.connectors.entries()) {
    const from = layout.nodes.find((node) => node.stepId === connector.from) as Box
    const to = layout.nodes.find((node) => node.stepId === connector.to) as Box
    const first = connector.points[0] as { x: number; y: number }
    const last = connector.points.at(-1) as { x: number; y: number }
    if (layout.direction === 'across') {
      expect([first.x, last.x]).toEqual([from.x + from.width, to.x])
    } else {
      expect([first.y, last.y]).toEqual([from.y + from.height, to.y])
    }
    for (const piece of segmentBoxes(connector.points)) {
      expect(piece.width === 0 || piece.height === 0).toBe(true)
    }
    for (const other of layout.connectors.slice(index + 1)) {
      expect(overlaps(connector.label, other.label)).toBe(false)
      // Two lines may cross, but never run on top of each other.
      for (const a of segmentBoxes(connector.points)) {
        for (const b of segmentBoxes(other.points)) {
          const parallel = (a.height === 0 && b.height === 0) || (a.width === 0 && b.width === 0)
          if (!parallel) continue
          const along = a.height === 0
          const apart = along ? Math.abs(a.y - b.y) : Math.abs(a.x - b.x)
          const shared = along
            ? Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
            : Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
          if (shared > 0) expect(apart).toBeGreaterThanOrEqual(LINE_CLEARANCE)
        }
      }
    }
  }
}

describe('rankSteps', () => {
  const ranks = (count: number, links: string) => {
    const { steps, links: edges } = graph(count, links)
    const result = rankSteps(
      steps.map((step) => step.id),
      edges,
    )
    return result === null ? null : steps.map((step) => result.get(step.id))
  }

  test('a step comes after everything that leads to it; loose steps start at the front', () => {
    expect(ranks(4, '0>1 1>2 3>1')).toEqual([0, 1, 2, 0])
    // Declared backwards, and with a shortcut: the longest way decides.
    expect(ranks(4, '3>2 2>1 1>0 3>0')).toEqual([3, 2, 1, 0])
    expect(ranks(3, '')).toEqual([0, 0, 0])
  })

  test('a cycle has no ranks, even next to an unrelated chain', () => {
    expect(ranks(2, '0>1 1>0')).toBeNull()
    expect(ranks(5, '0>1 2>3 3>4 4>2')).toBeNull()
  })
})

describe('layoutMap', () => {
  test('a short flow runs across, in step order, with its labels clear', () => {
    const layout = drawn(4, '0>1 1>2:supplies 3>1:tests')
    expect(layout.direction).toBe('across')
    expect(layout.width).toBeLessThanOrEqual(788)
    const [empty, clear, load, reset] = layout.nodes as unknown as [Box, Box, Box, Box]
    expect(empty.x).toBe(reset.x)
    expect(empty.y).toBeLessThan(reset.y)
    expect(clear.x).toBeGreaterThan(empty.x + NODE_WIDTH)
    expect(load.x).toBeGreaterThan(clear.x + NODE_WIDTH)
    expectReadable(layout)
    // The same group always looks the same.
    expect(drawn(4, '0>1 1>2:supplies 3>1:tests')).toEqual(layout)
  })

  test('a narrow pane gets the same flow from top to bottom, or the list', () => {
    const layout = drawn(3, '0>1 1>2', 420)
    expect(layout.direction).toBe('down')
    const [first, second, third] = layout.nodes as unknown as [Box, Box, Box]
    expect(first.y).toBeLessThan(second.y)
    expect(second.y).toBeLessThan(third.y)
    expectReadable(layout)
    expect(layoutMap(graph(3, '0>1 1>2'), NODE_WIDTH - 1, labelWidth)).toEqual({
      kind: 'list',
      reason: 'no-fit',
    })
  })

  test('steps without links stay on the map', () => {
    const layout = drawn(4, '0>1')
    expect(layout.nodes).toHaveLength(4)
    expectReadable(layout)
  })

  test('two relations between the same steps share one line and one label', () => {
    const layout = drawn(2, '0>1:calls 0>1:supplies')
    expect(layout.connectors).toHaveLength(1)
    expect(layout.connectors[0]?.relations).toEqual(['calls', 'supplies'])
    expectReadable(layout)
  })

  test('a connector that skips a rank passes beside the steps in between', () => {
    const layout = drawn(3, '0>1 1>2 0>2')
    expect(layout.connectors).toHaveLength(3)
    expectReadable(layout)
  })

  test('two flows that swap places do not merge', () => {
    expectReadable(drawn(4, '0>3 1>2'))
  })

  test('no links, a cycle and a dense group are shown as a list, with the reason', () => {
    const reason = (count: number, links: string) => {
      const result = layoutMap(graph(count, links), 788, labelWidth)
      return result.kind === 'list' ? result.reason : null
    }
    expect(reason(3, '')).toBe('no-links')
    expect(reason(2, '0>1 1>0')).toBe('cycle')
    expect(reason(9, '0>1')).toBe('dense')
    expect(reason(6, '0>1 0>2 0>3 0>4 0>5 1>2 1>3 1>4 1>5 2>3 2>4')).toBe('dense')
  })

  test('whatever is drawn is readable, at any width, and most small flows are drawn', () => {
    // A fixed sequence, so a failure can be reproduced.
    let seed = 7
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      // The low bits of this generator repeat quickly.
      return Math.floor(seed / 65536) % limit
    }
    let drawnCount = 0
    let sparse = 0
    for (let round = 0; round < 600; round++) {
      const count = 2 + random(7)
      const links = new Set<string>()
      for (let link = 0; link < 1 + random(10); link++) {
        const a = random(count)
        const b = random(count)
        if (a !== b) links.add(`${Math.min(a, b)}>${Math.max(a, b)}`)
      }
      if (links.size === 0) continue
      const width = [360, 480, 620, 788][random(4)] as number
      const result = layoutMap(graph(count, [...links].join(' ')), width, labelWidth)
      const small = count <= 4 && links.size <= 3 && width === 788
      if (small) sparse++
      if (result.kind === 'list') {
        expect(result.reason).toBe('no-fit')
        continue
      }
      if (small) drawnCount++
      expect(result.layout.width).toBeLessThanOrEqual(width)
      expectReadable(result.layout)
    }
    expect(sparse).toBeGreaterThan(20)
    expect(drawnCount / sparse).toBeGreaterThan(0.9)
  })
})

describe('paths', () => {
  test('turns are rounded and the arrow points where the line arrives', () => {
    const points = [
      { x: 0, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 60 },
      { x: 90, y: 60 },
    ]
    expect(connectorPath(points)).toBe('M0 10L32 10Q40 10 40 18L40 52Q40 60 48 60L90 60')
    expect(arrowPath(points)).toBe('M90 60L84 56L84 64Z')
    expect(
      arrowPath([
        { x: 5, y: 0 },
        { x: 5, y: 30 },
      ]),
    ).toBe('M5 30L1 24L9 24Z')
  })
})
