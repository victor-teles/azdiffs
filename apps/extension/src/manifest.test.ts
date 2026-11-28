import { expect, test } from 'bun:test'
import { createManifest } from './manifest.ts'

test('Chrome runs the background as a service worker', () => {
  const manifest = createManifest('chrome', '0.1.0')
  expect(manifest.manifest_version).toBe(3)
  expect(manifest.version).toBe('0.1.0')
  expect(manifest.background).toEqual({ service_worker: 'background.js' })
  expect(manifest.browser_specific_settings).toBeUndefined()
})

test('Firefox runs an event page and has an add-on id', () => {
  const manifest = createManifest('firefox', '0.1.0')
  expect(manifest.background).toEqual({ scripts: ['background.js'] })
  expect(manifest.browser_specific_settings).toMatchObject({
    gecko: { id: 'azdiffs@victor-teles.github.io' },
  })
})

test('asks for no access to page contents', () => {
  for (const target of ['chrome', 'firefox'] as const) {
    const manifest = createManifest(target, '0.1.0')
    expect(manifest.permissions).toEqual(['webNavigation', 'storage', 'notifications'])
    expect(manifest.host_permissions).toEqual(['http://127.0.0.1/*', 'http://localhost/*'])
    expect(manifest.content_scripts).toBeUndefined()
  }
})
