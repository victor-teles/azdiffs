import { notFound } from '@tanstack/react-router'

/** Route param parser: the id must be a positive integer, otherwise the page is not found. */
export function toPullRequestId(value: string): number {
  const id = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound()
  return id
}
