// Images in comments (pure): which files can be attached, what they are called on the pull
// request, and the Markdown that links them. The type always comes from the file's first
// bytes, never from its name or the browser's guess, because only these four raster
// formats are ever shown from a `blob:` URL (an SVG could carry script).

export type ImageType = 'png' | 'jpeg' | 'gif' | 'webp'

/** azdiffs' own limit per image (Azure DevOps documents none). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

/** What the file picker offers. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp'

export const IMAGE_MIME: Readonly<Record<ImageType, string>> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

const EXTENSION: Readonly<Record<ImageType, string>> = {
  png: 'png',
  jpeg: 'jpg',
  gif: 'gif',
  webp: 'webp',
}

function startsWith(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + prefix.length) return false
  return prefix.every((byte, index) => bytes[offset + index] === byte)
}

/** PNG, JPEG, GIF or WebP by magic bytes; null for anything else. */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return 'gif'
  // RIFF....WEBP
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8))
    return 'webp'
  return null
}

const BASE_LENGTH = 40

/**
 * A unique attachment name: `{base}-{6 random}.{ext}`. `base` is the file name without
 * extension in `[A-Za-z0-9._-]`, at most 40 characters, `image` when nothing is left.
 * `random` answers a number in [0, 1).
 */
export function attachmentName(
  original: string | null,
  type: ImageType,
  random: () => number = Math.random,
): string {
  const withoutExtension = (original ?? '').replace(/\.[^.]*$/, '')
  const base =
    withoutExtension
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, BASE_LENGTH)
      .replace(/[-.]+$/, '') || 'image'
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let suffix = ''
  for (let index = 0; index < 6; index++) {
    suffix += alphabet[Math.floor(random() * alphabet.length)] ?? 'x'
  }
  return `${base}-${suffix}.${EXTENSION[type]}`
}

/** Markdown alt text with the characters that would end it escaped. */
function escapeAlt(alt: string): string {
  return alt.replace(/[\\[\]]/g, (character) => `\\${character}`).replace(/[\r\n]+/g, ' ')
}

/** The line that stands in for an image while it uploads (unique by its name). */
export function uploadingLine(name: string): string {
  return `![Uploading ${name}…]()`
}

export function imageMarkdown(alt: string, url: string): string {
  return `![${escapeAlt(alt)}](${url})`
}

/** Why a file cannot be attached, or null when it can. */
export function refusal(size: number, type: ImageType | null): 'not-an-image' | 'too-large' | null {
  if (type === null) return 'not-an-image'
  if (size > MAX_IMAGE_BYTES) return 'too-large'
  return null
}
