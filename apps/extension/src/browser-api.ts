// The small part of the WebExtensions API the extension uses. Firefox exposes it as
// `browser`, Chrome as `chrome`; in Manifest V3 both return promises, so one typing fits.

export interface NavigationDetails {
  tabId: number
  /** 0 for the top-level frame. */
  frameId: number
  url: string
}

export interface UrlFilter {
  hostEquals?: string
  hostSuffix?: string
  pathContains?: string
}

export interface NavigationEvent {
  addListener(callback: (details: NavigationDetails) => void, filter?: { url: UrlFilter[] }): void
}

export interface StorageArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string | string[]): Promise<void>
}

export interface Permissions {
  origins?: string[]
}

export interface NotificationOptions {
  type: 'basic'
  iconUrl: string
  title: string
  message: string
}

export interface ExtensionApi {
  action: {
    setBadgeText(details: { text: string }): Promise<void>
    setBadgeBackgroundColor(details: { color: string }): Promise<void>
    setTitle(details: { title: string }): Promise<void>
  }
  notifications: {
    /** Creating with an id already shown replaces that notification. */
    create(id: string, options: NotificationOptions): Promise<string>
  }
  webNavigation: {
    onBeforeNavigate: NavigationEvent
    /** Fires when a single-page app (Azure DevOps) changes the URL with the History API. */
    onHistoryStateUpdated: NavigationEvent
  }
  tabs: {
    update(tabId: number, properties: { url: string }): Promise<unknown>
    onRemoved: { addListener(callback: (tabId: number) => void): void }
  }
  storage: {
    local: StorageArea
    /** In memory, cleared when the browser closes. */
    session: StorageArea
  }
  permissions: {
    contains(permissions: Permissions): Promise<boolean>
    request(permissions: Permissions): Promise<boolean>
  }
  runtime: {
    getManifest(): { version: string }
    openOptionsPage(): Promise<void>
  }
}

const scope = globalThis as { browser?: ExtensionApi; chrome?: ExtensionApi }

/** The browser's extension API; throws outside an extension context. */
export function extensionApi(): ExtensionApi {
  const api = scope.browser ?? scope.chrome
  if (api === undefined) throw new Error('Not running as a browser extension')
  return api
}
