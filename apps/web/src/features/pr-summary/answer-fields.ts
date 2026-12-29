// The field rules of an AI tool's answer (pure), shared by everything that reads one: the
// answer is untrusted text, so a field is kept only when it is plain text of the right
// length, and a reference only when it quotes a changed line exactly.
import * as v from 'valibot'
import type { DiffSide } from '../pr-files/thread-anchors.ts'

/** Control characters and bidirectional overrides can make text read as something else. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point.
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/

/** One line of plain text: whitespace collapsed, not blank, at most `max` characters. */
export const prose = (max: number) =>
  v.pipe(
    v.string(),
    v.transform((text) => text.replace(/\s+/g, ' ').trim()),
    v.minLength(1),
    v.maxLength(max),
    v.check((text) => !UNSAFE_TEXT.test(text)),
  )

/** The same without line breaks and tabs in the set: code has both. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point.
const UNSAFE_CODE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/

/** A few lines of code, kept as they are except for line endings and trailing blank lines. */
export const code = v.pipe(
  v.string(),
  v.transform((text) => text.replace(/\r\n?/g, '\n').trimEnd()),
  v.minLength(1),
  v.maxLength(2000),
  v.check((text) => !UNSAFE_CODE.test(text)),
)

/**
 * A list whose items are read one by one. A value that is not a list becomes one item, so
 * it is checked and counted like any other instead of reading as "none".
 */
export const list = v.pipe(
  v.optional(v.unknown(), []),
  v.transform((value): unknown[] => {
    if (Array.isArray(value)) return value
    return value === null ? [] : [value]
  }),
)

/** An id the answer gives to a step or an actor. */
export const answerId = v.pipe(v.string(), v.regex(/^[a-z0-9_-]{1,32}$/))

const SIDES = ['additions', 'deletions'] as const satisfies readonly DiffSide[]

/** One changed line, as the answer refers to it. */
export const changedLine = {
  side: v.picklist(SIDES),
  line: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  quote: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(512)),
}

/** A changed line of one step's file: the evidence of a case or of a beat. */
export const EvidenceSchema = v.object({ step: v.string(), ...changedLine })
