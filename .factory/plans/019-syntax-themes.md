# Plan 019: Reviewers can choose the syntax theme of the code view

> **Executor instructions**: Deliver the stated outcome within scope. Adapt routine
> implementation details to current code, preserve the listed contracts, and run
> the acceptance checks. Fix task-caused failures and recheck affected behavior. Escalate
> only the material conditions under "STOP conditions". Update this plan's row in
> `.factory/plans/README.md` when done.
>
> **Drift check**: Run `git status --short` and
> `git diff --stat 4cc428c -- apps/web/src/lib/diffs apps/web/src/features/pr-files/components/files-view.tsx apps/web/src/features/pr-files/components/view-options.tsx apps/web/src/dev/diff-fixture.tsx apps/web/vite.config.ts apps/web/package.json apps/cli/THIRD_PARTY_NOTICES.md apps/cli/scripts/pack-check.ts`.
> Plan 016 (pending reviews) also changes `files-view.tsx` and the top bar; if it landed
> first, its changes are routine drift. Confirm that `lib/diffs/worker-pool.tsx` still
> registers exactly `pierre-dark` and `pierre-light`, that `DIFF_UNSAFE_CSS` still sets
> `--diffs-dark-bg` and `--diffs-light-bg`, that `vite.config.ts` still stubs
> `@pierre/theming/themes`, and that `@pierre/diffs` is still `1.7.2` (the engine facts below
> were read from that version).

## Status

- **Priority**: P2 (asked for by the owner on 2026-12-01: "theming, syntax highlight for now")
- **Effort**: M (one catalog module, one small store, the worker pool wiring, one row in View
  options, three languages, one e2e spec, one dependency and its license notice)
- **Risk**: LOW. Display only: no request to Azure DevOps changes, nothing is written. The
  one hazard is layout: the virtualized diff computes row heights itself, so the change may
  touch colors only.
- **Depends on**: none open. Builds on Plan 005 (diff viewer, the worker pool) and Plan 015
  (the View options popover and `view-state.ts` pattern), both DONE. Independent of 014,
  016, 018 and 020.
- **Category**: direction
- **Planned at**: commit `4cc428c`, 2026-12-01 (working tree clean)
- **Built**: 2026-12-01. One deviation from the plan, found by e2e test 3: the engine
  treats any change of `unsafeCSS` as a layout change and forgets every measured file height
  (`hasItemLayoutOptionChanged` in `@pierre/diffs` `CodeView.js`), which moved `scrollTop`
  by 32px when a Pierre theme was swapped for another. So `diffUnsafeCss(choice)` became a
  constant `CODE_VIEW_CSS` that sets `--diffs-bg: var(--azd-code-bg, <the theme's>)`, and
  `codeBackgroundStyle(choice, mode)` puts `--azd-code-bg` and the separator color on the
  scroller (custom properties inherit into the shadow roots) only while the current mode's
  theme is a Pierre theme. Read `diffUnsafeCss` below as those two.

## Why this matters

Reviewers read code in azdiffs for hours, and every one of them already has a theme their
eyes are trained on in their editor. azdiffs ships exactly one pair today (Pierre Dark and
Pierre Light), so a reviewer who uses GitHub Dark, Dracula or Solarized has to re-learn which
color is a string and which is a keyword. Reviewers with color-vision deficiency have no
alternative palette at all, although the Pierre theme package already ships two. After this
plan the reviewer picks a syntax theme in View options. The code cards take the theme's
colors and its background, the choice is remembered in the browser, and the rest of azdiffs
keeps its look. This is the first step of theming; the app's own surfaces are a later plan.

## Decisions already made (the owner, 2026-12-01)

1. **Scope is syntax highlighting only.** The sidebar, top bar, file headers, comments and
   every azdiffs token stay as they are.
2. **A theme brings its own code background.** Inside a file card the code area uses the
   chosen theme's background, so each theme reads as its author designed it. The default
   Pierre themes keep today's look exactly.
3. **One theme per mode.** azdiffs follows the system's light or dark mode. The picker lists
   the themes for the mode in effect and remembers a dark choice and a light choice
   separately (as VS Code does). There is no in-app light/dark switch in this plan.

## Decisions made in planning (2026-12-01; each is one place in the code, so the owner can change it)

4. **Where the picker lives**: a new row "Syntax theme" in the review top bar's View options
   popover, below "Whitespace". It shows in pull request diffs and in commit diffs. The
   Overview has no code view and gets no picker.
