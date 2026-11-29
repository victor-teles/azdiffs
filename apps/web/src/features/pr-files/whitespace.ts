// "Hide whitespace changes": which line changes are only whitespace (pure). The rule lives
// in `normalizeLine` alone; everything else only compares normalised lines.
import { type FileContents, type FileDiffMetadata, processFile } from '@pierre/diffs'
import { createTwoFilesPatch } from 'diff'

/**
 * A line as compared when whitespace is hidden: line break removed, both ends trimmed,
 * every run of whitespace one space (`git diff -b` that also ignores leading whitespace).
 * For `git diff -w`, which removes all whitespace, use `.replace(/\s+/g, '')`.
 */
export function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ')
}

/**
 * Normalises every line without changing the line count: line N of the result is line N
 * of `text` as the diff library splits it (after each `\n`). Always ends with `\n`, so a
 * final line break that was only added or removed is not a change; `''` stays `''`.
 */
export function normalizeForDiff(text: string): string {
  if (text === '') return ''
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return `${lines.map(normalizeLine).join('\n')}\n`
}

/**
 * The diff of two text versions with whitespace-only line changes left out of the hunks.
 * The hunks come from normalised text; the lines drawn, commented on and suggested from
 * are the real ones, because `processFile` reads them from `oldFile` and `newFile`.
 */
export function whitespaceHiddenDiff(
  oldFile: FileContents,
  newFile: FileContents,
): FileDiffMetadata {
  const patch = createTwoFilesPatch(
    oldFile.name,
    newFile.name,
    normalizeForDiff(oldFile.contents),
    normalizeForDiff(newFile.contents),
  )
  const fileDiff = processFile(patch, {
    oldFile,
    newFile,
    throwOnError: true,
    // Never the normal diff's key: the worker pool caches highlighted hunks by it.
    cacheKey: `azd-ws:${JSON.stringify([oldFile.cacheKey, newFile.cacheKey])}`,
  })
  if (fileDiff === undefined) throw new Error('whitespaceHiddenDiff: no diff')
  // As parseDiffFromFile does.
  if (newFile.lang !== undefined) fileDiff.lang = newFile.lang
  return fileDiff
}
