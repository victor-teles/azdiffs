// Each file's card header in the diff (rendered through CodeView's `renderCustomHeader`,
// sticky while its file scrolls): collapse, the change as an icon with its word for
// assistive technology, the name and its folder, copy path, comment count, `+n −m`,
// Viewed, and a menu (comment on file, copy path, open in Azure DevOps).
//
// The header's height is fixed (FILE_HEADER_HEIGHT, also given to CodeView as the item
// header height): the virtualized diff computes positions from it.
import { type ReactNode, useState } from 'react'
import { LineCounts } from '../../../components/ui/controls.tsx'
import {
  ChangeGlyph,
  ChevronDownIcon,
  ChevronRightIcon,
  CommentIcon,
  CommentPlusIcon,
  CopyIcon,
  ExternalIcon,
  MoreIcon,
} from '../../../components/ui/icons.tsx'
import { MenuButton, type MenuEntry } from '../../../components/ui/menu.tsx'
import { messages, useT } from '../../../i18n/index.ts'
import type { ChangeKind } from '../change-set.ts'
import type { FileSummary } from '../use-diff-items.ts'

export const FILE_HEADER_HEIGHT = 44

/** The change in words, looked up when read (in the page's language). */
export const CHANGE_LABELS: Readonly<Record<ChangeKind, string>> = {
  get added() {
    return messages().files.change.added
  },
  get modified() {
    return messages().files.change.modified
  },
  get deleted() {
    return messages().files.change.deleted
  },
  get renamed() {
    return messages().files.change.renamed
  },
}

const CHANGE_TONE: Readonly<Record<ChangeKind, string>> = {
  added: 'text-added',
  modified: 'text-modified',
  deleted: 'text-deleted',
  renamed: 'text-renamed',
}

/** The change as an icon, named for assistive technology and on hover (never color alone). */
export function ChangeMarker({ change, path }: { change: ChangeKind; path?: string }) {
  const label = useT().files.change[change]
  return (
    <span
      title={label}
      data-testid="change-marker"
      data-change={change}
      data-path={path}
      className={`inline-flex shrink-0 ${CHANGE_TONE[change]}`}
    >
      <ChangeGlyph change={change} />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function splitPath(path: string): { name: string; directory: string } {
  const slash = path.lastIndexOf('/')
  return slash === -1
    ? { name: path, directory: '' }
    : { name: path.slice(slash + 1), directory: path.slice(0, slash) }
}

export interface FileCardHeaderProps {
  summary: FileSummary
  generated: boolean
  collapsed: boolean
  onToggleCollapsed(): void
  /** Absent with `onViewedChange` when read-only: no Viewed checkbox. */
  viewed?: boolean
  onViewedChange?: (viewed: boolean) => void
  /** Opens a composer for a comment on the file as a whole; absent when read-only. */
  onCommentOnFile?: () => void
  /** The file in Azure DevOps. */
  webUrl: string
  /** A link to this file in the Conflicts tab, when it conflicts with the target (Plan 013). */
  conflict?: ReactNode
}

export function FileCardHeader({
  summary,
  generated,
  collapsed,
  onToggleCollapsed,
  viewed,
  onViewedChange,
  onCommentOnFile,
  webUrl,
  conflict,
}: FileCardHeaderProps) {
  const t = useT()
  const words = t.files.header
  const { file } = summary
  const { name, directory } = splitPath(file.path)
  const [copied, setCopied] = useState(false)
  const copyPath = () => {
    void navigator.clipboard.writeText(file.path).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1200)
      },
      () => setCopied(false),
    )
  }
  const menu: MenuEntry[] = [
    ...(onCommentOnFile === undefined
      ? []
      : [
          {
            label: words.commentOnFile,
            icon: <CommentPlusIcon className="size-3.5" />,
            onSelect: onCommentOnFile,
            testId: 'comment-on-file',
          },
        ]),
    { label: words.copyPath, icon: <CopyIcon className="size-3.5" />, onSelect: copyPath },
    {
      label: words.openInAzureDevOps,
      icon: <ExternalIcon className="size-3.5" />,
      onSelect: () => window.open(webUrl, '_blank', 'noopener,noreferrer'),
    },
  ]
  const stats = summary.stats
  return (
    <div
      className={`azd-file-header flex items-center gap-2 bg-header pr-2 pl-2 font-sans text-[13px] text-fg ${collapsed ? '' : 'shadow-[inset_0_-1px_0_var(--azd-border)]'}`}
      style={{ height: FILE_HEADER_HEIGHT }}
      data-testid="file-header"
      data-path={file.path}
    >
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!collapsed}
        aria-label={collapsed ? words.expand(file.path) : words.collapse(file.path)}
        title={collapsed ? words.expandTitle : words.collapseTitle}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg"
      >
        {collapsed ? (
          <ChevronRightIcon className="size-3.5" />
        ) : (
          <ChevronDownIcon className="size-3.5" />
        )}
      </button>
      <ChangeMarker change={file.change} path={file.path} />
      <span className="flex min-w-0 items-baseline gap-2" title={file.path}>
        <span className="shrink-0 truncate font-medium text-fg-strong">{name}</span>
        {directory.length > 0 && (
          <span className="min-w-0 truncate text-muted [direction:rtl] [text-align:left]">
            <bdi>{directory}</bdi>
          </span>
        )}
        {file.change === 'renamed' && file.originalPath !== undefined && (
          <span className="min-w-0 shrink truncate text-xs text-muted">
            {words.renamedFrom(<span className="font-mono">{file.originalPath}</span>)}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={copyPath}
        aria-label={words.copyPathOf(file.path)}
        title={words.copyPath}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg"
      >
        {copied ? (
          <span className="text-[10px] text-fg">✓</span>
        ) : (
          <CopyIcon className="size-3.5" />
        )}
      </button>
      {conflict}
      {generated && (
        <span className="shrink-0 rounded-md px-1.5 text-xs leading-5 text-muted shadow-[0_0_0_1px_var(--azd-border)]">
          {words.generated}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-3 pl-2">
        {summary.threadCount > 0 && (
          <span
            title={words.threads(summary.threadCount)}
            className="flex items-center gap-1 text-xs tabular-nums text-muted"
          >
            <CommentIcon className="size-3.5" />
            {summary.threadCount}
            <span className="sr-only">{words.threadsSr(summary.threadCount)}</span>
          </span>
        )}
        {stats !== null && <LineCounts additions={stats.additions} deletions={stats.deletions} />}
        {onViewedChange !== undefined && (
          <>
            {(stats !== null || summary.threadCount > 0) && (
              <span aria-hidden="true" className="h-4 w-px bg-border" />
            )}
            <label className="flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 text-[13px] text-muted hover:bg-hover hover:text-fg has-[:checked]:text-fg">
              <input
                type="checkbox"
                checked={viewed === true}
                onChange={(event) => onViewedChange(event.currentTarget.checked)}
                aria-label={words.viewedOf(file.path)}
                className="size-3.5"
              />
              <span aria-hidden="true">{words.viewed}</span>
            </label>
          </>
        )}
        <MenuButton
          label={words.fileActions(file.path)}
          entries={menu}
          trigger={(props) => (
            <button
              type="button"
              {...props}
              ref={props.ref}
              aria-label={words.moreActions(file.path)}
              title={words.moreActionsTitle}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg"
              data-testid="file-menu-button"
            >
              <MoreIcon className="size-4" />
            </button>
          )}
        />
      </span>
    </div>
  )
}
