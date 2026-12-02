import { registerCustomTheme } from '@pierre/diffs'
import { useWorkerPool, WorkerPoolContextProvider } from '@pierre/diffs/react'
import DiffsWorker from '@pierre/diffs/worker/worker.js?worker'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { currentSyntaxTheme, rejectSyntaxTheme, useSyntaxTheme } from './syntax-theme-store.ts'
import { findSyntaxTheme, SYNTAX_THEMES, type SyntaxThemeChoice } from './syntax-themes.ts'

// The build ships only the catalog's themes (vite.config.ts stubs the engine's theme
// catalog), so they are registered here, before any diff renders. Registration is lazy:
// a theme's chunk loads the first time it is used.
type ThemeModuleLoader = Parameters<typeof registerCustomTheme>[1]
for (const theme of SYNTAX_THEMES) {
  registerCustomTheme(theme.id, theme.load as unknown as ThemeModuleLoader, 'textmate')
}

// Module-level so every provider passes the same options. The engine keeps one
// pool per page (a singleton), and this file is the only place that configures it.
const poolOptions = {
  workerFactory: () => new DiffsWorker({ name: 'azdiffs-highlighter' }),
}

/**
 * Provides the syntax-highlighting worker pool to diff surfaces below it. Mounted once
 * at the root: unmounting the last provider shuts the shared pool down. The pool starts
 * with the reviewer's saved theme, so the first highlight already uses it.
 */
export function DiffsWorkerPool({ children }: { children: ReactNode }) {
  const [highlighterOptions] = useState(() => ({
    theme: currentSyntaxTheme(),
    preferredHighlighter: 'shiki-js' as const,
  }))
  return (
    <WorkerPoolContextProvider poolOptions={poolOptions} highlighterOptions={highlighterOptions}>
      <SyncSyntaxTheme />
      {children}
    </WorkerPoolContextProvider>
  )
}

/**
 * Hands every new theme choice to the pool. The pool's theme wins over the views' own
 * option, and changing it re-colors every mounted view without remounting it (scroll,
 * expanded lines and open comment boxes stay). A theme that cannot be loaded is undone.
 */
function SyncSyntaxTheme() {
  const pool = useWorkerPool()
  const choice = useSyntaxTheme()
  /** The last choice the pool accepted: where a failed choice goes back to. */
  const accepted = useRef<SyntaxThemeChoice>(choice)
  useEffect(() => {
    if (pool === undefined) return
    let current = true
    const previous = accepted.current
    pool.setRenderOptions({ theme: choice }).then(
      () => {
        if (current) accepted.current = choice
      },
      () => {
        // A newer choice superseded this one: its own answer decides.
        if (!current) return
        const failed = choice.dark !== previous.dark ? choice.dark : choice.light
        rejectSyntaxTheme(previous, findSyntaxTheme(failed)?.label ?? failed)
      },
    )
    return () => {
      current = false
    }
  }, [pool, choice])
  return null
}
