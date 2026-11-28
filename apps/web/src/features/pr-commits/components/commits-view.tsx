// The pull request's commits, newest first as Azure DevOps lists them, a page at a time:
// in the Overview's Commits section and in the review sidebar. Each opens its own
// read-only diff.
import type { CommitRef } from '@azdiffs/azure-devops'
import { type ReactNode, useMemo, useState } from 'react'
import { SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'
import { absoluteTime, relativeTime, shortRelativeTime } from '../../../lib/relative-time.ts'
import type { FilesScope } from '../../pr-files/queries.ts'
import { LoadingLines, SectionError } from '../../pr-overview/components/parts.tsx'
import { PullRequestLink } from '../../pull-request/links.tsx'
import type { PullRequestLocation } from '../../pull-request/queries.ts'
import { commitSubject, shortHash, useCommits } from '../queries.ts'

export function CommitList({
  location,
  shortForm,
  scope,
  variant = 'page',
  currentCommit = null,
}: {
  location: PullRequestLocation
  shortForm: boolean
  scope: FilesScope
  /** `sidebar`: dense rows for the review sidebar. */
  variant?: 'page' | 'sidebar'
  currentCommit?: string | null
}) {
  const words = useT().commits.list
  const commits = useCommits(scope)
  const list = useMemo(
    () => commits.data?.pages.flatMap((page) => page.commits) ?? [],
    [commits.data],
  )
  const sidebar = variant === 'sidebar'

  let body: ReactNode
  if (commits.isPending) {
    body = <LoadingLines label={words.loading} lines={4} />
  } else if (commits.data === undefined) {
    body = (
      <SectionError
        what={words.loadError}
        error={commits.error}
        onRetry={() => void commits.refetch()}
      />
    )
  } else if (list.length === 0) {
    body = <p className="text-[13px] text-muted">{words.empty}</p>
  } else {
    body = (
      <>
        <ol
          aria-label={words.label}
          className={
            sidebar
              ? 'space-y-px'
              : 'overflow-hidden rounded-[10px] border border-border bg-surface'
          }
          data-testid="commit-list"
        >
          {list.map((commit) =>
            sidebar ? (
              <SidebarCommitRow
                key={commit.commitId}
                commit={commit}
                location={location}
                shortForm={shortForm}
                current={commit.commitId === currentCommit}
              />
            ) : (
              <CommitRow
                key={commit.commitId}
                commit={commit}
                location={location}
                shortForm={shortForm}
              />
            ),
          )}
        </ol>
        {commits.isFetchNextPageError && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {words.nextPageError(commits.error?.message ?? '')}
          </p>
        )}
        {commits.hasNextPage && (
          <button
            type="button"
            onClick={() => void commits.fetchNextPage()}
            disabled={commits.isFetchingNextPage}
            className={`${SECONDARY_BUTTON} mt-3 ${sidebar ? 'mx-2 h-7 text-xs' : ''}`}
            data-testid="load-more-commits"
          >
            {commits.isFetchingNextPage ? words.loadingMore : words.loadMore}
          </button>
        )}
      </>
    )
  }

  return (
    <section aria-label={words.label} data-testid="commits" className={sidebar ? 'px-2' : ''}>
      {body}
    </section>
  )
}

function CommitRow({
  commit,
  location,
  shortForm,
}: {
  commit: CommitRef
  location: PullRequestLocation
  shortForm: boolean
}) {
  const words = useT().commits.list
  const subject = commitSubject(commit.comment)
  const who = commit.author ?? commit.committer
  const when = who?.date ?? null
  return (
    <li
      className="flex min-w-0 items-center gap-3 border-t border-border px-3.5 py-2.5 first:border-t-0"
      data-testid="commit"
    >
      <div className="min-w-0 flex-1">
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'commit', commitId: commit.commitId }}
          className="block truncate text-[14px] font-medium text-fg hover:underline"
        >
          {subject.length > 0 ? subject : words.noMessage}
        </PullRequestLink>
        <p className="mt-0.5 truncate text-xs text-muted">
          {who?.name ?? words.unknownAuthor}
          {when !== null && (
            <>
              {' · '}
              <time dateTime={when} title={absoluteTime(when)}>
                {relativeTime(when)}
              </time>
            </>
          )}
        </p>
      </div>
      <CopyHash commitId={commit.commitId} />
    </li>
  )
}

function SidebarCommitRow({
  commit,
  location,
  shortForm,
  current,
}: {
  commit: CommitRef
  location: PullRequestLocation
  shortForm: boolean
  current: boolean
}) {
  const words = useT().commits.list
  const subject = commitSubject(commit.comment)
  const who = commit.author ?? commit.committer
  const when = who?.date ?? null
  return (
    <li data-testid="commit">
      <PullRequestLink
        location={location}
        shortForm={shortForm}
        page={{ tab: 'commit', commitId: commit.commitId }}
        current={current}
        title={subject}
        className="block rounded-[7px] px-2 py-1.5 hover:bg-hover aria-[current=page]:bg-[var(--azd-selected)]"
      >
        <span className="block truncate text-[13px] text-fg">
          {subject.length > 0 ? subject : words.noMessage}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="font-mono">{shortHash(commit.commitId)}</span>
          <span className="min-w-0 truncate">· {who?.name ?? words.unknownAuthor}</span>
          {when !== null && (
            <time className="ml-auto shrink-0" dateTime={when} title={absoluteTime(when)}>
              {shortRelativeTime(when)}
            </time>
          )}
        </span>
      </PullRequestLink>
    </li>
  )
}

export function CopyHash({ commitId }: { commitId: string }) {
  const words = useT().commits.copyHash
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title={words.title}
      aria-label={words.label(shortHash(commitId))}
      onClick={() => {
        void navigator.clipboard.writeText(commitId).then(
          () => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1200)
          },
          () => setCopied(false),
        )
      }}
      className="inline-flex h-6 shrink-0 items-center rounded-md border border-border bg-raised px-1.5 font-mono text-xs text-fg hover:border-border-strong"
      data-testid="commit-hash"
    >
      {copied ? words.copied : shortHash(commitId)}
    </button>
  )
}
