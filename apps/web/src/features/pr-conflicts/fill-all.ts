// "Fill safe choices in all files" (Plan 013): for every unresolved content conflict, the safe
// decisions are added to the file's draft (decided blocks are never touched). Nothing is
// saved: each file still needs its review and Mark resolved.
import type { Conflict, ContentConflict } from '@azdiffs/azure-devops'
import { EMPTY_CHOICES, initialChoices, reduce } from './choices.ts'
import { type ConflictDraftStore, fromDraft, toDraft } from './drafts.ts'
import { conflictRegions, splitFile } from './merge3.ts'
import type { BlobText } from './queries.ts'
import { safeFills } from './safe.ts'

export interface FillAllResult {
  /** Blocks pre-filled. */
  filled: number
  /** Files that got at least one. */
  files: number
  /** Blocks still undecided after filling (left to the user). */
  left: number
}

export function contentFileKey(conflict: ContentConflict): string {
  return `${conflict.baseBlob ?? ''}:${conflict.sourceBlob}:${conflict.targetBlob}`
}

export async function fillAll(
  conflicts: readonly Conflict[],
  readBlob: (objectId: string) => Promise<BlobText>,
  store: ConflictDraftStore,
): Promise<FillAllResult> {
  const result: FillAllResult = { filled: 0, files: 0, left: 0 }
  for (const conflict of conflicts) {
    if (conflict.kind !== 'content' || conflict.resolutionStatus === 'resolved') continue
    const [base, source, target] = await Promise.all([
      conflict.baseBlob === null ? null : readBlob(conflict.baseBlob),
      readBlob(conflict.sourceBlob),
      readBlob(conflict.targetBlob),
    ])
    if (source.kind !== 'text' || target.kind !== 'text') continue
    if (base !== null && base.kind !== 'text') continue
    const regions = conflictRegions(
      splitFile(base?.file.lines ?? null, source.file.lines, target.file.lines),
    )
    const fileKey = contentFileKey(conflict)
    const draft = store.read(conflict.path)
    const choices = draft === null ? EMPTY_CHOICES : fromDraft(draft, fileKey, regions).choices
    const fills = safeFills(regions, choices)
    const next = reduce(initialChoices(choices), { type: 'fill', fills }).current
    const undecided = regions.filter((region) => next.decisions[region.index] === undefined)
    result.left += next.wholeFile === null && next.fileEdit === null ? undecided.length : 0
    if (fills.length === 0) continue
    store.write(conflict.path, toDraft(fileKey, regions, next))
    result.filled += fills.length
    result.files += 1
  }
  return result
}
