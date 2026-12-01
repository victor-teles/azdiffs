// The current conflicted file, by kind: content conflicts get the region editor, pick-one
// conflicts and files that are not editable get two choice cards worded by consequence,
// renames and other kinds point to Azure DevOps, resolved files show what was chosen.
import {
  type Conflict,
  type ConflictResolution,
  type ContentConflict,
  type PickOneConflict,
  pullRequestWebUrl,
  type RenameConflict,
} from '@azdiffs/azure-devops'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { ExternalLink } from '../../../components/external-link.tsx'
import { GHOST_BUTTON, SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from '../../../components/ui/icons.tsx'
import { type Locale, useLocale, useT } from '../../../i18n/index.ts'
import { isGeneratedFile } from '../../pr-files/generated-files.ts'
import type { FilesScope } from '../../pr-files/queries.ts'
import type { PullRequestLocation } from '../../pull-request/queries.ts'
import type { ConflictDraftStore } from '../drafts.ts'
import type { Side } from '../merge3.ts'
import { type BlobText, useBlobText } from '../queries.ts'
import { ago, type BranchNames, resolutionText, unsupportedDetail } from '../wording.ts'
import { ContentConflictEditor, textSides } from './content-conflict.tsx'
import { FileCard, type FooterProps, fileName, type SaveControl } from './file-card.tsx'
import { BranchChip, CodeRow, lineText } from './parts.tsx'

export function ConflictFile({
  conflict,
  scope,
  location,
  names,
  store,
  save,
  footer,
}: {
  conflict: Conflict
  scope: FilesScope
  location: PullRequestLocation
  names: BranchNames
  store: ConflictDraftStore
  save: SaveControl
  footer: FooterProps
}) {
  const t = useT()
  const [changing, setChanging] = useState(false)
  if (conflict.resolutionStatus === 'resolved' && !changing && conflict.kind !== 'unsupported') {
    return (
      <ResolvedFile
        conflict={conflict}
        names={names}
        footer={footer}
        onChange={() => setChanging(true)}
      />
    )
  }
  switch (conflict.kind) {
    case 'content':
      return (
        <ContentFile
          conflict={conflict}
          scope={scope}
          names={names}
          store={store}
          save={save}
          footer={footer}
        />
      )
    case 'pickOne':
      return (
        <PickOneFile conflict={conflict} scope={scope} names={names} save={save} footer={footer} />
      )
    case 'rename':
      return (
        <RenameFile conflict={conflict} scope={scope} names={names} save={save} footer={footer} />
      )
    case 'unsupported':
      return (
        <FileCard
          conflict={conflict}
          names={names}
          save={{ ...save, problem: null }}
          blockedReason={null}
          onMarkResolved={() => {}}
          showMark={false}
          footer={footer}
        >
          <div className="space-y-2 px-3.5 py-3 text-[13px]" data-testid="unsupported-conflict">
            <p className="text-fg">{unsupportedDetail(conflict, names)}</p>
            <p className="text-muted">{t.conflicts.file.unsupported}</p>
            <ExternalLink href={pullRequestWebUrl(location)}>
              {t.conflicts.file.openInAzureDevOps}
            </ExternalLink>
          </div>
        </FileCard>
      )
  }
}

function useBlobs(scope: FilesScope, ids: readonly (string | null)[]) {
  const first = useBlobText(scope, ids[0] ?? null)
  const second = useBlobText(scope, ids[1] ?? null)
  const third = useBlobText(scope, ids[2] ?? null)
  return [first, second, third] as const
}

function ContentFile({
  conflict,
  scope,
  names,
  store,
  save,
  footer,
}: {
  conflict: ContentConflict
  scope: FilesScope
  names: BranchNames
  store: ConflictDraftStore
  save: SaveControl
  footer: FooterProps
}) {
  const t = useT()
  const [base, source, target] = useBlobs(scope, [
    conflict.baseBlob,
    conflict.sourceBlob,
    conflict.targetBlob,
  ])
  const failed = [base, source, target].find((query) => query.isError)
  const sides = textSides(conflict, base.data, source.data, target.data)
  // A lockfile opens on "use one side, then regenerate", unless choices were already started.
  const [perConflict, setPerConflict] = useState(() => store.read(conflict.path) !== null)
  if (failed !== undefined) {
    return (
      <FileCard
        conflict={conflict}
        names={names}
        save={save}
        blockedReason={t.conflicts.file.notLoaded}
        onMarkResolved={() => {}}
        footer={{ ...footer, regionKeys: false }}
      >
        <p role="alert" className="flex items-center gap-2 px-3.5 py-3 text-[13px] text-muted">
          {t.conflicts.file.notLoadedDetail}
          <button
            type="button"
            onClick={() => {
              for (const query of [base, source, target]) if (query.isError) void query.refetch()
            }}
            className="font-medium text-fg hover:underline"
          >
            {t.conflicts.file.tryAgain}
          </button>
        </p>
      </FileCard>
    )
  }
  if (sides === 'loading') {
    return (
      <FileCard
        conflict={conflict}
        names={names}
        save={save}
        blockedReason={t.conflicts.file.loading}
        onMarkResolved={() => {}}
        footer={{ ...footer, regionKeys: false }}
      >
        <div className="space-y-2 px-3.5 py-4" aria-busy="true">
          <span className="sr-only">{t.conflicts.file.loadingDetail}</span>
          {[70, 52, 64].map((width) => (
            <div
              key={width}
              className="azd-pulse h-3 rounded bg-raised"
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
      </FileCard>
    )
  }
  if (!('reason' in sides) && isGeneratedFile(conflict.path) && !perConflict) {
    return (
      <GeneratedFile
        conflict={conflict}
        names={names}
        save={save}
        footer={footer}
        onPerConflict={() => setPerConflict(true)}
      />
    )
  }
  if ('reason' in sides) {
    return (
      <SideChoiceFile
        conflict={conflict}
        names={names}
        save={save}
        footer={footer}
        reason={sides.reason}
        sizes={{ source: sizeOf(source.data), target: sizeOf(target.data) }}
      />
    )
  }
  return (
    <ContentConflictEditor
      conflict={conflict}
      sides={sides}
      names={names}
      store={store}
      save={save}
      footer={{ ...footer, regionKeys: true }}
    />
  )
}

function sizeOf(blob: BlobText | undefined): number | null {
  if (blob === undefined) return null
  return blob.kind === 'text' ? blob.bytes.byteLength : blob.size
}

function formatSize(bytes: number | null, locale: Locale): string {
  if (bytes === null) return ''
  if (bytes < 1024) return `${bytes} B`
  const oneDecimal = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  })
  if (bytes < 1024 * 1024) return `${oneDecimal.format(bytes / 1024)} KB`
  return `${oneDecimal.format(bytes / 1024 / 1024)} MB`
}

interface ChoiceCard<T extends string = Side> {
  value: T
  title: string
  chip: ReactNode
  detail: ReactNode
  preview?: ReactNode
}

/** Choice cards as a radio group, plus Mark resolved once one is chosen. */
function ChoiceCards<T extends string>({
  label,
  cards,
  value,
  onChange,
}: {
  label: string
  cards: readonly ChoiceCard<T>[]
  value: T | null
  onChange(value: NoInfer<T>): void
}) {
  const name = useId()
  return (
    <fieldset className="space-y-2 p-3.5">
      <legend className="sr-only">{label}</legend>
      {cards.map((card) => (
        <label
          key={card.value}
          className="grid cursor-pointer grid-cols-[1.125rem_minmax(0,1fr)] gap-x-2.5 rounded-[8px] border border-border bg-canvas p-3 hover:border-border-strong has-[:checked]:border-border-strong has-[:checked]:bg-[var(--azd-selected)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--azd-focus)]"
          data-testid={`choice-card-${card.value}`}
        >
          <input
            type="radio"
            name={name}
            checked={value === card.value}
            onChange={() => onChange(card.value)}
            className="mt-1 size-3.5 focus-visible:outline-none"
          />
          <span className="min-w-0 space-y-0.5">
            <span className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-fg">
              {card.title}
              {card.chip}
            </span>
            <span className="block text-xs text-muted">{card.detail}</span>
            {card.preview}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function Preview({ lines }: { lines: readonly string[] | null }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (lines === null) return null
  return (
    <span className="block pt-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={(event) => {
          event.preventDefault()
          setOpen(!open)
        }}
        className={`${GHOST_BUTTON} -ml-2 h-6`}
      >
        {open ? (
          <ChevronDownIcon className="size-3.5" />
        ) : (
          <ChevronRightIcon className="size-3.5" />
        )}
        {open ? t.conflicts.file.hideFile : t.conflicts.file.showFile}
      </button>
      {open && (
        <span className="mt-1 block max-h-72 overflow-auto rounded-[6px] bg-code py-0.5">
          {lines.map((text, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of an immutable file.
            <CodeRow key={index} number={index + 1}>
              {lineText(text)}
            </CodeRow>
          ))}
        </span>
      )}
    </span>
  )
}

function textLines(blob: BlobText | undefined): string[] | null {
  return blob?.kind === 'text' ? blob.file.lines : null
}

function PickOneFile({
  conflict,
  scope,
  names,
  save,
  footer,
}: {
  conflict: PickOneConflict
  scope: FilesScope
  names: BranchNames
  save: SaveControl
  footer: FooterProps
}) {
  const t = useT()
  const words = t.conflicts.file
  const [choice, setChoice] = useState<Side | null>(null)
  // The side that edited keeps the file; the other deleted it.
  const keeper: Side = conflict.type === 'editDelete' ? 'source' : 'target'
  const deleter: Side = keeper === 'source' ? 'target' : 'source'
  const [kept] = useBlobs(scope, [keeper === 'source' ? conflict.sourceBlob : conflict.targetBlob])
  const keptLines = textLines(kept.data)
  const cards: ChoiceCard[] = [
    {
      value: keeper,
      title: words.keepFile,
      chip: <BranchChip side={keeper} names={names} short={true} />,
      detail: words.keepFileDetail(
        <span className="font-mono">{names.target}</span>,
        names.short[keeper],
      ),
      preview: <Preview lines={keptLines} />,
    },
    {
      value: deleter,
      title: words.deleteFile,
      chip: <BranchChip side={deleter} names={names} short={true} />,
      detail: words.deleteFileDetail(names.short[deleter], names.short[keeper]),
    },
  ]
  const mark = () => {
    if (choice === null) return
    save.run({ kind: choice === 'source' ? 'pickSource' : 'pickTarget' })
  }
  useMarkShortcut(mark)
  return (
    <FileCard
      conflict={conflict}
      names={names}
      save={save}
      blockedReason={choice === null ? words.chooseOne : null}
      onMarkResolved={mark}
      footer={{ ...footer, regionKeys: false }}
    >
      <ChoiceCards label={words.keepOrDelete} cards={cards} value={choice} onChange={setChoice} />
    </FileCard>
  )
}

type RenameKeep = 'source' | 'target' | 'both'

/**
 * Each branch renamed the file differently and both kept its content: the target gets one of
 * the two names, or both files. A path change can break what refers to the file, so it says so.
 */
function RenameFile({
  conflict,
  scope,
  names,
  save,
  footer,
}: {
  conflict: RenameConflict
  scope: FilesScope
  names: BranchNames
  save: SaveControl
  footer: FooterProps
}) {
  const t = useT()
  const words = t.conflicts.file
  const [choice, setChoice] = useState<RenameKeep | null>(null)
  const [content] = useBlobs(scope, [conflict.blob])
  const lines = textLines(content.data)
  const target = <span className="font-mono">{names.target}</span>
  const mono = (path: string) => <span className="font-mono text-fg">{path}</span>
  const cards: ChoiceCard<RenameKeep>[] = [
    {
      value: 'source',
      title: words.keepName(fileName(conflict.sourceNewPath).name),
      chip: <BranchChip side="source" names={names} short={true} />,
      detail: words.keepNameDetail(target, mono(conflict.sourceNewPath), names.short.source),
    },
    {
      value: 'target',
      title: words.keepName(fileName(conflict.targetNewPath).name),
      chip: <BranchChip side="target" names={names} short={true} />,
      detail: words.keepNameDetail(target, mono(conflict.targetNewPath), names.short.target),
    },
    {
      value: 'both',
      title: words.keepBoth,
      chip: null,
      detail: words.keepBothDetail(target),
    },
  ]
  const mark = () => {
    if (choice === null) return
    save.run({ kind: 'rename', keep: choice })
  }
  useMarkShortcut(mark)
  return (
    <FileCard
      conflict={conflict}
      names={names}
      save={save}
      blockedReason={choice === null ? words.chooseOne : null}
      onMarkResolved={mark}
      footer={{ ...footer, regionKeys: false }}
    >
      <ChoiceCards label={words.whichName} cards={cards} value={choice} onChange={setChoice} />
      <div className="space-y-1 px-3.5 pb-3.5" data-testid="rename-note">
        <p className="text-xs text-muted">{words.renameWarning}</p>
        <Preview lines={lines} />
      </div>
    </FileCard>
  )
}

/** The command that regenerates a lockfile, by file name (lowercase). */
const REGENERATE: Readonly<Record<string, string>> = {
  'package-lock.json': 'npm install',
  'npm-shrinkwrap.json': 'npm install',
  'yarn.lock': 'yarn install',
  'pnpm-lock.yaml': 'pnpm install',
  'bun.lock': 'bun install',
  'bun.lockb': 'bun install',
  'gemfile.lock': 'bundle install',
  'composer.lock': 'composer update --lock',
  'packages.lock.json': 'dotnet restore --force-evaluate',
}

/**
 * A lockfile or another generated file: its conflicts are not worth deciding one by one. The
 * real fix is regenerating it on the source branch (a resolution here never changes that
 * branch); taking one side's file as it is stays possible, and so does the region editor.
 */
function GeneratedFile({
  conflict,
  names,
  save,
  footer,
  onPerConflict,
}: {
  conflict: ContentConflict
  names: BranchNames
  save: SaveControl
  footer: FooterProps
  onPerConflict(): void
}) {
  const words = useT().conflicts.file
  const [choice, setChoice] = useState<Side | null>(null)
  const name = fileName(conflict.path).name
  const command = REGENERATE[name.toLowerCase()]
  const mono = (text: string) => <span className="font-mono text-fg">{text}</span>
  const cards: ChoiceCard[] = [
    {
      value: 'source',
      title: words.takeFile(names.short.source),
      chip: <BranchChip side="source" names={names} short={true} />,
      detail: words.keepSourceDetail(names.short.target),
    },
    {
      value: 'target',
      title: words.takeFile(names.short.target),
      chip: <BranchChip side="target" names={names} short={true} />,
      detail: words.keepTargetDetail(names.short.source),
    },
  ]
  const mark = () => {
    if (choice === null) return
    save.run(choice === 'source' ? { kind: 'takeSource' } : { kind: 'takeTarget' })
  }
  useMarkShortcut(mark)
  return (
    <FileCard
      conflict={conflict}
      names={names}
      save={save}
      blockedReason={choice === null ? words.chooseOne : null}
      onMarkResolved={mark}
      footer={{ ...footer, regionKeys: false }}
      tools={
        <button
          type="button"
          onClick={onPerConflict}
          className={GHOST_BUTTON}
          data-testid="generated-per-conflict"
        >
          {words.perConflict}
        </button>
      }
    >
      <div data-testid="generated-file">
        <div className="space-y-1.5 px-3.5 pt-3 text-[13px]">
          <p className="text-fg">{words.generated(mono(name))}</p>
          <p className="text-fg">
            {command === undefined
              ? words.regenerateAny(mono(names.target), mono(names.source))
              : words.regenerate(mono(command), mono(names.target), mono(names.source))}
          </p>
          <p className="pt-2 text-muted">{words.keepOne}</p>
        </div>
        <ChoiceCards label={words.whichVersion} cards={cards} value={choice} onChange={setChoice} />
        <p className="px-3.5 pb-3.5 text-xs text-muted">{words.afterKeep(mono(names.target))}</p>
      </div>
    </FileCard>
  )
}

/** A content conflict that cannot be edited here: take one side's whole file. */
function SideChoiceFile({
  conflict,
  names,
  save,
  footer,
  reason,
  sizes,
}: {
  conflict: ContentConflict
  names: BranchNames
  save: SaveControl
  footer: FooterProps
  reason: string
  sizes: Record<Side, number | null>
}) {
  const words = useT().conflicts.file
  const locale = useLocale()
  const [choice, setChoice] = useState<Side | null>(null)
  const cards: ChoiceCard[] = (['source', 'target'] as const).map((side) => ({
    value: side,
    title: words.takeFile(names.short[side]),
    chip: <BranchChip side={side} names={names} short={true} />,
    detail: formatSize(sizes[side], locale),
  }))
  const mark = () => {
    if (choice === null) return
    const resolution: ConflictResolution =
      choice === 'source' ? { kind: 'takeSource' } : { kind: 'takeTarget' }
    save.run(resolution)
  }
  useMarkShortcut(mark)
  return (
    <FileCard
      conflict={conflict}
      names={names}
      save={save}
      blockedReason={choice === null ? words.chooseOne : null}
      onMarkResolved={mark}
      footer={{ ...footer, regionKeys: false }}
    >
      <p className="px-3.5 pt-3 text-xs text-muted">{reason}</p>
      <ChoiceCards label={words.whichVersion} cards={cards} value={choice} onChange={setChoice} />
    </FileCard>
  )
}

function useMarkShortcut(mark: () => void) {
  const [latest] = useState(() => ({ current: mark }))
  latest.current = mark
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.altKey) {
        event.preventDefault()
        latest.current()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [latest])
}

function ResolvedFile({
  conflict,
  names,
  footer,
  onChange,
}: {
  conflict: Conflict
  names: BranchNames
  footer: FooterProps
  onChange(): void
}) {
  const t = useT()
  const how = resolutionText(conflict, names)
  const who = conflict.resolvedBy?.displayName
  const when = ago(conflict.resolvedDate)
  return (
    <FileCard
      conflict={conflict}
      names={names}
      save={{ busy: false, problem: null, run: () => {} }}
      blockedReason={null}
      onMarkResolved={() => {}}
      showMark={false}
      footer={{ ...footer, regionKeys: false }}
      tools={
        <button type="button" onClick={onChange} className={`${SECONDARY_BUTTON} h-7 px-2.5`}>
          {t.conflicts.file.change}
        </button>
      }
    >
      <p
        className="flex flex-wrap items-center gap-2 px-3.5 py-3 text-[13px]"
        data-testid="resolved-file"
      >
        <CheckIcon className="size-4 text-added" />
        <span className="font-medium text-fg">{how ?? t.conflicts.resolution.resolved}</span>
        {(who !== undefined || when.length > 0) && (
          <span className="text-muted">
            {who === undefined ? '' : t.conflicts.resolution.by(who)}
            {who !== undefined && when.length > 0 ? ' · ' : ''}
            {when}
          </span>
        )}
      </p>
    </FileCard>
  )
}
