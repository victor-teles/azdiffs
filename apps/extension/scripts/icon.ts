// Renders the azdiffs mark (apps/web/public/favicon.svg) to PNG at any size, so the build
// needs no image tools and the repository holds no binary icons. Chrome only takes PNG.

import { deflateSync } from 'node:zlib'

const VIEWBOX = 32
const RADIUS = 7
const BACKGROUND: Rgb = [0x1b, 0x1d, 0x22]
const STROKE: Rgb = [0x4f, 0x8c, 0xff]
const STROKE_HALF_WIDTH = 1.25
/** The three lines of the mark: [x1, y1, x2, y2] in viewBox units. */
const LINES: readonly (readonly [number, number, number, number])[] = [
  [9, 11, 18, 11],
  [9, 16, 23, 16],
  [9, 21, 16, 21],
]
/** Samples per pixel along each axis, for anti-aliased edges. */
const SAMPLES = 4

type Rgb = readonly [number, number, number]

function insideRoundedSquare(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > VIEWBOX || y > VIEWBOX) return false
  const cx = Math.min(Math.max(x, RADIUS), VIEWBOX - RADIUS)
  const cy = Math.min(Math.max(y, RADIUS), VIEWBOX - RADIUS)
  return (x - cx) ** 2 + (y - cy) ** 2 <= RADIUS ** 2
}

/** A round-capped horizontal stroke is a capsule: near its segment. */
function onStroke(x: number, y: number): boolean {
  return LINES.some(([x1, y1, x2]) => {
    const nearestX = Math.min(Math.max(x, x1), x2)
    return (x - nearestX) ** 2 + (y - y1) ** 2 <= STROKE_HALF_WIDTH ** 2
  })
}

/** Straight (non-premultiplied) RGBA pixels, row by row. */
export function renderIcon(size: number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4)
  const scale = VIEWBOX / size
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let covered = 0
      const sum: [number, number, number] = [0, 0, 0]
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (column + (sx + 0.5) / SAMPLES) * scale
          const y = (row + (sy + 0.5) / SAMPLES) * scale
          if (!insideRoundedSquare(x, y)) continue
          const color = onStroke(x, y) ? STROKE : BACKGROUND
          covered++
          sum[0] += color[0]
          sum[1] += color[1]
          sum[2] += color[2]
        }
      }
      const offset = (row * size + column) * 4
      if (covered === 0) continue
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] = Math.round((sum[channel] ?? 0) / covered)
      }
      pixels[offset + 3] = Math.round((covered / SAMPLES ** 2) * 255)
    }
  }
  return pixels
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Encodes 8-bit RGBA pixels as a PNG file. */
export function encodePng(size: number, rgba: Uint8Array): Uint8Array {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, size)
  view.setUint32(4, size)
  header.set([8, 6, 0, 0, 0], 8) // 8-bit depth, RGBA, deflate, no filter method, no interlace

  const stride = size * 4
  const raw = new Uint8Array((stride + 1) * size)
  for (let row = 0; row < size; row++) {
    // Each row starts with its filter type: 0, none.
    raw.set(rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1)
  }

  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]
  const file = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) {
    file.set(part, offset)
    offset += part.length
  }
  return file
}

export function iconPng(size: number): Uint8Array {
  return encodePng(size, renderIcon(size))
}