5. **The list is curated: 28 dark and 19 light themes** (table below), not the 65 themes
   Shiki ships. Each theme is its own lazily loaded chunk, so the list costs download size
   only for the themes a reviewer picks. Adding or removing a theme is one line of the
   catalog.
6. **The ten Pierre variants keep the azdiffs code background** (`#131313` dark, `#ffffff`
   light), not their own (`#0a0a0a`, `#171717`…). They are the house family; the soft,
   vibrant and color-blind variants then differ from the default in token colors only.
   Every other theme uses its own background.
7. **Additions and deletions keep the azdiffs mint and red in every theme.** The meaning
   colors belong to azdiffs (the same `+n −m` colors show in file headers and the tree). The
   engine mixes them with the code background, so row tints adapt to each theme by
   themselves.
8. **Persistence**: `localStorage` key `azdiffs:syntax-theme`, value
   `{"dark":"<id>","light":"<id>"}`. An unknown id, or an id of the wrong mode, falls back to
   that mode's default. Per browser, like the other view options. Not synced across tabs.
9. **A theme that fails to load is not kept.** The previous theme stays, the stored choice
   goes back to it, and the popover says "Could not load {name}." (`role="alert"`).
10. **What does not change color**: Markdown code blocks in comments and descriptions,
    suggested-change boxes, and the Conflicts tab. None of them is syntax-highlighted today.

### The catalog (id is the theme module's own `name`; the label is a proper name, never translated)

| Mode | Family | id → label |
| --- | --- | --- |
| dark | Pierre | `pierre-dark` → Pierre Dark (default) · `pierre-dark-soft` → Pierre Dark Soft · `pierre-dark-vibrant` → Pierre Dark Vibrant · `pierre-dark-protanopia-deuteranopia` → Pierre Dark (protanopia, deuteranopia) · `pierre-dark-tritanopia` → Pierre Dark (tritanopia) |
| dark | other | `github-dark-default` → GitHub Dark · `github-dark-dimmed` → GitHub Dark Dimmed · `github-dark-high-contrast` → GitHub Dark High Contrast · `dark-plus` → Dark+ · `one-dark-pro` → One Dark Pro · `dracula` → Dracula · `monokai` → Monokai · `nord` → Nord · `tokyo-night` → Tokyo Night · `night-owl` → Night Owl · `catppuccin-mocha` → Catppuccin Mocha · `catppuccin-macchiato` → Catppuccin Macchiato · `gruvbox-dark-medium` → Gruvbox Dark · `solarized-dark` → Solarized Dark · `rose-pine` → Rosé Pine · `vitesse-dark` → Vitesse Dark · `ayu-dark` → Ayu Dark · `everforest-dark` → Everforest Dark · `material-theme-darker` → Material Darker · `kanagawa-wave` → Kanagawa Wave · `poimandres` → Poimandres · `vesper` → Vesper · `min-dark` → Min Dark |
| light | Pierre | `pierre-light` → Pierre Light (default) · `pierre-light-soft` → Pierre Light Soft · `pierre-light-vibrant` → Pierre Light Vibrant · `pierre-light-protanopia-deuteranopia` → Pierre Light (protanopia, deuteranopia) · `pierre-light-tritanopia` → Pierre Light (tritanopia) |
| light | other | `github-light-default` → GitHub Light · `github-light-high-contrast` → GitHub Light High Contrast · `light-plus` → Light+ · `one-light` → One Light · `catppuccin-latte` → Catppuccin Latte · `gruvbox-light-medium` → Gruvbox Light · `solarized-light` → Solarized Light · `rose-pine-dawn` → Rosé Pine Dawn · `vitesse-light` → Vitesse Light · `ayu-light` → Ayu Light · `everforest-light` → Everforest Light · `night-owl-light` → Night Owl Light · `material-theme-lighter` → Material Lighter · `min-light` → Min Light |

## Product contract (after this plan)

- **View options** (review top bar, `data-testid="view-options"`) has a row labelled
  "Syntax theme" with one native `<select>` (`data-testid="syntax-theme-select"`, the same
  classes as the existing `since-select`). Its options are the catalog's themes for the mode
  in effect, in two `<optgroup>`s: "Pierre" and "More themes". The selected option is the
  stored choice for that mode.
- Under the select, one muted 12px line says which mode the choice is for: "For dark mode.
  Light mode keeps its own theme." or the reverse. When the system mode changes while the
  popover is open, the select and the line follow it.
