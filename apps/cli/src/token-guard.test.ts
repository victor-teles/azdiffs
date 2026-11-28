import { describe, expect, test } from 'bun:test'
import { isTokenRequestAllowed, type RequestHeaders } from './token-guard.ts'

const KEY = 'fake-launch-key-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
const GOOD: RequestHeaders = {
  host: '127.0.0.1:4747',
  origin: 'http://127.0.0.1:4747',
  'sec-fetch-site': 'same-origin',
  'x-azdiffs-key': KEY,
}

function allowed(headers: RequestHeaders, method = 'POST', key = KEY): boolean {
  return isTokenRequestAllowed(method, headers, key)
}

describe('isTokenRequestAllowed', () => {
  test('allows a same-origin POST from a loopback host with the right key', () => {
    expect(allowed(GOOD)).toBe(true)
  })

  test('allows every loopback hostname, and requests without Origin or Sec-Fetch-Site', () => {
    for (const host of [
      '127.0.0.1:4747',
      'localhost:4747',
      '[::1]:4747',
      'LOCALHOST:4747',
      '127.0.0.1',
    ]) {
      expect(allowed({ host, 'x-azdiffs-key': KEY })).toBe(true)
    }
    expect(
      allowed({ host: 'localhost:5173', origin: 'http://localhost:5173', 'x-azdiffs-key': KEY }),
    ).toBe(true)
    expect(allowed({ host: '[::1]:4747', origin: 'http://[::1]:4747', 'x-azdiffs-key': KEY })).toBe(
      true,
    )
  })

  test('rejects any method but POST', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'post', undefined]) {
      expect(isTokenRequestAllowed(method, GOOD, KEY)).toBe(false)
    }
  })

  test('rejects a foreign or malformed Host (DNS rebinding)', () => {
    for (const host of [
      'evil.example:4747',
      'evil.example',
      '127.0.0.1.nip.io:4747',
      'localhost.evil.example',
      '10.0.0.5:4747',
      '127.0.0.1:4747@evil.example',
      '127.0.0.1/evil',
      '',
    ]) {
      expect(allowed({ ...GOOD, host, origin: `http://${host}` })).toBe(false)
    }
    const { host: _host, ...withoutHost } = GOOD
    expect(allowed(withoutHost)).toBe(false)
    expect(allowed({ ...GOOD, host: ['127.0.0.1:4747', 'evil.example'] })).toBe(false)
  })

  test('rejects an Origin with another host, port or scheme', () => {
    for (const origin of [
      'http://127.0.0.1:4748',
      'http://localhost:4747',
      'http://evil.example',
      'https://127.0.0.1:4747',
      'null',
      'http://127.0.0.1:4747/path',
      '',
    ]) {
      expect(allowed({ ...GOOD, origin })).toBe(false)
    }
  })

  test('rejects any Sec-Fetch-Site but same-origin', () => {
    for (const site of ['cross-site', 'same-site', 'none', '']) {
      expect(allowed({ ...GOOD, 'sec-fetch-site': site })).toBe(false)
    }
  })

  test('rejects a missing, wrong, or equal-length wrong key', () => {
    const { 'x-azdiffs-key': _key, ...withoutKey } = GOOD
    expect(allowed(withoutKey)).toBe(false)
    expect(allowed({ ...GOOD, 'x-azdiffs-key': 'nope' })).toBe(false)
    const sameLength = `${KEY.slice(0, -1)}B`
    expect(sameLength.length).toBe(KEY.length)
    expect(allowed({ ...GOOD, 'x-azdiffs-key': sameLength })).toBe(false)
    expect(allowed({ ...GOOD, 'x-azdiffs-key': [KEY, KEY] })).toBe(false)
    expect(allowed({ ...GOOD, 'x-azdiffs-key': '' }, 'POST', '')).toBe(false)
  })
})
