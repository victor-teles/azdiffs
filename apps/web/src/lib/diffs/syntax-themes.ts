// The syntax themes a reviewer can pick for the code view (Plan 019), one choice per color
// mode. Each theme is a literal dynamic import, so the build emits it as its own chunk,
// loaded only when the theme is picked. The diff engine refuses a theme whose module
// `name` differs from the name it was registered under, so every `id` here is the
// module's own `name` (syntax-themes.test.ts checks it).

export type ThemeMode = 'dark' | 'light'

/** A TextMate theme module (its default export is the theme), loaded by the engine. */
export type ThemeModuleLoader = () => Promise<{ default: unknown }>

export interface SyntaxTheme {
  /** The theme module's own `name`. */
  id: string
  /** A proper name: never translated. */
  label: string
  mode: ThemeMode
  /** Pierre themes keep azdiffs' code background; the others bring their own. */
  family: 'pierre' | 'other'
  load: ThemeModuleLoader
}

export interface SyntaxThemeChoice {
  dark: string
  light: string
}

const pierre = (
  id: string,
  label: string,
  mode: ThemeMode,
  load: ThemeModuleLoader,
): SyntaxTheme => ({ id, label, mode, family: 'pierre', load })
const other = (
  id: string,
  label: string,
  mode: ThemeMode,
  load: ThemeModuleLoader,
): SyntaxTheme => ({ id, label, mode, family: 'other', load })

