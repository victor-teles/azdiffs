// Places one behavior's steps and links as a small map (pure): stable ranks from the links'
// direction, step order within a rank, orthogonal connectors with room for their labels.
// Every group with a link is drawn. A drawing where all labels are readable and the width is
// enough comes first; else some labels are left out (the step's details say every relation),
// and at last the map is wider than its place and scrolls. No coordinate comes from the AI tool.
import type { GuideGroup, GuideLink, Relation } from './guide.ts'

export const NODE_WIDTH = 176
export const NODE_HEIGHT = 88
const LABEL_HEIGHT = 16
/** Between two neighbors of a rank: steps, or the lanes of connectors that pass it by. */
const SLOT_GAP = 20
const LANE = 8
/** The gap between two ranks: around the labels, between two turns, before the arrow. */
const LABEL_MARGIN = 8
const TURN_GAP = 10
const ARROW_ROOM = 14
/** Two parallel lines closer than this read as one. */
export const LINE_CLEARANCE = 6

export interface Point {
  x: number
  y: number
}

export interface Box extends Point {
  width: number
  height: number
}

export interface MapNode extends Box {
  stepId: string
}

export interface MapConnector {
  id: string
  from: string
  to: string
  /** Two links between the same steps share one line. */
  relations: Relation[]
  /** From the edge of one step to the edge of the other, turning at right angles. */
  points: Point[]
  /** Null where it would cover something else. */
  label: Box | null
}

export interface MapLayout {
  /** `across`: ranks from left to right; `down`: from top to bottom. */
  direction: 'across' | 'down'
  width: number
  height: number
  nodes: MapNode[]
  connectors: MapConnector[]
}

/** The map of a group for `width` pixels; null when nothing in it is linked. */
export function layoutMap(
  group: Pick<GuideGroup, 'steps' | 'links'>,
  width: number,
  labelWidth: (relations: readonly Relation[]) => number,
): MapLayout | null {
  // A step without links has no place on a map; the list of files has it.
  const linked = new Set(group.links.flatMap(({ from, to }) => [from, to]))
  const ids = group.steps.map((step) => step.id).filter((id) => linked.has(id))
  if (ids.length === 0) return null
  const edges = withoutCycles(ids, mergeLinks(group.links))
  const ranks = rankSteps(ids, edges)
  const [across, down] = (['across', 'down'] as const).map((direction) =>
    place({ ids, edges, ranks, direction, labelWidth }),
  ) as [Placed, Placed]
  const fits = ({ layout }: Placed) => layout.width <= width
  const placed = [across, down]
  const chosen =
    placed.find((entry) => entry.clean && fits(entry)) ??
    placed.find(fits) ??
    (across.layout.width < down.layout.width ? across : down)
  return chosen.layout
}

interface Edge {
  id: string
  from: string
  to: string
  relations: Relation[]
  /** Placed against its direction, to break a cycle; it is still drawn the way it points. */
  reversed: boolean
}

function mergeLinks(links: readonly GuideLink[]): Edge[] {
  const edges = new Map<string, Edge>()
  for (const { from, to, relation } of links) {
    const id = `${from}>${to}`
    const edge = edges.get(id)
    if (edge === undefined) edges.set(id, { id, from, to, relations: [relation], reversed: false })
    else edge.relations.push(relation)
  }
  return [...edges.values()]
}

/** Turns every edge that leads back to where a walk came from, so the ranks have an order. */
function withoutCycles(ids: readonly string[], edges: readonly Edge[]): Edge[] {
  const back = new Set<Edge>()
  const done = new Set<string>()
  const walk = (id: string, trail: ReadonlySet<string>) => {
    if (done.has(id)) return
    const here = new Set(trail).add(id)
    for (const edge of edges) {
      if (edge.from !== id) continue
      if (here.has(edge.to)) back.add(edge)
      else walk(edge.to, here)
    }
    done.add(id)
  }
  // From where nothing leads to first: there a walk follows the links the way they are meant.
  const targets = new Set(edges.map((edge) => edge.to))
  for (const id of ids) if (!targets.has(id)) walk(id, new Set())
  for (const id of ids) walk(id, new Set())
  return edges.map((edge) =>
    back.has(edge) ? { ...edge, from: edge.to, to: edge.from, reversed: true } : edge,
  )
}

/**
 * Each step's rank: one more than the highest rank that leads to it, 0 when nothing does.
 * The links must have no cycle.
 */
