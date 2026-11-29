import { describe, expect, test } from 'bun:test'
import {
  attachmentName,
  detectImageType,
  imageMarkdown,
  MAX_IMAGE_BYTES,
  refusal,
  uploadingLine,
} from './images.ts'

// Hand-written bytes only.

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])
const GIF = new TextEncoder().encode('GIF89a')
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56])
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')

describe('detectImageType', () => {
  test.each([
    ['PNG', PNG, 'png'],
    ['JPEG', JPEG, 'jpeg'],
    ['GIF', GIF, 'gif'],
    ['WebP', WEBP, 'webp'],
  ] as const)('%s by its first bytes', (_, bytes, type) => {
    expect(detectImageType(bytes)).toBe(type)
  })

  test('SVG, other RIFF files, short and empty buffers are not images', () => {
    expect(detectImageType(SVG)).toBeNull()
    expect(
      detectImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])),
    ).toBeNull()
    expect(detectImageType(PNG.slice(0, 4))).toBeNull()
    expect(detectImageType(new Uint8Array())).toBeNull()
  })
})

describe('attachmentName', () => {
  const fixed = () => 0
  test('keeps a readable base and adds a random suffix', () => {
    expect(attachmentName('shot.png', 'png', fixed)).toBe('shot-aaaaaa.png')
    expect(attachmentName('Screen Shot 2026-11-29 at 10.00.00.png', 'png', fixed)).toBe(
      'Screen-Shot-2026-11-29-at-10.00.00-aaaaaa.png',
    )
  })

  test('unicode and symbols become dashes; an empty or missing name is "image"', () => {
    expect(attachmentName('café (1).jpg', 'jpeg', fixed)).toBe('caf-1-aaaaaa.jpg')
    expect(attachmentName('', 'png', fixed)).toBe('image-aaaaaa.png')
    expect(attachmentName(null, 'gif', fixed)).toBe('image-aaaaaa.gif')
    expect(attachmentName('???.png', 'png', fixed)).toBe('image-aaaaaa.png')
  })

  test('the base is cut to 40 characters', () => {
    const name = attachmentName(`${'a'.repeat(200)}.png`, 'png', fixed)
    expect(name).toBe(`${'a'.repeat(40)}-aaaaaa.png`)
  })

  test('the extension comes from the bytes, not the name', () => {
    expect(attachmentName('photo.png', 'jpeg', fixed)).toBe('photo-aaaaaa.jpg')
    expect(attachmentName('anim.gif', 'webp', fixed)).toBe('anim-aaaaaa.webp')
  })

  test('the suffix varies with the random source', () => {
    const values = [0.99, 0.5, 0.1, 0.2, 0.3, 0.4]
    expect(attachmentName('x.png', 'png', () => values.shift() ?? 0)).toMatch(
      /^x-[a-z0-9]{6}\.png$/,
    )
  })
})

describe('markdown', () => {
  test('the alt text cannot end the image early', () => {
    expect(imageMarkdown('a]b[c\\d', 'https://example.test/i.png')).toBe(
      '![a\\]b\\[c\\\\d](https://example.test/i.png)',
    )
    expect(imageMarkdown('two\nlines', 'u')).toBe('![two lines](u)')
  })

  test('the uploading line names the attachment', () => {
    expect(uploadingLine('shot-aaaaaa.png')).toBe('![Uploading shot-aaaaaa.png…]()')
  })
})

describe('refusal', () => {
  test('size limit boundary and non-images', () => {
    expect(refusal(MAX_IMAGE_BYTES, 'png')).toBeNull()
    expect(refusal(MAX_IMAGE_BYTES + 1, 'png')).toBe('too-large')
    expect(refusal(10, null)).toBe('not-an-image')
  })
})
