// The launch key proves to the local server's token endpoint that this page was opened
// through the CLI. The CLI delivers it in the URL fragment (`#key=…`), which browsers
// never send to servers or in Referer. It is kept in localStorage for this origin so
// bookmarks keep working; the access token itself never touches storage.

const STORAGE_KEY = 'azdiffs.launchKey'
const KEY_FORMAT = /^[A-Za-z0-9_-]{43}$/

/**
 * Moves `#key=…` from the address bar into storage and removes the fragment. Call once,
 * before the router reads the location or anything renders.
 */
export function takeLaunchKeyFromLocation(): void {
  const hash = window.location.hash
  if (!hash.startsWith('#')) return
  const params = new URLSearchParams(hash.slice(1))
  const key = params.get('key')
  if (key === null) return

  if (KEY_FORMAT.test(key)) {
    try {
      window.localStorage.setItem(STORAGE_KEY, key)
    } catch {
      // Storage disabled: the page will ask to be opened from the terminal.
    }
  }
  params.delete('key')
  const rest = params.toString()
  const url = `${window.location.pathname}${window.location.search}${rest.length > 0 ? `#${rest}` : ''}`
  window.history.replaceState(window.history.state, '', url)
}

export function readLaunchKey(): string | null {
  try {
    const key = window.localStorage.getItem(STORAGE_KEY)
    return key !== null && KEY_FORMAT.test(key) ? key : null
  } catch {
    return null
  }
}
