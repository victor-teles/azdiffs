// One commit of the pull request against its first parent, in the Files tab's diff
// surface with every write control turned off.
import type { PullRequest } from '@azdiffs/azure-devops'
import { useMemo } from 'react'
import { RoutePending } from '../../../app/route-error.tsx'
import { GHOST_BUTTON, SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { CommitIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { FilesWorkspace } from '../../pr-files/components/files-view.tsx'
import type { FilesScope } from '../../pr-files/queries.ts'
import { PullRequestLink } from '../../pull-request/links.tsx'
import { type PullRequestLocation, usePullRequest } from '../../pull-request/queries.ts'
import { type CommitDiff, commitSubject, shortHash, useCommitDiff } from '../queries.ts'
import { CopyHash } from './commits-view.tsx'

export function CommitDiffView({
  location,
  commitId,
  shortForm,
}: {
  location: PullRequestLocation
  commitId: string
  shortForm: boolean
}) {
  const pullRequest = usePullRequest(location)
  if (pullRequest.data === undefined) return <RoutePending />
  return (
    <CommitDiffBody
      key={commitId}
      location={location}
      commitId={commitId}
      shortForm={shortForm}
      pullRequest={pullRequest.data}
    />
  )
}

function CommitDiffBody({
  location,
  commitId,
  shortForm,
  pullRequest,
}: {
  location: PullRequestLocation
  commitId: string
  shortForm: boolean
  pullRequest: PullRequest
}) {
  const scope = useMemo<FilesScope>(
    () => ({
      organization: location.organization,
      project: location.project,
      repositoryId: pullRequest.repository.id,
      pullRequestId: location.pullRequestId,
    }),
    [location.organization, location.project, location.pullRequestId, pullRequest.repository.id],
  )
  const diff = useCommitDiff(scope, commitId)
  return (
    <FilesWorkspace
      location={location}
      pullRequest={pullRequest}
      source={{
        kind: 'commit',
        commitId,
        changeSet: diff.data?.changeSet,
        error: diff.error,
        retry: () => void diff.refetch(),
        banner: (
          <CommitBanner
            commitId={commitId}
            diff={diff.data}
            location={location}
            shortForm={shortForm}
          />
        ),
      }}
    />
  )
}

function CommitBanner({
  commitId,
  diff,
  location,
  shortForm,
}: {
  commitId: string
  diff: CommitDiff | undefined
  location: PullRequestLocation
  shortForm: boolean
}) {
  const words = useT().commits.banner
  const subject = diff === undefined ? '' : commitSubject(diff.commit.comment)
  const parent = diff?.commit.parents[0]
  return (
    <div
      role="note"
      aria-label={words.label}
      className="mx-5 mt-4 flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-[10px] border border-border bg-surface px-3.5 py-2 text-[13px]"
      data-testid="commit-banner"
    >
      <span className="flex min-w-0 items-center gap-2">
        <CommitIcon className="size-4 text-muted" />
        <span className="text-muted">{words.commit}</span>
        <CopyHash commitId={commitId} />
        <span className="min-w-0 truncate font-medium text-fg" title={subject}>
          {subject}
        </span>
      </span>
      <span className="text-xs text-muted">
        {diff === undefined
          ? words.loading
          : parent === undefined
            ? words.root
            : words.compared(shortHash(parent))}
      </span>
      <span className="ml-auto flex items-center gap-1">
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'commits' }}
          className={GHOST_BUTTON}
        >
          {words.allCommits}
        </PullRequestLink>
        <PullRequestLink
          location={location}
          shortForm={shortForm}
          page={{ tab: 'files' }}
          className={SECONDARY_BUTTON.replace('h-8', 'h-7')}
          testId="back-to-all-changes"
        >
          {words.backToAllChanges}
        </PullRequestLink>
      </span>
    </div>
  )
}
