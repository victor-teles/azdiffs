// The changed files as a tree (@pierre/trees, rendered in a shadow root): status-colored
// names with file-type icons, a status letter, `+n −m` per file and a "Viewed" check in
// the row's decoration lane, and the file on screen selected.
//
// Rows are virtualized at a fixed height, so nothing here may change a row's size: the
// decorations go through the tree's own `renderRowDecoration` (a single-line lane that
// truncates), never through CSS injected into the shadow root.
import type {
  FileTreeLabelsOption,
  FileTreeRowDecorationRenderer,
  GitStatusEntry,
} from '@pierre/trees'
import { FileTree, useFileTree } from '@pierre/trees/react'
import { type CSSProperties, useEffect, useMemo, useRef } from 'react'
import { type Messages, useT } from '../../../i18n/index.ts'
// The tree's default sort (directories first, natural names) matches compareTreePaths.
import type { ChangedFile } from '../change-set.ts'
import { rowDecoration } from '../tree-decorations.ts'

const TREE_STATUS: Readonly<Record<ChangedFile['change'], GitStatusEntry['status']>> = {
  added: 'added',
  modified: 'modified',
  deleted: 'deleted',
  renamed: 'renamed',
}

/** Row height in CSS pixels; fixed (the tree virtualizes rows of this height). */
export const TREE_ROW_HEIGHT = 28

/** Line counts per path; null until the file's diff is computed. */
export type TreeStats = ReadonlyMap<string, { additions: number; deletions: number } | null>

export interface FileTreePanelProps {
  files: readonly ChangedFile[]
  viewed: ReadonlySet<string>
  stats: TreeStats
  currentPath: string | null
  /** The filter box's text (the box itself lives in the sidebar). */
  filter: string
  onSelect(path: string): void
}

/** The tree's words; passing labels again is also how the tree is asked to re-render. */
function treeLabels(t: Messages): FileTreeLabelsOption {
  return {
    gitStatusTitles: { ...t.files.change },
    containsGitStatusTitle: t.files.containsChanges,
  }
}

export function FileTreePanel({
  files,
  viewed,
  stats,
  currentPath,
  filter,
  onSelect,
}: FileTreePanelProps) {
  const t = useT()
  // Once per language: a new language renders the rows (and their titles) again.
  const labels = useMemo(() => treeLabels(t), [t])
  const paths = useMemo(() => files.map((file) => file.path), [files])
  const gitStatus = useMemo(
    () => files.map((file) => ({ path: file.path, status: TREE_STATUS[file.change] })),
    [files],
  )
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  // Selections azdiffs makes itself (following the scroll) must not scroll the diff back.
  const programmatic = useRef<string | null>(null)
  const pathSet = useRef(new Set(paths))
  // The renderer reads the latest viewed marks and counts; the tree calls it per row.
  const decorations = useRef({ viewed, stats })
  decorations.current = { viewed, stats }
  const renderRowDecoration = useRef<FileTreeRowDecorationRenderer>(({ item }) =>
    item.kind === 'file'
      ? rowDecoration(
          decorations.current.stats.get(item.path),
          decorations.current.viewed.has(item.path),
        )
      : null,
  ).current

  const { model } = useFileTree({
    paths,
    gitStatus,
    flattenEmptyDirectories: true,
    initialExpansion: 'open',
    density: 'default',
    itemHeight: TREE_ROW_HEIGHT,
    icons: { set: 'complete', colored: true },
    labels,
    fileTreeSearchMode: 'hide-non-matches',
    renderRowDecoration,
    onSelectionChange: (selected) => {
      const path = selected.at(-1)
      if (path === undefined || path === programmatic.current) return
      if (!pathSet.current.has(path)) return
      onSelectRef.current(path)
    },
  })
  // Another comparison: new paths and markers in the same tree.
  const shownPaths = useRef(paths)
  useEffect(() => {
    pathSet.current = new Set(paths)
    if (shownPaths.current !== paths) {
      shownPaths.current = paths
      model.resetPaths(paths)
    }
    model.setGitStatus(gitStatus)
  }, [model, paths, gitStatus])

  // Viewed marks, line counts or the language changed: render the rows again (same size,
  // new lane text).
  useEffect(() => {
    void viewed
    void stats
    model.setLabels(labels)
  }, [model, viewed, stats, labels])

  useEffect(() => {
    model.setSearch(filter.length === 0 ? null : filter)
  }, [model, filter])

  // Follow the file on screen.
  useEffect(() => {
    if (currentPath === null) return
    for (const path of model.getSelectedPaths()) {
      if (path !== currentPath) model.getItem(path)?.deselect()
    }
    programmatic.current = currentPath
    model.getItem(currentPath)?.select()
    model.scrollToPath(currentPath, { offset: 'nearest' })
  }, [model, currentPath])

  return (
    <FileTree
      model={model}
      aria-label={t.files.tree.label}
      data-testid="file-tree"
      className="azd-file-tree min-h-0 flex-1"
      style={TREE_STYLE}
    />
  )
}

/** Maps the tree's theme variables onto azdiffs' tokens. */
const TREE_STYLE = {
  height: '100%',
  '--trees-bg-override': 'var(--azd-sidebar)',
  '--trees-fg-override': 'var(--azd-fg)',
  '--trees-fg-muted-override': 'var(--azd-muted)',
  '--trees-bg-muted-override': 'var(--azd-hover)',
  '--trees-border-color-override': 'var(--azd-border)',
  '--trees-selected-bg-override': 'var(--azd-selected)',
  '--trees-selected-fg-override': 'var(--azd-fg)',
  '--trees-selected-focused-border-color-override': 'var(--azd-accent)',
  '--trees-focus-ring-color-override': 'var(--azd-accent)',
  '--trees-accent-override': 'var(--azd-accent)',
  '--trees-font-family-override': 'var(--font-sans)',
  '--trees-font-size-override': '13px',
  '--trees-border-radius-override': '6px',
  '--trees-padding-inline-override': '8px',
  '--trees-status-added-override': 'var(--azd-added)',
  '--trees-status-modified-override': 'var(--azd-modified)',
  '--trees-status-deleted-override': 'var(--azd-deleted)',
  '--trees-status-renamed-override': 'var(--azd-renamed)',
  '--trees-git-added-color-override': 'var(--azd-added)',
  '--trees-git-modified-color-override': 'var(--azd-modified)',
  '--trees-git-deleted-color-override': 'var(--azd-deleted)',
  '--trees-git-renamed-color-override': 'var(--azd-renamed)',
} as CSSProperties
