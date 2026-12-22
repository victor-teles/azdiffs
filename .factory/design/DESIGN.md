# azdiffs design system

A quiet, dense, keyboard-first review tool. The structure follows **Million Review**
(an overview page and a separate review mode, both with a full-height sidebar), with
details from **DiffsHub** (file tree with type icons, status letters and `+n −m`, diff
stats) and **pulls.review** (compact header, "n / m viewed" with a ring, file cards with
a Viewed checkbox and a bold name next to a dim folder).

Tokens live in `apps/web/src/styles/app.css` (CSS variables `--azd-*`, mapped to Tailwind
colors such as `bg-surface`, `text-muted`, `text-added`). Shared controls live in
`apps/web/src/components/ui/` (`controls.tsx`, `menu.tsx`, `icons.tsx`).

## Layout

- **Frame** (`app/shell.tsx` `AppFrame`): sidebar on the left (260px; review mode 280px,
  resizable 180–640, can be hidden), a 52px top bar, the page below. Every page draws
  its own frame; the quick switcher is global.
- **Sidebar** (`SidebarLayout`): 52px top row (the azdiffs mark, or "← Back" in review
  mode), the body (scrolls on its own), the signed-in user at the bottom.
- **Home `/` and `/{org}`**: the inbox sidebar (search, `Created | To review`, per
  organization: name, count, project choice, rows) and a calm centered empty state
  ("Select a pull request", the URL box, your organizations).
- **Overview** (`/…/pullrequest/{id}`): inbox sidebar; top bar `repository / ⟟ #id` with
  `⌘K`, Open in Azure DevOps, `Approve ▾`, the merge split button. Center column max
  820px: 28px/600 title with a muted `#id`, a meta row (state pill, author, created,
  files), branch chips `target ← source` (mono, copy on source), the segmented
  `Description | Discussion n | Commits n` (links: `?section=discussion`, `/commits`),
  then "N files changed" with **Review changes**. Right rail 260px: Reviewers, Checks,
  Branch (merge state, completion progress and notices), Work items, Labels. While the
  pull request is active (Plan 020): a ghost pencil after the title opens an inline field
  in the same 28px/600 type; the description's ghost **Edit** opens the comment composer
  in place (count from 3,600 characters); Work items and Labels get a 24px icon button in
  the section header (link / plus) that opens a popover (combobox and listbox; name field),
  and each row or chip a remove button; pending rows say "Linking…", "Adding…",
  "Removing…". A field changed elsewhere shows a warning notice with "Show theirs" and
  "Save mine anyway".
- **Review mode** (`/files`, `/commits/{sha}`): review sidebar (Back, `Files n | Commits
  n`, filter box, the tree or the commits, collapsible Diff stats). Top bar: sidebar
  toggle, `repository / ⟟ title #id +a −d`, `3 / 4 viewed` ring, search in diff, View
  options (Changes since, Split/Unified, Scroll/Wrap, comments All/Active/Hidden,
  keyboard shortcuts), `⌘K`, Azure DevOps, vote, merge.

## Tokens

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `canvas` / `sidebar` | `#101010` | `#ffffff` / `#fafafa` | page, sidebars |
| `surface` | `#161616` | `#ffffff` | cards, inputs, popovers |
| `raised` | `#1c1c1c` | `#f4f4f5` | secondary buttons, segmented track |
| `header` | `#1b1b1b` | `#f7f7f8` | file card headers |
| `border` / `border-strong` | white 9% / 15% | black 10% / 16% | hairlines, hover |
| `hover` / `selected` | white 5% / 8% | black 4% / 6% | rows, current item |
| `fg` / `fg-strong` / `muted` | `#ededed` / `#fff` / `#a3a3a3` | `#18181b` / `#09090b` / `#5f5f66` | text |
| `added` / `deleted` | `#7ee2b8` / `#ff8a8a` | `#13784f` / `#c23434` | `+n −m`, status |
| `modified` / `renamed` | `#e7c36c` / `#c3a6ff` | `#8a5d00` / `#6d45c2` | file status |
| `accent` | `#4c8dff` | `#2563eb` | focus ring, selection, links in text, running |
| `side-source` / `side-target` | `#6cb6ff` / `#d2a8ff` | `#0a5cc2` / `#7c3aed` | the two branches of a merge conflict (never red/green: neither side is "removed"); rows at 10% tint, word marks at 28%, chips at 12% |
| `primary` | `#ededed` on `#111` | `#18181b` on `#fff` | the one strong action |