export function rankSteps(
  ids: readonly string[],
  edges: readonly Pick<Edge, 'from' | 'to'>[],
): Map<string, number> {
  const ranks = new Map<string, number>()
  while (ranks.size < ids.length) {
    const before = ranks.size
    for (const id of ids) {
      if (ranks.has(id)) continue
      const sources = edges.filter((edge) => edge.to === id).map((edge) => ranks.get(edge.from))
      if (sources.includes(undefined)) continue
      ranks.set(id, Math.max(-1, ...(sources as number[])) + 1)
    }
    if (ranks.size === before) throw new Error('The links form a cycle')
  }
  return ranks
}

// --- placement ---------------------------------------------------------------------
// Computed once for both directions: `main` runs from rank to rank, `cross` along a rank.

interface PlaceInput {
  ids: readonly string[]
  edges: readonly Edge[]
  ranks: ReadonlyMap<string, number>
  direction: MapLayout['direction']
  labelWidth: (relations: readonly Relation[]) => number
}

/** An edge's cross positions: where it leaves its step, each lane it passes, where it arrives. */
interface Route {
  edge: Edge
  firstRank: number
  stops: number[]
}

/** A route's way through one gap. */
interface Crossing {
  route: Route
  /** Index of the stop it starts at; it ends at the next one. */
  at: number
}

interface Placed {
  layout: MapLayout
  /** Every line and every label can be told from the others. */
  clean: boolean
}

function place({ ids, edges, ranks, direction, labelWidth }: PlaceInput): Placed {
  const across = direction === 'across'
  const nodeMain = across ? NODE_WIDTH : NODE_HEIGHT
  const nodeCross = across ? NODE_HEIGHT : NODE_WIDTH
  const labelMain = (edge: Edge) => (across ? labelWidth(edge.relations) : LABEL_HEIGHT)
  const rankOf = (id: string) => ranks.get(id) as number
  const rankCount = Math.max(...ids.map(rankOf)) + 1

  const { centers, crossSize } = placeSlots(ids, edges, rankOf, rankCount, nodeCross)
  const routes = routeEdges(edges, rankOf, centers, nodeCross, across)

  // Each gap is as wide as its labels and turns need; that fixes where every rank starts.
  const rankStart: number[] = [0]
  const turnAt = new Map<Crossing, number>()
  const crossingsByGap: Crossing[][] = []
  let clean = true
  for (let gap = 0; gap < rankCount - 1; gap++) {
    const crossings = routes
      .filter((route) => route.firstRank <= gap && gap < route.firstRank + route.stops.length - 1)
      .map((route) => ({ route, at: gap - route.firstRank }))
    let turns = orderTurns(crossings)
    if (!turns.clean) turns = orderTurns(shiftEnds(crossings))
    clean &&= turns.clean
    crossingsByGap.push(crossings)
    const labels = crossings.filter((crossing) => crossing.at === 0)
    const labelRoom = Math.max(0, ...labels.map(({ route }) => labelMain(route.edge)))
    const gapStart = (rankStart[gap] as number) + nodeMain
    const turnStart = gapStart + LABEL_MARGIN + labelRoom + LABEL_MARGIN
    for (const [index, crossing] of turns.order.entries()) {
      turnAt.set(crossing, turnStart + index * TURN_GAP)
    }
    rankStart.push(turnStart + Math.max(0, turns.order.length - 1) * TURN_GAP + ARROW_ROOM)
  }

  const toPoint = (main: number, cross: number): Point =>
    across ? { x: main, y: cross } : { x: cross, y: main }
  const toBox = (main: number, cross: number, mainSize: number, box: number): Box => ({
    ...toPoint(main, cross - box / 2),
    width: across ? mainSize : box,
    height: across ? box : mainSize,
  })

  const nodes = ids.map((stepId) => ({
    stepId,
    ...toBox(
      rankStart[rankOf(stepId)] as number,
      centers.get(stepId) as number,
      nodeMain,
      nodeCross,
    ),
  }))
  const drawn = routes.map((route) => {
    const { edge, firstRank, stops } = route
    const start = (rankStart[firstRank] as number) + nodeMain
    const points = [toPoint(start, stops[0] as number)]
    for (let at = 0; at < stops.length - 1; at++) {
      const crossing = crossingsByGap[firstRank + at]?.find((entry) => entry.route === route)
      const turn = crossing === undefined ? undefined : turnAt.get(crossing)
      if (turn === undefined) continue
      points.push(toPoint(turn, stops[at] as number), toPoint(turn, stops[at + 1] as number))
    }
    points.push(toPoint(rankStart[rankOf(edge.to)] as number, stops.at(-1) as number))
    const size = labelMain(edge)
    const label = toBox(
      start + LABEL_MARGIN,
      stops[0] as number,
      size,
      across ? LABEL_HEIGHT : labelWidth(edge.relations),
    )
    const { id, from, to, relations, reversed } = edge
    return reversed
      ? { id, from: to, to: from, relations, points: points.reverse(), label }
      : { id, from, to, relations, points, label }
  })
  const mainSize = (rankStart.at(-1) as number) + nodeMain
  const size = across
    ? { width: mainSize, height: crossSize }
    : { width: crossSize, height: mainSize }
  const connectors = withClearLabels(drawn, nodes, size)
  return {
    layout: { direction, ...size, nodes, connectors },
    clean: clean && connectors.every((connector) => connector.label !== null),
  }
}