- **Choosing a theme** re-colors every file card on screen without a reload: token colors,
  the code background, line numbers and separators (the engine derives them from the
  background). File headers, thread cards, the composer and the gap between cards do not
  change. Additions stay mint, deletions stay red.
- **Nothing moves.** Row heights, the 44px file header, the scroll position, expanded
  hunks, open composers and the current file are the same before and after.
- **Remembered**: a reload, another pull request and a commit diff all open in the chosen
  theme. The saved theme is the one the first highlight uses (no flash of the default theme
  followed by the chosen one).
- **Failure**: decision 9.
- **Unchanged**: every request to Azure DevOps, comment anchors, search in diff, whitespace
  hiding, the Content-Security-Policy, the Overview, the Conflicts tab.

### New user-visible strings (English; add Brazilian Portuguese and Spanish the same way)

In `apps/web/src/i18n/messages/files.tsx`, inside `viewOptions`:

| Key | English |
| --- | --- |
| `syntaxTheme` | `Syntax theme` |
| `pierreThemes` | `Pierre` |
| `moreThemes` | `More themes` |
| `themeForDark` | `For dark mode. Light mode keeps its own theme.` |
| `themeForLight` | `For light mode. Dark mode keeps its own theme.` |
| `themeLoadFailed` | `(name: string) => \`Could not load ${name}.\`` |

Portuguese follows the owner's voice (short, colloquial): "Tema da sintaxe", "Mais temas",
"Para o modo escuro. O modo claro tem o próprio tema.", "Não deu para carregar {name}."

## Current state