/** Each mode lists its Pierre themes first (the default first of all), then the others. */
export const SYNTAX_THEMES: readonly SyntaxTheme[] = [
  // Dark
  pierre('pierre-dark', 'Pierre Dark', 'dark', () => import('@pierre/theme/pierre-dark')),
  pierre(
    'pierre-dark-soft',
    'Pierre Dark Soft',
    'dark',
    () => import('@pierre/theme/pierre-dark-soft'),
  ),
  pierre(
    'pierre-dark-vibrant',
    'Pierre Dark Vibrant',
    'dark',
    () => import('@pierre/theme/pierre-dark-vibrant'),
  ),
  pierre(
    'pierre-dark-protanopia-deuteranopia',
    'Pierre Dark (protanopia, deuteranopia)',
    'dark',
    () => import('@pierre/theme/pierre-dark-protanopia-deuteranopia'),
  ),
  pierre(
    'pierre-dark-tritanopia',
    'Pierre Dark (tritanopia)',
    'dark',
    () => import('@pierre/theme/pierre-dark-tritanopia'),
  ),
  other(
    'github-dark-default',
    'GitHub Dark',
    'dark',
    () => import('@shikijs/themes/github-dark-default'),
  ),
  other(
    'github-dark-dimmed',
    'GitHub Dark Dimmed',
    'dark',
    () => import('@shikijs/themes/github-dark-dimmed'),
  ),
  other(
    'github-dark-high-contrast',
    'GitHub Dark High Contrast',
    'dark',
    () => import('@shikijs/themes/github-dark-high-contrast'),
  ),
  other('dark-plus', 'Dark+', 'dark', () => import('@shikijs/themes/dark-plus')),
  other('one-dark-pro', 'One Dark Pro', 'dark', () => import('@shikijs/themes/one-dark-pro')),
  other('dracula', 'Dracula', 'dark', () => import('@shikijs/themes/dracula')),
  other('monokai', 'Monokai', 'dark', () => import('@shikijs/themes/monokai')),
  other('nord', 'Nord', 'dark', () => import('@shikijs/themes/nord')),
  other('tokyo-night', 'Tokyo Night', 'dark', () => import('@shikijs/themes/tokyo-night')),
  other('night-owl', 'Night Owl', 'dark', () => import('@shikijs/themes/night-owl')),
  other(
    'catppuccin-mocha',
    'Catppuccin Mocha',
    'dark',
    () => import('@shikijs/themes/catppuccin-mocha'),
  ),
  other(
    'catppuccin-macchiato',
    'Catppuccin Macchiato',
    'dark',
    () => import('@shikijs/themes/catppuccin-macchiato'),
  ),
  other(
    'gruvbox-dark-medium',
    'Gruvbox Dark',
    'dark',
    () => import('@shikijs/themes/gruvbox-dark-medium'),
  ),
  other('solarized-dark', 'Solarized Dark', 'dark', () => import('@shikijs/themes/solarized-dark')),
  other('rose-pine', 'Rosé Pine', 'dark', () => import('@shikijs/themes/rose-pine')),
  other('vitesse-dark', 'Vitesse Dark', 'dark', () => import('@shikijs/themes/vitesse-dark')),
  other('ayu-dark', 'Ayu Dark', 'dark', () => import('@shikijs/themes/ayu-dark')),
  other(
    'everforest-dark',
    'Everforest Dark',
    'dark',
    () => import('@shikijs/themes/everforest-dark'),
  ),
  other(
    'material-theme-darker',
    'Material Darker',
    'dark',
    () => import('@shikijs/themes/material-theme-darker'),
  ),
  other('kanagawa-wave', 'Kanagawa Wave', 'dark', () => import('@shikijs/themes/kanagawa-wave')),
  other('poimandres', 'Poimandres', 'dark', () => import('@shikijs/themes/poimandres')),
  other('vesper', 'Vesper', 'dark', () => import('@shikijs/themes/vesper')),
  other('min-dark', 'Min Dark', 'dark', () => import('@shikijs/themes/min-dark')),
  // Light
  pierre('pierre-light', 'Pierre Light', 'light', () => import('@pierre/theme/pierre-light')),
  pierre(
    'pierre-light-soft',
    'Pierre Light Soft',
    'light',
    () => import('@pierre/theme/pierre-light-soft'),
  ),
  pierre(
    'pierre-light-vibrant',
    'Pierre Light Vibrant',
    'light',
    () => import('@pierre/theme/pierre-light-vibrant'),
  ),
  pierre(
    'pierre-light-protanopia-deuteranopia',
    'Pierre Light (protanopia, deuteranopia)',
    'light',
    () => import('@pierre/theme/pierre-light-protanopia-deuteranopia'),
  ),
  pierre(
    'pierre-light-tritanopia',
    'Pierre Light (tritanopia)',
    'light',
    () => import('@pierre/theme/pierre-light-tritanopia'),
  ),
  other(
    'github-light-default',
    'GitHub Light',
    'light',
    () => import('@shikijs/themes/github-light-default'),
  ),
  other(
    'github-light-high-contrast',
    'GitHub Light High Contrast',
    'light',
    () => import('@shikijs/themes/github-light-high-contrast'),
  ),
  other('light-plus', 'Light+', 'light', () => import('@shikijs/themes/light-plus')),
  other('one-light', 'One Light', 'light', () => import('@shikijs/themes/one-light')),
  other(
    'catppuccin-latte',
    'Catppuccin Latte',
    'light',
    () => import('@shikijs/themes/catppuccin-latte'),
  ),
  other(
    'gruvbox-light-medium',
    'Gruvbox Light',
    'light',
    () => import('@shikijs/themes/gruvbox-light-medium'),
  ),
  other(
    'solarized-light',
    'Solarized Light',
    'light',
    () => import('@shikijs/themes/solarized-light'),
  ),
  other(
    'rose-pine-dawn',
    'Rosé Pine Dawn',
    'light',
    () => import('@shikijs/themes/rose-pine-dawn'),
  ),
  other('vitesse-light', 'Vitesse Light', 'light', () => import('@shikijs/themes/vitesse-light')),
  other('ayu-light', 'Ayu Light', 'light', () => import('@shikijs/themes/ayu-light')),
  other(
    'everforest-light',
    'Everforest Light',
    'light',
    () => import('@shikijs/themes/everforest-light'),
  ),
  other(
    'night-owl-light',
    'Night Owl Light',
    'light',
    () => import('@shikijs/themes/night-owl-light'),
  ),
  other(
    'material-theme-lighter',
    'Material Lighter',
    'light',
    () => import('@shikijs/themes/material-theme-lighter'),
  ),
  other('min-light', 'Min Light', 'light', () => import('@shikijs/themes/min-light')),
]