/** Cross centers: a rank holds its steps in order, then a lane per edge that passes it by. */
function placeSlots(
  ids: readonly string[],
  edges: readonly Edge[],
  rankOf: (id: string) => number,
  rankCount: number,
  nodeCross: number,
): { centers: Map<string, number>; crossSize: number } {
  const slots = Array.from({ length: rankCount }, (_, rank) => [
    ...ids.filter((id) => rankOf(id) === rank).map((key) => ({ key, size: nodeCross })),
    ...edges
      .filter((edge) => rankOf(edge.from) < rank && rank < rankOf(edge.to))
      .map((edge) => ({ key: laneKey(edge, rank), size: LANE })),
  ])
  const extents = slots.map((rank) =>
    rank.reduce((sum, slot) => sum + slot.size + SLOT_GAP, -SLOT_GAP),
  )
  const crossSize = Math.max(...extents)
  const centers = new Map<string, number>()
  for (const [rank, rankSlots] of slots.entries()) {
    let offset = (crossSize - (extents[rank] as number)) / 2
    for (const { key, size } of rankSlots) {
      centers.set(key, Math.round(offset + size / 2))
      offset += size + SLOT_GAP
    }
  }
  return { centers, crossSize }
}

function laneKey(edge: Edge, rank: number): string {
  return `${edge.id}@${rank}`
}

/** Spreads the edges along their steps' sides, in the order of what is at their other end. */
function routeEdges(
  edges: readonly Edge[],
  rankOf: (id: string) => number,
  centers: ReadonlyMap<string, number>,
  nodeCross: number,
  across: boolean,
): Route[] {
  const slotAt = (edge: Edge, rank: number) => {
    if (rank === rankOf(edge.from)) return centers.get(edge.from) as number
    if (rank === rankOf(edge.to)) return centers.get(edge.to) as number
    return centers.get(laneKey(edge, rank)) as number
  }
  /** Where `edge` meets the side of `id`, among the `siblings` on that side. */
  const portOf = (id: string, edge: Edge, siblings: readonly Edge[], rank: number) => {
    const ordered = [...siblings].sort((a, b) => slotAt(a, rank) - slotAt(b, rank))
    const spacing =
      ordered.length < 2 ? 0 : Math.min(across ? 24 : 60, (nodeCross - 16) / (ordered.length - 1))
    const index = ordered.indexOf(edge) - (ordered.length - 1) / 2
    return Math.round((centers.get(id) as number) + index * spacing)
  }
  return edges.map((edge) => {
    const firstRank = rankOf(edge.from)
    const lastRank = rankOf(edge.to)
    const stops = [
      portOf(
        edge.from,
        edge,
        edges.filter((other) => other.from === edge.from),
        firstRank + 1,
      ),
    ]
    for (let rank = firstRank + 1; rank < lastRank; rank++) stops.push(slotAt(edge, rank))
    stops.push(
      portOf(
        edge.to,
        edge,
        edges.filter((other) => other.to === edge.to),
        lastRank - 1,
      ),
    )
    // A step of a few pixels would look like a kink, not like a turn.
    for (const [index, stop] of stops.entries()) {
      const previous = stops[index - 1]
      if (previous !== undefined && Math.abs(stop - previous) < LINE_CLEARANCE) {
        stops[index] = previous
      }
    }
    return { edge, firstRank, stops }
  })
}

const startOf = ({ route, at }: Crossing) => route.stops[at] as number
const endOf = ({ route, at }: Crossing) => route.stops[at + 1] as number

