import { notFound } from '@tanstack/react-router'

/** Route param parser: a full 40-character SHA-1 (lower-cased), otherwise the page is not found. */
export function toCommitId(value: string): string {
  if (!/^[0-9a-f]{40}$/i.test(value)) throw notFound()
  return value.toLowerCase()
}
