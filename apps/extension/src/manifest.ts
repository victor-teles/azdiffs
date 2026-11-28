import { LOOPBACK_ORIGINS } from './settings.ts'

export type Target = 'chrome' | 'firefox'

export const TARGETS: readonly Target[] = ['chrome', 'firefox']

export const ICON_SIZES = [16, 32, 48, 128] as const

const FIREFOX_ID = 'azdiffs@victor-teles.github.io'

/**
 * The Manifest V3 manifest for a browser. They differ only in the background: Chrome runs a
 * service worker, Firefox an event page; Firefox also needs an add-on id.
 */
export function createManifest(target: Target, version: string): Record<string, unknown> {
  const icons = Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/icon-${size}.png`]))
  const common = {
    manifest_version: 3,
    name: 'azdiffs',
    description: 'Opens Azure DevOps pull request links in azdiffs while it runs on this computer.',
    version,
    icons,
    // Read pull request URLs as they load; keep settings; say when azdiffs is not running.
    // No access to page contents.
    permissions: ['webNavigation', 'storage', 'notifications'],
    // The local azdiffs server, on any port, for the health check.
    host_permissions: [...LOOPBACK_ORIGINS],
    action: { default_title: 'azdiffs', default_popup: 'options.html', default_icon: icons },
    options_ui: { page: 'options.html', open_in_tab: false },
  }

  if (target === 'chrome') {
    return {
      ...common,
      minimum_chrome_version: '110',
      background: { service_worker: 'background.js' },
    }
  }
  return {
    ...common,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      // 140 (Android: 142) is the first version that reads data_collection_permissions,
      // which addons.mozilla.org requires of new add-ons.
      gecko: {
        id: FIREFOX_ID,
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    },
  }
}
