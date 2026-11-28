// Works around a diff engine bug (@pierre/diffs 1.7.2, ResizeManager.setup). In split view
// an annotation row has a cell in each column, and the engine keeps their heights equal.
// When only one cell's content is re-rendered (a composer or a new thread next to an
// existing thread on the other side), setup keeps the replaced, detached element as that
// column's child: the rows stop matching heights and every resize logs
// "Couldn't find a column". After each setup this points the column at its current child.
// Remove once the engine updates both children itself.
import { ResizeManager } from '@pierre/diffs'

interface AnnotationColumn {
  container: HTMLElement
  child: HTMLElement
  childHeight: number
}

interface AnnotationPair {
  type: 'annotations'
  column1: AnnotationColumn
  column2: AnnotationColumn
}

interface ManagerInternals {
  observedNodes: Map<Element, { type: string }>
  observe(element: Element): void
  applyNewHeight(item: AnnotationPair, height: number): void
}

let installed = false

export function installAnnotationResizeFix(): void {
  if (installed) return
  const prototype = ResizeManager.prototype as unknown as ManagerInternals & {
    setup: (this: ManagerInternals, ...args: unknown[]) => void
  }
  const setup = prototype.setup
  if (
    typeof setup !== 'function' ||
    typeof prototype.observe !== 'function' ||
    typeof prototype.applyNewHeight !== 'function'
  ) {
    return
  }
  installed = true
  prototype.setup = function patchedSetup(this: ManagerInternals, ...args: unknown[]) {
    setup.apply(this, args)
    if (!(this.observedNodes instanceof Map)) return
    for (const [element, entry] of this.observedNodes) {
      if (entry.type !== 'annotations' || !(element instanceof HTMLElement)) continue
      const pair = entry as AnnotationPair
      for (const column of [pair.column1, pair.column2]) {
        if (column.child === element || element.parentElement !== column.container) continue
        column.child = element
        column.childHeight = element.getBoundingClientRect().height
        this.observe(element)
        this.applyNewHeight(pair, Math.max(pair.column1.childHeight, pair.column2.childHeight))
      }
    }
  }
}
