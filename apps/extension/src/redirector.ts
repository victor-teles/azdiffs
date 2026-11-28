import type { NavigationDetails, StorageArea } from './browser-api.ts'
import type { ServerStatus } from './health.ts'
import { azdiffsUrl, readAzureLink } from './redirect.ts'
import type { Settings } from './settings.ts'

export interface RedirectorDependencies {
  loadSettings(): Promise<Settings>
  checkServer(origin: string): Promise<ServerStatus>
  openInTab(tabId: number, url: string): Promise<unknown>
  /** Whether the browser lets the extension reach the loopback hosts. */
  hasAccess(): Promise<boolean>
  /** Remembers, per tab, the pull request the user chose to keep in Azure DevOps. */
  session: StorageArea
}

export type NavigationOutcome =
  /** Not a pull request, not the top frame, or a tab staying in Azure DevOps. */
  | { kind: 'ignored' }
  | { kind: 'disabled' }
  | { kind: 'redirected'; url: string }
  /** azdiffs did not answer, so the link stays in Azure DevOps. */
  | { kind: 'stopped'; settings: Settings }
  /** The browser has not granted access to the loopback hosts. */
  | { kind: 'blocked' }

export interface Redirector {
  /** Handles a top-level navigation or History API change. */
  handleNavigation(details: NavigationDetails): Promise<NavigationOutcome>
  forgetTab(tabId: number): Promise<void>
}

const stayKey = (tabId: number) => `stay:${tabId}`
const IGNORED: NavigationOutcome = { kind: 'ignored' }

export function createRedirector(deps: RedirectorDependencies): Redirector {
  return {
    async handleNavigation(details) {
      if (details.frameId !== 0 || details.tabId < 0) return IGNORED

      const link = readAzureLink(details.url)
      if (link.kind === 'other') return IGNORED

      const key = stayKey(details.tabId)
      if (link.kind === 'stay') {
        await deps.session.set({ [key]: link.key })
        return IGNORED
      }
      // Azure DevOps rewrites its URL as the user moves between tabs, dropping the marker:
      // the tab keeps that pull request in Azure DevOps until it leaves for another one.
      const staying = (await deps.session.get(key))[key]
      if (staying === link.key) return IGNORED

      const settings = await deps.loadSettings()
      if (!settings.enabled) return { kind: 'disabled' }
      if (!(await deps.hasAccess())) return { kind: 'blocked' }
      const status = await deps.checkServer(settings.serverUrl)
      if (!status.running) return { kind: 'stopped', settings }

      const url = azdiffsUrl(settings.serverUrl, link.appPath)
      await deps.openInTab(details.tabId, url)
      return { kind: 'redirected', url }
    },

    async forgetTab(tabId) {
      await deps.session.remove(stayKey(tabId))
    },
  }
}