- `apps/web/src/lib/diffs/worker-pool.tsx` — the only place that configures the diff engine.
  Today (whole relevant part):

  ```ts
  export const DIFF_THEME = { dark: 'pierre-dark', light: 'pierre-light' } as const

  export const DIFF_UNSAFE_CSS = `
  :host {
    --diffs-dark-bg: #131313;
    --diffs-light-bg: #ffffff;
    --diffs-header-font-family: var(--font-sans, system-ui, sans-serif);
    --diffs-bg-separator-override: light-dark(#f6f6f7, #191919);
    --diffs-addition-color-override: light-dark(#13784f, #7ee2b8);
    --diffs-deletion-color-override: light-dark(#c23434, #ff8a8a);
  }
  [data-separator-content], [data-expand-button] { font-size: 12px; }
  [data-gutter-utility-slot] { right: -22px; }
  `

  type ThemeModuleLoader = Parameters<typeof registerCustomTheme>[1]
  registerCustomTheme(DIFF_THEME.dark,
    (() => import('@pierre/theme/pierre-dark')) as unknown as ThemeModuleLoader, 'textmate')
  registerCustomTheme(DIFF_THEME.light, /* pierre-light, same shape */)

  const poolOptions = { workerFactory: () => new DiffsWorker({ name: 'azdiffs-highlighter' }) }
  const highlighterOptions = { theme: DIFF_THEME, preferredHighlighter: 'shiki-js' } as const

  export function DiffsWorkerPool({ children }: { children: ReactNode }) {
    return (
      <WorkerPoolContextProvider poolOptions={poolOptions} highlighterOptions={highlighterOptions}>
        {children}
      </WorkerPoolContextProvider>
    )
  }
  ```

- `apps/web/src/features/pull-request/pull-request-layout.tsx:70` — mounts `<DiffsWorkerPool>`
  once per pull request page. Leaving the pull request unmounts it, which shuts the pool down.
- `apps/web/src/features/pr-files/components/files-view.tsx:609-618` — the code view options:
  `theme: DIFF_THEME, themeType: 'system', … unsafeCSS: DIFF_UNSAFE_CSS`. The same component
  renders commit diffs (`readOnly`). It mounts `<ViewOptions …>` at line 879.
- `apps/web/src/features/pr-files/components/view-options.tsx` — the popover: rows built with
  the local `Row` component, `Segmented` controls, and one native `<select>` ("Changes").
- `apps/web/src/features/pr-files/view-state.ts` — the pattern for a browser-remembered
  preference: a pure `parseViewState(raw)` that keeps only well-formed values, a module-level
  state, `updateViewState`, and `useViewState()` over `useSyncExternalStore`. Storage access
  is wrapped in try/catch. Copy this pattern; do not add theme fields to this file (it
  belongs to the Files feature, and `lib/diffs` must not import from a feature).
- `apps/web/src/dev/diff-fixture.tsx` — the development fixture page; imports `DIFF_THEME`
  and `DiffsWorkerPool`.
- `apps/web/vite.config.ts` — the `shippedHighlighting` plugin replaces the engine's theme
  catalog with a stub (`'@pierre/theming/themes': 'export const themes = { getTheme: () => undefined }'`)
  so the bundle carries only registered themes. Keep the stub: themes still arrive only
  through `registerCustomTheme`.
- `apps/web/src/lib/diffs/grammars.ts` — the exemplar for a map of lazy, literal imports
  (`[['typescript', 'ts'], () => import('@shikijs/langs/typescript')]`). Theme loaders follow
  it: one literal `import()` per theme, so Vite emits one chunk each.
- `apps/web/src/styles/app.css` — azdiffs tokens. Light mode is
  `@media (prefers-color-scheme: light)`; there is no class or attribute for the mode.
- `apps/web/package.json` — has `@pierre/theme ^2.1.0` and `@shikijs/langs ^4.6.0`.
  `@shikijs/themes` is **not** a direct dependency; it is in `bun.lock` at `4.6.0` as a
  dependency of `shiki`.
- `apps/cli/THIRD_PARTY_NOTICES.md` — hand-maintained: a table of bundled packages, then one
  `## name@version` section each with `License: … · url` and the license text in a code
  fence. `apps/cli/scripts/pack-check.ts:110-117` asserts some of its entries.

### What the diff engine does (read from `@pierre/diffs@1.7.2` in `node_modules` on 2026-12-01)

- `registerCustomTheme(name, loader, 'textmate')` stores a lazy loader. Registering the same
  name and type twice only logs an error. A resolved theme whose own `name` differs from the
  registered name throws (`resolvedTheme: themeName: … does not match theme.name: …`).
  Checked: every `@shikijs/themes@4.6.0` module and every `@pierre/theme@2.1.0` module has a
  `name` equal to its file name, so the ids in the catalog are safe to register as they are.
- **The pool's theme wins.** `CodeView.getTheme()` is
  `this.workerManager?.getFileRenderOptions().theme ?? this.options.theme ?? DEFAULT_THEMES`
  (comment in the source: "The worker pool's theme takes precedence over the view option").
  Changing only the view's `theme` option does nothing while a pool exists.
- **Changing it at run time**: `useWorkerPool()` (from `@pierre/diffs/react`) returns the
  `WorkerPoolManager`; `manager.setRenderOptions({ theme })` resolves the theme modules on
  the main thread, sends them to the workers, clears the highlight caches, and calls
  `onThemeChange()` on every mounted view. It returns a promise that rejects when a theme
  cannot be loaded, and returns early when the theme is unchanged.
- **The pool is a singleton built once** from the `highlighterOptions` the first provider
  passes (`getOrCreateWorkerPoolSingleton`); later providers' options are ignored while it
  lives, and it is terminated when the last provider unmounts. So the options object must
  carry the *current* choice when the provider mounts, and a mounted provider must push
  later changes with `setRenderOptions`.
- **Colors reach the page as CSS variables.** For `{ dark, light }` the engine writes
  `--diffs-dark`, `--diffs-dark-bg`, `--diffs-light`, `--diffs-light-bg` (the themes'
  foreground and background) and per-mode addition and deletion colors. Its stylesheet then
  derives everything else: `--diffs-bg: light-dark(var(--diffs-light-bg,#fff), var(--diffs-dark-bg,#000))`,
  separators and line numbers as `color-mix` of `--diffs-bg`, addition rows as
  `color-mix(in lab, var(--diffs-bg) 80%, var(--diffs-addition-base))`. `unsafeCSS` is
  applied after the theme's variables, which is how azdiffs overrides the background today.
- `themeType: 'system'` makes the engine follow `prefers-color-scheme`, as azdiffs' tokens do.

### Design rules that apply (from `.factory/design/DESIGN.md`)

- "Inside virtualized components (tree, diff) change colors only, never sizes."
- "Use tokens, not literal colors (diff engine variables excepted)."
- "Every icon-only control has a name and a tooltip; focus is visible (2px `accent`)."
- Dense UI is 13px; metadata and hints are 12px `muted`.
- The Diff engine entry of DESIGN.md says "`pierre-dark`/`pierre-light` themes"; update it.

## Commands you will need

Run from the repository root.

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install (the worktree may have no `node_modules`) | `bun install` | exit 0 |
| Add the dependency | `cd apps/web && bun add @shikijs/themes@^4.6.0` | `apps/web/package.json` gains the line; `bun.lock` changes only in the `@azdiffs/web` workspace entry |
| Typecheck | `bun run typecheck` | exit 0 |
| Lint + format | `bun run lint` (fix with `bun run lint:fix`; it also reformats unrelated JSON/Markdown, so restore files outside scope afterwards) | exit 0 |
| Unit tests | `bun run test` | all pass |
| Browser install (once) | `bunx playwright install chromium` | exit 0 |
| Browser tests | `bun run e2e` | all pass (builds the e2e bundle first) |
| One spec, repeated | `cd apps/web && bunx playwright test e2e/themes.spec.ts --repeat-each 3` (after `bun run e2e` built the bundle) | all pass |
| Package check | `bun run pack:check` | passes |

## Implementation rules relevant to this plan

- **One catalog, one store, both in `apps/web/src/lib/diffs/`.**
  - `syntax-themes.ts` (the catalog, no React, no storage):

    ```ts
    export type ThemeMode = 'dark' | 'light'
    export interface SyntaxTheme {
      /** The theme module's own `name`; the engine refuses any other. */
      id: string
      label: string
      mode: ThemeMode
      family: 'pierre' | 'other'
      load: ThemeModuleLoader   // one literal import() per theme
    }
    export const SYNTAX_THEMES: readonly SyntaxTheme[]
    export interface SyntaxThemeChoice { dark: string; light: string }
    export const DEFAULT_SYNTAX_THEME: SyntaxThemeChoice   // pierre-dark / pierre-light
    export function findSyntaxTheme(id: string): SyntaxTheme | undefined
    export function themesFor(mode: ThemeMode): readonly SyntaxTheme[]
    /** Keeps only well-formed values: a known id of the right mode, else that mode's default. */
    export function parseSyntaxThemeChoice(raw: string | null): SyntaxThemeChoice
    /** The engine CSS for a choice (see "The background rule"). */
    export function diffUnsafeCss(choice: SyntaxThemeChoice): string
    ```

    Pierre themes import from `@pierre/theme/<id>`, the others from `@shikijs/themes/<id>`.
    Keep the existing `as unknown as ThemeModuleLoader` cast where the module types need it
    (the Pierre modules type their arrays as readonly).
  - `syntax-theme-store.ts` (the state): `STORAGE_KEY = 'azdiffs:syntax-theme'`, a
    module-level `SyntaxThemeChoice` read once with `parseSyntaxThemeChoice`,
    `currentSyntaxTheme()` (the value now, for code outside React),
    `setSyntaxTheme(mode, id)` (ignores an id that `findSyntaxTheme` does not know or whose
    mode differs), `useSyntaxTheme()`, plus the load problem of decision 9
    (`useSyntaxThemeProblem(): string | null`, the failed theme's label). Same shape and
    same try/catch around storage as `features/pr-files/view-state.ts`.
- **Registration**: `worker-pool.tsx` registers every catalog entry once at module load
  (`for (const theme of SYNTAX_THEMES) registerCustomTheme(theme.id, theme.load, 'textmate')`).
  Registration is lazy, so this loads nothing.
- **The pool follows the store.** In `worker-pool.tsx`:
  - `DiffsWorkerPool` builds `highlighterOptions` from the store's value **at mount**
    (`useState(() => ({ theme: currentSyntaxTheme(), preferredHighlighter: 'shiki-js' }))`),
    so a saved theme is the first one used.
  - A child component rendered inside the provider (it needs `useWorkerPool()`) runs an
    effect on every choice change, including the first render:
    `pool.setRenderOptions({ theme: choice })`. On rejection it restores the previous
    choice in the store and records the problem. Guard against out-of-order answers: act on
    a rejection only if the choice it was sent for is still the current one.
  - Export `DEFAULT_SYNTAX_THEME` instead of `DIFF_THEME`, and `diffUnsafeCss` instead of
    `DIFF_UNSAFE_CSS`. `grep -rn "DIFF_THEME\|DIFF_UNSAFE_CSS" apps/web/src` must end empty.
- **The view options also carry the choice.** `files-view.tsx` reads `useSyntaxTheme()` and
  passes `theme: choice` and `unsafeCSS: diffUnsafeCss(choice)` inside the existing
  `useMemo` (add `choice` to its dependencies). The pool's theme wins for highlighting; the
  option keeps the view consistent and re-applies the CSS. `dev/diff-fixture.tsx` does the
  same so it stays a faithful fixture.
- **The background rule** (`diffUnsafeCss`, decisions 2, 6 and 7). The string has a constant
  part and one block per mode that is present only when that mode's theme is of the Pierre
  family:

  ```css
  :host {
    --diffs-header-font-family: var(--font-sans, system-ui, sans-serif);
    --diffs-addition-color-override: light-dark(#13784f, #7ee2b8);
    --diffs-deletion-color-override: light-dark(#c23434, #ff8a8a);
  }
  /* only when choice.dark is a Pierre theme */
  @media (prefers-color-scheme: dark) {
    :host { --diffs-dark-bg: #131313; --diffs-bg-separator-override: #191919; }
  }
  /* only when choice.light is a Pierre theme */
  @media (prefers-color-scheme: light) {
    :host { --diffs-light-bg: #ffffff; --diffs-bg-separator-override: #f6f6f7; }
  }
  [data-separator-content], [data-expand-button] { font-size: 12px; }
  [data-gutter-utility-slot] { right: -22px; }
  ```

  For the default choice this must compute to exactly today's colors in both modes. For any
  other theme no background or separator override exists, so the engine uses the theme's
  background and derives separators and line numbers from it. Never add a property that
  changes a size. If a media query does not take effect inside the engine's style layer,
  fall back to `light-dark()` values that repeat the engine's own formulas
  (`color-mix(in lab, var(--diffs-bg) 96%, var(--diffs-mixer))` light,
  `… 85% …` dark, from `@pierre/diffs/dist/style.js`) and say so in the report.
- **The mode in effect**: a small hook `useColorSchemeMode(): ThemeMode` in
  `apps/web/src/lib/color-scheme.ts`, `useSyncExternalStore` over
  `window.matchMedia('(prefers-color-scheme: light)')` (light when it matches, else dark,
  which is azdiffs' default). Outside a browser it answers `'dark'`.
- **The picker** is part of `ViewOptions`, which stays presentational: new props
  `themes: readonly { id: string; label: string; family: 'pierre' | 'other' }[]`,
  `theme: string`, `onThemeChange(id: string): void`, `themeMode: ThemeMode`,
  `themeProblem: string | null`. `files-view.tsx` supplies them from the store and the hook.
  Give the select an `aria-label` (the row label is `aria-hidden`, as in the other rows) and
  connect the hint line with `aria-describedby`.
- **Strings** go in `apps/web/src/i18n/messages/files.tsx` for `en`, `ptBR` and `es`;
  `Translation<typeof en>` makes a missing key a type error. Theme labels are proper names
  and are not translated.
- **License notice**: add `@shikijs/themes` `4.6.0` `MIT` to the table of
  `apps/cli/THIRD_PARTY_NOTICES.md` (alphabetical, after `@shikijs/primitive`) and a
  `## @shikijs/themes@4.6.0` section in the same format as `## @shikijs/langs@4.6.0`, with
  the text of `node_modules/@shikijs/themes/LICENSE`. Add `'@shikijs/themes'` to the markers
  `pack-check.ts` asserts.
- Follow the files' style: comments explain why, messages from `useT()`, Biome formatting.
  Update the header comments of `worker-pool.tsx` and `vite.config.ts` that say "two themes".

## Scope

**In scope**:

- `apps/web/src/lib/diffs/syntax-themes.ts` (create), `syntax-themes.test.ts` (create)
- `apps/web/src/lib/diffs/syntax-theme-store.ts` (create)
- `apps/web/src/lib/color-scheme.ts` (create)
- `apps/web/src/lib/diffs/worker-pool.tsx`
- `apps/web/src/features/pr-files/components/files-view.tsx` (the options memo and the
  `ViewOptions` props only)
- `apps/web/src/features/pr-files/components/view-options.tsx`
- `apps/web/src/dev/diff-fixture.tsx`
- `apps/web/src/i18n/messages/files.tsx`
- `apps/web/vite.config.ts` (the comment only)
- `apps/web/package.json`, `bun.lock` (the one dependency)
- `apps/web/e2e/themes.spec.ts` (create)
- `apps/cli/THIRD_PARTY_NOTICES.md`, `apps/cli/scripts/pack-check.ts` (the marker list)
- `.factory/design/DESIGN.md` (the Diff engine entry and the View options list),
  `docs/reviewing.md` (a short "Syntax theme" section), `README.md` (the Diff bullet)
- `.factory/plans/README.md` (status only)

**Out of scope** (do not touch):

- `apps/web/src/styles/app.css` and every `--azd-*` token: app theming is a later plan.
- An in-app light/dark switch, custom or imported themes (VS Code JSON), per-repository
  themes.
- Highlighting Markdown code blocks, suggested changes or the Conflicts tab.
- `apps/web/src/features/pr-files/view-state.ts` and its storage key.
- The `shippedHighlighting` stubs in `vite.config.ts`, the grammar list, the worker.
- `apps/cli/src/server.ts` (the CSP): theme chunks load from the page's own origin.
- Upgrading `@pierre/diffs`, `@pierre/theme` or `shiki`.

## Git workflow

- Work on the current branch unless the operator names another. Commit subjects are
  imperative sentences without a prefix ("Add whitespace filtering and review roadmap plans").
- Commit only if the operator asked. Do not push or open a pull request unless told to.

## Steps

### Step 1: The catalog and its tests

Add the dependency. Create `syntax-themes.ts` with the 47 entries of the table,
`parseSyntaxThemeChoice`, `themesFor`, `findSyntaxTheme` and `diffUnsafeCss`. Write
`syntax-themes.test.ts` (Test plan, unit).

**Evidence**: `cd apps/web && bun test src/lib/diffs` → all pass, including "every theme
loads under its id".

### Step 2: The store and the pool

Create `syntax-theme-store.ts` and `color-scheme.ts`. Change `worker-pool.tsx`: register the
catalog, build the options from the store at mount, add the sync component. Replace
`DIFF_THEME`/`DIFF_UNSAFE_CSS` in `files-view.tsx` and `dev/diff-fixture.tsx`.

**Evidence**: with nothing stored, the Files tab looks exactly as before in both modes (the
code background computes to `rgb(19, 19, 19)` dark and `rgb(255, 255, 255)` light). Put
`{"dark":"dracula","light":"pierre-light"}` in `localStorage` under `azdiffs:syntax-theme`
by hand, reload in dark mode: the code is Dracula from the first highlight.

### Step 3: The picker

Add the row to `ViewOptions`, the strings in three languages, and the wiring in
`files-view.tsx`.

**Evidence**: choosing a theme re-colors the open files without a reload and without moving
the scroll position; the commit diff page has the same row.

### Step 4: Browser tests

Write `apps/web/e2e/themes.spec.ts` (Test plan, e2e). Model it on `whitespace.spec.ts` (its
`viewOptions` helper, `fileItem`, the tall viewport, `page.emulateMedia({ colorScheme })`).

### Step 5: Notices, documentation and gates

Update `THIRD_PARTY_NOTICES.md` and the `pack-check.ts` markers, DESIGN.md, `docs/reviewing.md`
and the README bullet. Run every command in "Commands you will need".

## Test plan

**Unit** (`apps/web/src/lib/diffs/syntax-themes.test.ts`; model on
`features/pr-files/view-state.test.ts`):

1. Ids are unique; both defaults are in the catalog with the right mode; each mode has the
   five Pierre entries first.
2. Every entry loads under its id: `await theme.load()` (unwrap `default`) has
   `name === theme.id`, and its `type`, when it states `dark` or `light`, equals
   `theme.mode`. This is the guard against the engine's name check.
3. `parseSyntaxThemeChoice`: `null`, invalid JSON, a non-object, an unknown id, a light id in
   the dark slot and a missing key each fall back per mode; a valid pair is kept.
4. `diffUnsafeCss`: the default choice contains both mode blocks with `#131313`/`#ffffff`;
   `{ dark: 'dracula', light: 'pierre-light' }` has no dark block and still has the light
   one; `{ dark: 'pierre-dark-soft', … }` keeps the dark block; every result contains both
   addition and deletion overrides; no result contains `height`, `padding`, `margin`,
   `line-height` or `width`.

**e2e** (`apps/web/e2e/themes.spec.ts`, against the mocked small pull request):

1. Default, dark mode: the select shows "Pierre Dark"; the code background of a file card
   is `rgb(19, 19, 19)`. Record one highlighted token's computed color.
2. Choose "GitHub Dark": the code background becomes that theme's (`rgb(13, 17, 23)`), the
   same token's color differs from the recorded one, the file header's background is
   unchanged, an added row is still tinted green (its background differs from the code
   background). `localStorage['azdiffs:syntax-theme']` has `github-dark-default` for dark
   and `pierre-light` for light.
3. Nothing moves: before and after choosing a theme, the first file card's header box
   (`boundingBox()`), the diff scroller's `scrollTop` (scroll down first) and the number of
   rendered thread cards are equal.
4. Reload: the select shows "GitHub Dark" and the background is the theme's as soon as the
   first file is highlighted. Opening a commit diff shows the same theme and the same row in
   its View options.
5. Light mode (`emulateMedia`): the select lists light themes only, shows "Pierre Light",
   the background is white. Choose "Solarized Light" (`rgb(253, 246, 227)`); back in dark
   mode "GitHub Dark" is still selected and applied.
6. A Pierre variant keeps the azdiffs background: choose "Pierre Dark Soft" → still
   `rgb(19, 19, 19)`, token color changed.
7. A stored id that no longer exists (`{"dark":"gone","light":"pierre-light"}`) opens in
   Pierre Dark with no console error.
8. A theme chunk that fails (`page.route` aborting the asset whose name contains `nord`):
   choosing "Nord" shows "Could not load Nord.", the select returns to the previous theme,
   the code keeps its colors.
9. The Overview has no "Syntax theme" control.
10. No request to `dev.azure.com` is made by choosing a theme (`azureDevOps.requests` length
    is unchanged), and `problems.list` is empty in every test (except the aborted asset of
    test 8, which the test filters by its URL).

Read the theme backgrounds for the assertions from the theme modules
(`colors['editor.background']`) rather than trusting the values above if they differ.

## Done criteria

- [ ] View options has "Syntax theme" in pull request diffs and commit diffs; the Overview
      does not (e2e 4, 9).
- [ ] A chosen theme changes token colors and the code background at once, per mode, and is
      remembered (e2e 2, 4, 5).
- [ ] With nothing stored, both modes look exactly as before (e2e 1, 5).
- [ ] Choosing a theme changes no size and no scroll position (e2e 3; unit 4).
- [ ] Every catalog theme loads under its id (unit 2).
- [ ] A failed load keeps the previous theme and says so (e2e 8).
- [ ] `grep -rn "DIFF_THEME\|DIFF_UNSAFE_CSS" apps/web/src` prints nothing.
- [ ] `git diff --stat 4cc428c -- apps/web/src/styles apps/cli/src packages` prints nothing.
- [ ] `apps/cli/THIRD_PARTY_NOTICES.md` lists `@shikijs/themes@4.6.0` with its license text.
- [ ] `ptBR` and `es` have every new string; `bun run typecheck` exits 0.
- [ ] `bun run lint`, `bun run test`, `bun run e2e`, `bun run pack:check` exit 0, and the new
      spec passes three times in a row.
- [ ] DESIGN.md, `docs/reviewing.md` and the README describe the feature.
- [ ] No file outside "In scope" is modified (`git status --short`).
- [ ] Plan row updated in `.factory/plans/README.md`.

## STOP conditions

- **A theme changes a row's or a header's height**, or the virtualized diff logs
  "reconciled item height does not match DOM height" after a theme change. Remove that theme
  from the catalog and report it; if it happens for every theme, stop and report.
- **`setRenderOptions` does not re-color mounted views**, or leaves workers on the old theme.
  Do not work around it by remounting the code view (that loses scroll position, expanded
  hunks and open composers). Report what you observed.
- **The background rule cannot keep the default look pixel-equal** in either mode with the
  media queries or the documented fallback. Report before changing any `--azd-*` token.
- **The dependency cannot be added at `4.6.0`** (a second Shiki version would be installed).
  Report; do not upgrade Shiki inside this plan.
- **The fix needs a change to the CSP or to the `shippedHighlighting` stubs.** Report first.

A changed excerpt, a renamed helper or a failing test of your own is a reason to adapt and
recheck, not to stop.

## Maintenance notes

- **Reviewers should check**: that `diffUnsafeCss` holds colors and fonts only; that the
  default choice's CSS computes to the old values; that no theme module is imported
  statically (each must stay its own chunk: `ls apps/web/dist/assets | grep -c dracula` → 1).
- **Adding a theme** is one catalog line. Its id must be the module's own `name`; unit test 2
  fails otherwise.
- **Upgrading `@pierre/diffs`**: re-read "The pool's theme wins" and the CSS variable names.
  They are internals, not documented API.
- **App theming (the next step)** will want the same per-mode store shape. When azdiffs gets
  its own light/dark switch, `useColorSchemeMode` is the one place that decides the mode, and
  the engine's `themeType` must change from `'system'` with it.
- **Later**: importing a VS Code theme JSON, highlighting Markdown code blocks with the same
  theme, syncing the choice across tabs (`storage` event).
