// Any language without a shipped grammar (grammars.ts) renders as plain text:
// `highlightLanguage` decides that before the diff engine sees the file.
import { getFiletypeFromFileName } from '@pierre/diffs'
import { bundledLanguages } from './grammars.ts'

const SUPPORTED: ReadonlySet<string> = new Set(Object.keys(bundledLanguages))

/** The language to highlight a file with: its detected language when shipped, else `text`. */
export function highlightLanguage(path: string): string {
  const detected = getFiletypeFromFileName(path)
  return SUPPORTED.has(detected) ? detected : 'text'
}
