import { describe, expect, test } from 'bun:test'
import {
  CODE_VIEW_CSS,
  codeBackgroundStyle,
  DEFAULT_SYNTAX_THEME,
  findSyntaxTheme,
  parseSyntaxThemeChoice,
  SYNTAX_THEMES,
  themesFor,
} from './syntax-themes.ts'

describe('syntax theme catalog', () => {
  test('ids are unique and the defaults are in it, with the right mode', () => {
    const ids = SYNTAX_THEMES.map((theme) => theme.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(findSyntaxTheme(DEFAULT_SYNTAX_THEME.dark)?.mode).toBe('dark')
    expect(findSyntaxTheme(DEFAULT_SYNTAX_THEME.light)?.mode).toBe('light')
  })

  test('each mode lists its default first, then the Pierre family, then the others', () => {
    for (const mode of ['dark', 'light'] as const) {
      const themes = themesFor(mode)
      expect(themes[0]?.id).toBe(DEFAULT_SYNTAX_THEME[mode])
      const families = themes.map((theme) => theme.family)
      expect(families.slice(0, 5)).toEqual(['pierre', 'pierre', 'pierre', 'pierre', 'pierre'])
      expect(families.slice(5).every((family) => family === 'other')).toBe(true)
    }
    expect(themesFor('dark')).toHaveLength(28)
    expect(themesFor('light')).toHaveLength(19)
  })

  // The diff engine throws when a module's `name` differs from the name it was registered under.
  test('every theme loads under its id, in its mode', async () => {
    for (const theme of SYNTAX_THEMES) {
      const module = await theme.load()
      const loaded = module.default as { name?: string; type?: string }
      expect({ id: theme.id, name: loaded.name }).toEqual({ id: theme.id, name: theme.id })
      if (loaded.type === 'dark' || loaded.type === 'light') {
        expect({ id: theme.id, type: loaded.type }).toEqual({ id: theme.id, type: theme.mode })
      }
    }
  })
})

describe('parseSyntaxThemeChoice', () => {
  test('a valid pair is kept', () => {
    const raw = JSON.stringify({ dark: 'dracula', light: 'solarized-light' })
    expect(parseSyntaxThemeChoice(raw)).toEqual({ dark: 'dracula', light: 'solarized-light' })
  })

  test('anything malformed falls back to the defaults', () => {
    for (const raw of [null, 'not json', '42', '"dracula"', '[]', 'null']) {
      expect(parseSyntaxThemeChoice(raw)).toEqual(DEFAULT_SYNTAX_THEME)
    }
  })

  test('each slot falls back on its own', () => {
    expect(parseSyntaxThemeChoice(JSON.stringify({ dark: 'gone', light: 'one-light' }))).toEqual({
      dark: 'pierre-dark',
      light: 'one-light',
    })
    // A light theme in the dark slot, and the reverse.
    expect(parseSyntaxThemeChoice(JSON.stringify({ dark: 'one-light', light: 'dracula' }))).toEqual(
      DEFAULT_SYNTAX_THEME,
    )
    expect(parseSyntaxThemeChoice(JSON.stringify({ dark: 'nord' }))).toEqual({
      dark: 'nord',
      light: 'pierre-light',
    })
    expect(parseSyntaxThemeChoice(JSON.stringify({ dark: 7, light: true }))).toEqual(
      DEFAULT_SYNTAX_THEME,
    )
  })
})

describe('code view colors', () => {
  const azdiffsDark = { '--azd-code-bg': '#131313', '--diffs-bg-separator-override': '#191919' }
  const azdiffsLight = { '--azd-code-bg': '#ffffff', '--diffs-bg-separator-override': '#f6f6f7' }

  test('the default keeps azdiffs’ code background in both modes', () => {
    expect(codeBackgroundStyle(DEFAULT_SYNTAX_THEME, 'dark')).toEqual(azdiffsDark)
    expect(codeBackgroundStyle(DEFAULT_SYNTAX_THEME, 'light')).toEqual(azdiffsLight)
  })

  test('another theme brings its own background; a Pierre variant keeps azdiffs’', () => {
    const choice = { dark: 'dracula', light: 'pierre-light-soft' }
    expect(codeBackgroundStyle(choice, 'dark')).toEqual({})
    expect(codeBackgroundStyle(choice, 'light')).toEqual(azdiffsLight)
    const other = { dark: 'pierre-dark-soft', light: 'solarized-light' }
    expect(codeBackgroundStyle(other, 'dark')).toEqual(azdiffsDark)
    expect(codeBackgroundStyle(other, 'light')).toEqual({})
  })

  // The engine forgets every measured height when this text changes, so it must not
  // depend on the theme; it only reads the background the scroller passes down.
  test('the stylesheet keeps azdiffs’ additions and deletions and changes no size', () => {
    expect(CODE_VIEW_CSS).toContain('--diffs-addition-color-override: light-dark(#13784f, #7ee2b8)')
    expect(CODE_VIEW_CSS).toContain('--diffs-deletion-color-override: light-dark(#c23434, #ff8a8a)')
    expect(CODE_VIEW_CSS).toContain('--diffs-bg: var(--azd-code-bg,')
    expect(CODE_VIEW_CSS).not.toMatch(/\b(height|line-height|padding|margin|width)\s*:/)
  })
})
