import {
  ClosedPullRequestIcon,
  DraftPullRequestIcon,
  MergedIcon,
  PullRequestIcon,
} from '../../components/ui/icons.tsx'

/** The pull request's state as an icon (always next to, or labelled with, the state word). */
export function StatusGlyph({
  status,
  className = 'size-4',
}: {
  status: 'active' | 'draft' | 'completed' | 'abandoned'
  className?: string
}) {
  switch (status) {
    case 'draft':
      return <DraftPullRequestIcon className={className} />
    case 'completed':
      return <MergedIcon className={className} />
    case 'abandoned':
      return <ClosedPullRequestIcon className={className} />
    default:
      return <PullRequestIcon className={className} />
  }
}