/**
 * The order in which a gap's lines turn, first to last. A line must leave its start level
 * before another one arrives on it, or the two would run on top of each other; among the
 * free ones the order that crosses least goes first. Not clean when two lines wait for each
 * other: then they do run on top of each other for a moment.
 */
function orderTurns(crossings: readonly Crossing[]): { order: Crossing[]; clean: boolean } {
  const turning = crossings
    .filter((crossing) => startOf(crossing) !== endOf(crossing))
    .sort((a, b) => {
      const down = (crossing: Crossing) => endOf(crossing) > startOf(crossing)
      if (down(a) !== down(b)) return down(a) ? -1 : 1
      return down(a) ? startOf(b) - startOf(a) : startOf(a) - startOf(b)
    })
  const touches = (a: number, b: number) => Math.abs(a - b) < LINE_CLEARANCE
  let clean = true
  // A straight line never leaves its level.
  for (const straight of crossings) {
    if (startOf(straight) !== endOf(straight)) continue
    if (turning.some((crossing) => touches(startOf(straight), endOf(crossing)))) clean = false
  }
  const order: Crossing[] = []
  while (turning.length > 0) {
    const free = turning.findIndex((crossing) =>
      turning.every((other) => other === crossing || !touches(startOf(other), endOf(crossing))),
    )
    if (free === -1) clean = false
    order.push(...turning.splice(Math.max(0, free), 1))
  }
  return { order, clean }
}

/** Moves where the turning lines arrive a little, so none lands on a level another one uses. */
function shiftEnds(crossings: readonly Crossing[]): readonly Crossing[] {
  for (const crossing of crossings) {
    if (startOf(crossing) === endOf(crossing)) continue
    crossing.route.stops[crossing.at + 1] = endOf(crossing) + LINE_CLEARANCE + 1
  }
  return crossings
}

/** Leaves out each label that is outside the map or covers a step, another label or line. */
function withClearLabels(
  connectors: readonly (MapConnector & { label: Box })[],
  nodes: readonly MapNode[],
  { width, height }: { width: number; height: number },
): MapConnector[] {
  const kept: Box[] = []
  return connectors.map((connector) => {
    const { id, label } = connector
    const inside =
      label.x >= 0 &&
      label.y >= 0 &&
      label.x + label.width <= width &&
      label.y + label.height <= height
    const taken = [
      ...kept,
      ...nodes,
      ...connectors
        .filter((other) => other.id !== id)
        .flatMap(({ points }) => segmentBoxes(points)),
    ]
    if (!inside || taken.some((box) => overlaps(label, box))) return { ...connector, label: null }
    kept.push(label)
    return connector
  })
}

/** Each straight piece of a connector as a box (zero wide or zero high). */
export function segmentBoxes(points: readonly Point[]): Box[] {
  return points.slice(1).map((point, index) => {
    const previous = points[index] as Point
    return {
      x: Math.min(previous.x, point.x),
      y: Math.min(previous.y, point.y),
      width: Math.abs(point.x - previous.x),
      height: Math.abs(point.y - previous.y),
    }
  })
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

const CORNER = 8

/** The connector's SVG path, with rounded turns. */
export function connectorPath(points: readonly Point[]): string {
  const [first, ...rest] = points as [Point, ...Point[]]
  let path = `M${first.x} ${first.y}`
  for (const [index, corner] of rest.entries()) {
    const next = rest[index + 1]
    if (next === undefined) return `${path}L${corner.x} ${corner.y}`
    const previous = points[index] as Point
    const radius = Math.min(CORNER, distance(previous, corner) / 2, distance(corner, next) / 2)
    const before = towards(corner, previous, radius)
    const after = towards(corner, next, radius)
    path += `L${before.x} ${before.y}Q${corner.x} ${corner.y} ${after.x} ${after.y}`
  }
  return path
}

/** The arrow head at the end of a connector, pointing the way its last piece runs. */
export function arrowPath(points: readonly Point[]): string {
  const tip = points.at(-1) as Point
  const base = towards(tip, points.at(-2) as Point, 6)
  const horizontal = base.y === tip.y
  const side = (offset: number) =>
    horizontal ? `${base.x} ${base.y + offset}` : `${base.x + offset} ${base.y}`
  return `M${tip.x} ${tip.y}L${side(-4)}L${side(4)}Z`
}

function distance(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
}

/** The point `length` away from `from` in the direction of `to` (on one axis). */
function towards(from: Point, to: Point, length: number): Point {
  return {
    x: from.x + Math.sign(to.x - from.x) * length,
    y: from.y + Math.sign(to.y - from.y) * length,
  }
}
