import { extensionApi, type NavigationDetails, type UrlFilter } from './browser-api.ts'
import { checkServer } from './health.ts'
import { createIndicator } from './indicator.ts'
import { createRedirector, type NavigationOutcome } from './redirector.ts'
import { LOOPBACK_ORIGINS, loadSettings } from './settings.ts'

const api = extensionApi()

// Only Azure DevOps pages wake the background; parsing decides which are pull requests
// (by path, which a filter could only match case-sensitively).
const filter: { url: UrlFilter[] } = {
  url: [{ hostEquals: 'dev.azure.com' }, { hostSuffix: '.visualstudio.com' }],
}

const redirector = createRedirector({
  loadSettings: () => loadSettings(api.storage.local),
  checkServer: (origin) => checkServer(origin, (input, init) => fetch(input, init)),
  openInTab: (tabId, url) => api.tabs.update(tabId, { url }),
  hasAccess: () => api.permissions.contains({ origins: [...LOOPBACK_ORIGINS] }),
  session: api.storage.session,
})

const indicator = createIndicator({
  action: api.action,
  notifications: api.notifications,
  session: api.storage.session,
  now: () => Date.now(),
})

/** Keeps the badge in step with what the last pull request link found. */
function report(outcome: NavigationOutcome): Promise<void> {
  switch (outcome.kind) {
    case 'redirected':
    case 'disabled':
      return indicator.clear()
    case 'stopped':
      return indicator.stopped(outcome.settings.serverUrl, { notify: outcome.settings.notify })
    case 'blocked':
      return indicator.blocked()
    case 'ignored':
      return Promise.resolve()
  }
}

const handle = (details: NavigationDetails) => {
  redirector
    .handleNavigation(details)
    .then(report)
    .catch((error: unknown) => {
      console.warn('azdiffs: could not redirect', error)
    })
}

// Listeners are registered synchronously, at the top level, so the browser can wake the
// service worker (Chrome) or event page (Firefox) for them.
api.webNavigation.onBeforeNavigate.addListener(handle, filter)
api.webNavigation.onHistoryStateUpdated.addListener(handle, filter)
api.tabs.onRemoved.addListener((tabId) => {
  void redirector.forgetTab(tabId)
})
