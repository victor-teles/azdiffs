import { registerCustomTheme } from '@pierre/diffs'
import { WorkerPoolContextProvider } from '@pierre/diffs/react'
import DiffsWorker from '@pierre/diffs/worker/worker.js?worker'
import type { ReactNode } from 'react'

/** The diff engine's own themes; additions and deletions keep the theme's colors. */
export const DIFF_THEME = { dark: 'pierre-dark', light: 'pierre-light' } as const

/**
 * Fits the engine's surfaces to azdiffs' tokens (CSS variables inherit into its shadow
 * roots): the code background a step above the page, separators and the header font. Only
 * colors and fonts: never anything that changes a row's or a header's height, which the
 * virtualized diff computes itself.
 */
export const DIFF_UNSAFE_CSS = `
:host {
  --diffs-dark-bg: #131313;
  --diffs-light-bg: #ffffff;
  --diffs-header-font-family: var(--font-sans, system-ui, sans-serif);
  --diffs-bg-separator-override: light-dark(#f6f6f7, #191919);
  --diffs-addition-color-override: light-dark(#13784f, #7ee2b8);
  --diffs-deletion-color-override: light-dark(#c23434, #ff8a8a);
}
[data-separator-content],
[data-expand-button] {
  font-size: 12px;
}
/* The comment \`+\` sits just past the line numbers (over the code's first columns, as on
   GitHub), so the whole number column stays a target for selecting lines. */
[data-gutter-utility-slot] {
  right: -22px;
}
`

// The build ships only these two themes (vite.config.ts stubs the engine's theme
// catalog), so they are registered here, before any diff renders.
// The theme modules type their arrays as readonly; Shiki only reads them.
type ThemeModuleLoader = Parameters<typeof registerCustomTheme>[1]
registerCustomTheme(
  DIFF_THEME.dark,
  (() => import('@pierre/theme/pierre-dark')) as unknown as ThemeModuleLoader,
  'textmate',
)
registerCustomTheme(
  DIFF_THEME.light,
  (() => import('@pierre/theme/pierre-light')) as unknown as ThemeModuleLoader,
  'textmate',
)

// Module-level so every provider passes the same options. The engine keeps one
// pool per page (a singleton), and this file is the only place that configures it.
const poolOptions = {
  workerFactory: () => new DiffsWorker({ name: 'azdiffs-highlighter' }),
}

const highlighterOptions = {
  theme: DIFF_THEME,
  preferredHighlighter: 'shiki-js',
} as const

/**
 * Provides the syntax-highlighting worker pool to diff surfaces below it. Mounted once
 * at the root: unmounting the last provider shuts the shared pool down.
 */
export function DiffsWorkerPool({ children }: { children: ReactNode }) {
  return (
    <WorkerPoolContextProvider poolOptions={poolOptions} highlighterOptions={highlighterOptions}>
      {children}
    </WorkerPoolContextProvider>
  )
}
