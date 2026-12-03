// The color mode in effect. azdiffs follows the system (its tokens switch on
// `prefers-color-scheme: light`); dark is the default, as in app.css.
import { useSyncExternalStore } from 'react'
import type { ThemeMode } from './diffs/syntax-themes.ts'

const LIGHT_QUERY = '(prefers-color-scheme: light)'

function lightQuery(): MediaQueryList | null {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? null
    : window.matchMedia(LIGHT_QUERY)
}

function subscribe(listener: () => void): () => void {
  const query = lightQuery()
  query?.addEventListener('change', listener)
  return () => query?.removeEventListener('change', listener)
}

export function colorSchemeMode(): ThemeMode {
  return lightQuery()?.matches === true ? 'light' : 'dark'
}

export function useColorSchemeMode(): ThemeMode {
  return useSyncExternalStore(subscribe, colorSchemeMode, () => 'dark')
}
