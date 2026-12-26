import type { FileDiffMetadata } from '@pierre/diffs'
import type { CitedLine } from '../pr-summary/changed-lines.ts'
import { guideBlock } from './guide-jump.ts'

export function clearGuideBlock(node: HTMLElement) {
  for (const cell of node.shadowRoot?.querySelectorAll('[data-guide-line]') ?? []) {
    cell.removeAttribute('data-guide-line')
  }
}

/** Resolve the block once per diff, then paint just the mounted rows on each virtual scroll. */
export function guideHighlight(cited: CitedLine) {
  let previous: FileDiffMetadata | undefined
  let block: ReturnType<typeof guideBlock> = null
  return {
    cited,
    paint(node: HTMLElement, diff: FileDiffMetadata) {
      clearGuideBlock(node)
      if (diff !== previous) {
        previous = diff
        block = guideBlock(diff, cited)
      }
      if (block === null) return
      const column = node.shadowRoot?.querySelector(`code[data-${cited.side}], code[data-unified]`)
      if (!column) return

      // In unified view context rows carry the new number and the old one as data-alt-line.
      // The gutter and the code always share an index, even when the numbers diverge.
      const old = cited.side === 'deletions'
      const useOldNumber = old && column.hasAttribute('data-unified')
      const opposite = old ? 'change-addition' : 'change-deletion'
      const marked = new Map<string, string>()
      for (const row of column.querySelectorAll<HTMLElement>('[data-line]')) {
        if (row.dataset.lineType === opposite) continue
        const number = Number((useOldNumber ? row.dataset.altLine : undefined) ?? row.dataset.line)
        if (number < block.startLine || number > block.endLine) continue
        const flags = []
        if (number === block.startLine) flags.push('start')
        if (number === cited.line) flags.push('cited')
        if (number === block.endLine) flags.push('end')
        const value = flags.join(' ')
        row.dataset.guideLine = value
        marked.set(row.dataset.lineIndex ?? '', value)
      }
      for (const cell of column.querySelectorAll<HTMLElement>('[data-column-number]')) {
        const value = marked.get(cell.dataset.lineIndex ?? '')
        if (value !== undefined) cell.dataset.guideLine = value
      }
    },
  }
}