export const DEFAULT_SYNTAX_THEME: SyntaxThemeChoice = {
  dark: 'pierre-dark',
  light: 'pierre-light',
}

const BY_ID: ReadonlyMap<string, SyntaxTheme> = new Map(
  SYNTAX_THEMES.map((theme) => [theme.id, theme]),
)

export function findSyntaxTheme(id: string): SyntaxTheme | undefined {
  return BY_ID.get(id)
}

export function themesFor(mode: ThemeMode): readonly SyntaxTheme[] {
  return SYNTAX_THEMES.filter((theme) => theme.mode === mode)
}

/** A known theme of that mode, else that mode's default. */
function themeOrDefault(value: unknown, mode: ThemeMode): string {
  const theme = typeof value === 'string' ? findSyntaxTheme(value) : undefined
  return theme !== undefined && theme.mode === mode ? theme.id : DEFAULT_SYNTAX_THEME[mode]
}

/** Reads a stored choice, keeping only a known theme of the right mode per slot. */
export function parseSyntaxThemeChoice(raw: string | null): SyntaxThemeChoice {
  if (raw === null) return DEFAULT_SYNTAX_THEME
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return DEFAULT_SYNTAX_THEME
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return DEFAULT_SYNTAX_THEME
  }
  const record = Object.fromEntries(Object.entries(value))
  return { dark: themeOrDefault(record.dark, 'dark'), light: themeOrDefault(record.light, 'light') }
}

const isPierre = (id: string) => findSyntaxTheme(id)?.family === 'pierre'

/** azdiffs' own code background and separators, which the Pierre themes keep. */
const AZDIFFS_CODE: Record<ThemeMode, { background: string; separator: string }> = {
  dark: { background: '#131313', separator: '#191919' },
  light: { background: '#ffffff', separator: '#f6f6f7' },
}

/**
 * Fits the engine's surfaces to azdiffs (CSS variables inherit into its shadow roots): the
 * header font and azdiffs' own addition and deletion colors in every theme. The code
 * background is azdiffs' when the scroller sets `--azd-code-bg` (see `codeBackgroundStyle`),
 * else the theme's, from which the engine derives separators and line numbers.
 *
 * This text never changes with the theme: the engine treats any change of it as a layout
 * change and forgets every measured file height, which moves the scroll position. Only
 * colors and fonts here, never anything that changes a row's or a header's height, which
 * the virtualized diff computes itself.
 */
export const CODE_VIEW_CSS = `
:host {
  --diffs-header-font-family: var(--font-sans, system-ui, sans-serif);
  --diffs-addition-color-override: light-dark(#13784f, #7ee2b8);
  --diffs-deletion-color-override: light-dark(#c23434, #ff8a8a);
  --diffs-bg: var(--azd-code-bg, light-dark(var(--diffs-light-bg, #fff), var(--diffs-dark-bg, #000)));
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
[data-guide-line] {
  --guide-tint: color-mix(in srgb, var(--azd-accent) 15%, transparent);
  background-image: linear-gradient(var(--guide-tint), var(--guide-tint));
  box-shadow: inset 0 1px var(--guide-top, transparent), inset 0 -1px var(--guide-bottom, transparent);
}
[data-guide-line~="start"] {
  --guide-top: var(--azd-accent);
}
[data-guide-line~="end"] {
  --guide-bottom: var(--azd-accent);
}
[data-guide-line~="cited"] {
  --guide-tint: color-mix(in srgb, var(--azd-accent) 26%, transparent);
}
`

/**
 * Variables for the element around the diff: azdiffs' code background and separators when
 * the theme of the current mode is a Pierre theme, nothing otherwise (the theme's own).
 */
export function codeBackgroundStyle(
  choice: SyntaxThemeChoice,
  mode: ThemeMode,
): Record<string, string> {
  if (!isPierre(choice[mode])) return {}
  const { background, separator } = AZDIFFS_CODE[mode]
  return { '--azd-code-bg': background, '--diffs-bg-separator-override': separator }
}