All text pairs meet 4.5:1 on their surfaces. Color never carries meaning alone: file
status has an icon with its word (`aria-label`/`title`) and a letter in the tree; viewed
rows have a check titled "Viewed"; checks and votes are written out.

## Type

Inter Variable (bundled, `@fontsource-variable/inter`, served from the page's origin;
`font-feature-settings: "cv11", "ss03"`), system monospace for code, branches, hashes.

| Role | Size / weight |
| --- | --- |
| PR title (overview) | 28px / 600, tracking −0.02em |
| Section heading | 18px / 600 (files changed), dialogs 16px / 600 |
| Base UI, description | 14px / 400, line-height 1.5–1.65 |
| Dense UI (tree, file headers, toolbars, rail rows, menus) | 13px |
| Metadata, counts, hints | 12px, `muted`, `tabular-nums` for numbers |

## Shape and depth

- Radius: cards 10px (file cards, thread cards, composer, lists), controls 6–8px
  (`rounded-[7px]` buttons and inputs), pills full.
- Hairline borders, no heavy shadows. Popovers, menus and dialogs use `--azd-shadow`
  (soft shadow + 1px ring). Selected segments use the `selected` fill plus a 1px ring.

## Components

- **Buttons** (`controls.tsx`): `PRIMARY_BUTTON` (inverted, one per place: Review
  changes, Complete/Set auto-complete, Open), `SECONDARY_BUTTON`, `GHOST_BUTTON`,
  `DANGER_BUTTON`, `SMALL_BUTTON` (dense rows). Height 32px (28px small).
- **IconButton / IconLink**: always `aria-label` + `title`; `framed` in the top bar.
- **Segmented**: a WAI-ARIA radio group (arrow keys, one tab stop). Navigation that
  changes the URL (Overview sections) is a `nav` of links with `aria-current="page"`.
- **MenuButton / Popover** (`menu.tsx`): menus with arrow keys, Esc returns focus to the
  trigger; popovers are non-modal dialogs closed by Esc or an outside press.
- **File card** (`pr-files/components/file-header.tsx`): CodeView `renderCustomHeader`,
  fixed 44px (`FILE_HEADER_HEIGHT`, passed as `itemMetrics.diffHeaderHeight`); chevron,
  status icon, name (500) + dim folder, copy path, comments, `+n −m`, Viewed, `⋯` menu
  (Comment on file, Copy path, Open file in Azure DevOps). Cards are drawn with a 1px
  box-shadow ring and `overflow: clip` on `diffs-container` (never a border: the
  virtualized diff computes heights itself). Gap 12px between cards.
- **Viewed**: ticking collapses the card to its header in place; if its header was stuck
  at the top, the card is scrolled to the top so the next header follows directly. The
  next file becomes current; nothing else scrolls.
- **File tree** (`@pierre/trees`): rows fixed at 28px. Per-file `+n −m` and the viewed
  check go through `renderRowDecoration` (single-line lane that truncates), refreshed by
  `model.setLabels(sameLabels)`. Never inject CSS that can change a row's height.
- **Diff engine** (`@pierre/diffs`): one syntax theme per color mode, picked in View
  options (`lib/diffs/syntax-themes.ts`; default `pierre-dark`/`pierre-light`). The Pierre
  themes keep azdiffs' code background (`#131313` dark, `#ffffff` light) and separators,
  passed down as variables on the scroller; any other theme brings its own background.
  Chrome (file headers, cards, threads) never follows the theme. `CODE_VIEW_CSS` sets only
  colors and fonts (Inter for headers and separators, azdiffs' addition and deletion
  colors) and never changes with the theme: the engine forgets measured heights when it
  does. Hunk separators are the engine's
  `line-info` ("25 unmodified lines" with expand controls).
- **Threads and composer**: 10px cards, 13px text, avatars as initials, status as a pill
  with its word; composer Write/Preview tabs, `⌘↵` to send.
- **Markdown toolbar** (`pr-review/components/markdown-toolbar.tsx`): in the composer's Write
  tab, above the field. 28px icon buttons (`text-muted`, `hover` fill), groups split by a 1px
  `border` rule: Heading, Bold, Italic, Strikethrough | Quote, Inline code, Code block, Link |
  Bulleted, Numbered, Task list | Suggest change (right-side lines only; its word shows when
  the composer is at least 27rem wide, a container query). `role="toolbar"` with one tab stop
  (arrow keys move); every button has its name and a tooltip with the shortcut (`Bold (⌘B)`).
  Buttons never take focus from the field on click.
