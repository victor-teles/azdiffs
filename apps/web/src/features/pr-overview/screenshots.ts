// Which images of a pull request description can be compared (pure): each distinct image
// this page may load once, in document order, and the pair on screen.
import type { DocumentImage } from '../../components/markdown.tsx'

export interface Screenshot extends DocumentImage {
  /** Where its bytes are read from; tells images apart. */
  url: string
  /** 1 for the first distinct image of the description. */
  position: number
}

/** External images resolve to null and stay out; a repeated image counts once. */
export function distinctScreenshots(
  images: readonly DocumentImage[],
  resolve: (src: string) => string | null,
): Screenshot[] {
  const found = new Map<string, Screenshot>()
  for (const image of images) {
    const url = resolve(image.src)
    if (url === null || found.has(url)) continue
    found.set(url, { ...image, url, position: found.size + 1 })
  }
  return [...found.values()]
}

export type Pair = readonly [string, string]

/** The chosen pair while both images are still there, else the first two. */
export function availablePair(chosen: Pair | null, urls: readonly string[]): Pair | null {
  if (chosen?.every((url) => urls.includes(url))) return chosen
  const [first, second] = urls
  return first === undefined || second === undefined ? null : [first, second]
}

/** Puts an image on one side; the image that was there moves over when it was on the other. */
export function withSide(pair: Pair, side: 0 | 1, url: string): Pair {
  const other = pair[1 - side] as string
  const kept = other === url ? (pair[side] as string) : other
  return side === 0 ? [url, kept] : [kept, url]
}
