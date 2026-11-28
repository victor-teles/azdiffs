// The Summary card's state: the installed tools, the chosen one (remembered), the cached
// summary of the latest update, and a run started by a click: collect the diff, send it,
// cancel. Nothing loads file contents until the click.
import type { Iteration, PullRequest } from '@azdiffs/azure-devops'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale } from '../../i18n/index.ts'
import type { ChangeSet } from '../pr-files/change-set.ts'
import type { FilesScope } from '../pr-files/queries.ts'
import { fetchContent } from '../pr-files/use-file-contents.ts'
import {
  type AiTool,
  type AiToolId,
  generateSummary,
  listAiTools,
  lookupSummary,
  type Summary,
  SummaryError,
  type SummaryErrorKind,
  type SummaryTarget,
} from './api.ts'
import { collectPatch } from './collect.ts'

export const summaryKeys = {
  tools: ['ai', 'tools'] as const,
  summary: (target: SummaryTarget) =>
    [
      'ai',
      'summary',
      target.tool,
      target.pullRequest.organization.toLowerCase(),
      target.pullRequest.project,
      target.pullRequest.repository,
      target.pullRequest.pullRequestId,
      target.iterationId,
      target.sourceCommit,
      target.language,
    ] as const,
}

/** The installed tools: fetched once per page load; an empty list hides the card. */
export function useAiTools() {
  return useQuery({
    queryKey: summaryKeys.tools,
    queryFn: listAiTools,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
}

const TOOL_STORAGE_KEY = 'azdiffs.summaryTool'

function rememberedTool(): string | null {
  try {
    return window.localStorage.getItem(TOOL_STORAGE_KEY)
  } catch {
    return null
  }
}

function rememberTool(id: AiToolId): void {
  try {
    window.localStorage.setItem(TOOL_STORAGE_KEY, id)
  } catch {
    // Storage disabled: the first tool is chosen next time.
  }
}

export type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; startedAt: number }
  | { kind: 'error'; error: SummaryErrorKind }

export interface SummaryController {
  tool: AiTool
  chooseTool(id: AiToolId): void
  /** This update's summary, or an earlier update's (see `stale`), or null. */
  summary: Summary | null
  /** The summary describes an earlier update than the latest. */
  stale: boolean
  run: RunState
  /** False until the latest update's file list is known. */
  ready: boolean
  start(options: { regenerate: boolean }): void
  cancel(): void
}

export function useSummary({
  tools,
  pullRequest,
  scope,
  latest,
  changeSet,
}: {
  tools: readonly AiTool[]
  pullRequest: PullRequest
  scope: FilesScope
  /** The latest update, with its head commit. */
  latest: Iteration & { sourceCommit: string }
  changeSet: ChangeSet | undefined
}): SummaryController {
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState<string | null>(rememberedTool)
  const tool = tools.find((candidate) => candidate.id === chosen) ?? (tools[0] as AiTool)
  const [run, setRun] = useState<RunState>({ kind: 'idle' })
  const controller = useRef<AbortController | null>(null)
  const language = useLocale()

  const target = useMemo<SummaryTarget>(
    () => ({
      tool: tool.id,
      pullRequest: {
        organization: scope.organization,
        project: pullRequest.repository.projectName,
        repository: pullRequest.repository.name,
        pullRequestId: pullRequest.pullRequestId,
      },
      iterationId: latest.id,
      sourceCommit: latest.sourceCommit,
      language,
    }),
    [tool.id, scope.organization, pullRequest, latest.id, latest.sourceCommit, language],
  )

  // A summary made earlier during this server's lifetime shows at once, without a run.
  const cached = useQuery({
    queryKey: summaryKeys.summary(target),
    queryFn: () => lookupSummary(target),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  })
  const summary = cached.data ?? null

  useEffect(() => () => controller.current?.abort(), [])

  const start = useCallback(
    ({ regenerate }: { regenerate: boolean }) => {
      if (changeSet === undefined) return
      controller.current?.abort()
      const current = new AbortController()
      controller.current = current
      setRun({ kind: 'running', startedAt: Date.now() })
      void (async () => {
        try {
          const collected = await collectPatch({
            changeSet,
            load: (key, source) => fetchContent(queryClient, scope, key, source),
            signal: current.signal,
          })
          if (collected.files.included === 0) throw new SummaryError('nothing-to-summarize')
          const result = await generateSummary(
            target,
            {
              title: pullRequest.title,
              description: pullRequest.description,
              targetBranch: pullRequest.targetBranch,
              sourceBranch: pullRequest.sourceBranch,
              patch: collected.patch,
              includedFiles: collected.files.included,
              skipped: collected.skipped,
            },
            { regenerate, signal: current.signal },
          )
          if (current.signal.aborted) return
          queryClient.setQueryData(summaryKeys.summary(target), result)
          setRun({ kind: 'idle' })
        } catch (error) {
          if (current.signal.aborted) return
          setRun({ kind: 'error', error: error instanceof SummaryError ? error.kind : 'failed' })
        }
      })()
    },
    [changeSet, queryClient, scope, target, pullRequest],
  )

  const cancel = useCallback(() => {
    // The aborted request closes the connection; the server then stops the tool.
    controller.current?.abort()
    controller.current = null
    setRun({ kind: 'idle' })
  }, [])

  const chooseTool = useCallback((id: AiToolId) => {
    rememberTool(id)
    setChosen(id)
    setRun({ kind: 'idle' })
  }, [])

  return {
    tool,
    chooseTool,
    summary,
    stale: summary !== null && summary.iterationId !== latest.id,
    run,
    ready: changeSet !== undefined,
    start,
    cancel,
  }
}