- **Suggested change** (`pr-review/components/suggested-change.tsx`): an 8px box on `canvas`
  inside the comment, a `header` caption ("Suggested change", the line range, Copy), mono 12px
  rows: removed lines on `deleted` at 12% with a `−` glyph, added lines on `added` at 12% with
  `+`, and a hidden "Removed:"/"Added:" word (color never alone). Without known lines it shows
  the text only. Apply controls sit in a footer row under a hairline; reasons it cannot apply
  are written out next to a disabled button.
- **Commit suggestion dialog**: the merge dialog's `Modal` (focus-trapped, Esc closes unless
  committing): a `raised` summary list (File, Lines, Branch in mono), the commit message
  (mono textarea), "Resolve thread", and one primary "Commit suggestion".

- **Conflicts tab** (`pr-conflicts/components/`, mock `.factory/design/mocks/013-conflicts.html`):
  review-mode frame with the sidebar's `Files | Commits | Conflicts n` switcher and the
  conflicted files grouped *To resolve* (warning ring), *Resolved* (filled `added` check),
  *Resolve in Azure DevOps* (dashed ring); a "n / m resolved" ring in the top bar; an info
  note (accent `i` icon, hairline card) saying where resolutions go. One file card at a time
  (the file card's 44px header: name + dim folder, the kind as a `warning` pill, progress,
  ghost tools, primary **Mark resolved** with its reason written next to it when disabled).
  Branches are chips: a filled letter circle on the side color plus the mono name. A conflict
  block: header (status glyph, "Lines a–b", topic), the two sides side by side (stacked in a
  container narrower than 48rem) with per-line checkboxes and word marks, a radio row of
  choices with `kbd` hints (Combine first and tagged "recommended" when possible), and a
  Result pane on `code` with each line's branch letter in the gutter, plain text in the side's
  color like a diff's +/− (pencil when edited); the side columns and one-sided clean rows
  carry no per-line badge (their header or caption names the branch). The focused
  block (when a file has several) has a full 2px `accent` outline inside its edge (an outline,
  so the rows' backgrounds cannot cover it), never a one-sided stripe. Decided blocks collapse
  to their header and result. Pick-one conflicts are two radio cards worded by consequence.
  "Fill safe choices (n)" is a ghost button with a spark icon in the file header (and a
  secondary "in all files" button under the banner); filled blocks stay expanded with an
  "Auto-filled · {reason}" pill in their header.
  Measured contrast of the side colors: dark 8.4:1 / 9.3:1 on `surface`; light 6.3:1 /
  5.7:1 on white; chip text on its 12% tint ≥ 4.75:1 in both themes.

**AI review** (`review-card.tsx`, `review-behavior.tsx`, `review-point.tsx`): one card with a 16px
semibold sentence that says how many behaviors changed and how many need the reviewer, then one bordered
list. A closed row is a title and a two-word tag on the right (danger or warning while something is
open, muted otherwise). An open row has, in this order: the scenario table (Scenario, Before muted,
After with ✓ or ! as well as a color), the toggles for the secondary views, the points, how to test. A
point is a bordered block: impact, category and mono `file:line` in 12px, a 13px medium title, the text,
the quoted line in a mono box, and small buttons with **Comment on the line** first. Once handled it
shrinks to its title. There is one list of points and one place to act on each: do not repeat a line in
a second section. A view that has nothing to show has no button; do not show it disabled.

**Story** (`story-view.tsx`, opened with **Step by step**): **Before** and **After** as two bordered panels, side by side from 640px
of card (760px with 4 actors), stacked below that. Each has the actors in equal columns with a thin
line under each, then one row per step: the message in a 21px label centered on its arrow, the
explanation, and its source in small muted text (**View change** with the line, "Inferred", or "Same before
and after"). A label never leaves its panel. The selected step uses the selected background and
the accent for its arrow; good and bad outcomes have a sign (✓, !) as well as a color. The rows are
text in reading order and the arrows are hidden from screen readers.

## Motion

Minimal: color transitions on hover; the viewed ring animates its arc (off with
`prefers-reduced-motion`). Loading uses a slow pulse that also stops with reduced motion.
In a story, the message of a step the reviewer selects moves from its sender (`.azd-pass`, 240 ms,
only without reduced motion). Nothing plays by itself.

## Checklist for new UI

1. Use tokens, not literal colors (diff engine variables excepted).
2. 13px for dense UI, 14px for reading; numbers `tabular-nums`.
3. Every icon-only control has a name and a tooltip; focus is visible (2px `accent`).
4. Status, votes and checks are written out next to any color.
5. Inside virtualized components (tree, diff) change colors only, never sizes.
