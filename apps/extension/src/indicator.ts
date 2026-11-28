import type { ExtensionApi, StorageArea } from './browser-api.ts'

/** At most one "not running" notification in this interval; the badge stays meanwhile. */
export const WARNING_INTERVAL_MS = 10 * 60 * 1000

export const NOTIFICATION_ID = 'azdiffs-stopped'
const LAST_WARNED_KEY = 'lastWarnedAt'
const DEFAULT_TITLE = 'azdiffs'
const WARNING_COLOR = '#b45309'

export interface IndicatorDependencies {
  action: ExtensionApi['action']
  notifications: ExtensionApi['notifications']
  /** Holds when the last notification was shown; cleared with the browser session. */
  session: StorageArea
  now(): number
}

export interface Indicator {
  /** azdiffs answered, or the redirect is off: no badge. */
  clear(): Promise<void>
  /**
   * azdiffs did not answer at `serverUrl`. Shows the badge; with `notify`, also a
   * notification, unless one was shown within the last WARNING_INTERVAL_MS.
   */
  stopped(serverUrl: string, options: { notify: boolean }): Promise<void>
  /** The browser has not granted access to the loopback hosts (Firefox may not, by default). */
  blocked(): Promise<void>
}

/** The toolbar badge and the notification that say whether azdiffs can be reached. */
export function createIndicator(deps: IndicatorDependencies): Indicator {
  const badge = async (text: string, title: string) => {
    await deps.action.setBadgeText({ text })
    if (text !== '') await deps.action.setBadgeBackgroundColor({ color: WARNING_COLOR })
    await deps.action.setTitle({ title })
  }

  return {
    async clear() {
      await badge('', DEFAULT_TITLE)
      // The next time azdiffs stops is news again.
      await deps.session.remove(LAST_WARNED_KEY)
    },

    async stopped(serverUrl, { notify }) {
      await badge('off', `azdiffs is not running at ${serverUrl}`)
      if (!notify) return

      const last = (await deps.session.get(LAST_WARNED_KEY))[LAST_WARNED_KEY]
      const now = deps.now()
      if (typeof last === 'number' && now - last < WARNING_INTERVAL_MS) return
      await deps.session.set({ [LAST_WARNED_KEY]: now })
      await deps.notifications.create(NOTIFICATION_ID, {
        type: 'basic',
        iconUrl: 'icons/icon-128.png',
        title: 'azdiffs is not running',
        message:
          'The pull request opened in Azure DevOps. Start azdiffs (npx azdiffs) to open them in azdiffs again.',
      })
    },

    async blocked() {
      await badge('!', 'azdiffs needs access to this computer: click to allow it')
    },
  }
}
