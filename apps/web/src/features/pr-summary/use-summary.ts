// The Overview's AI state: the installed tools, the chosen one (remembered), the latest
// update's cached summary and review guide, and one run at a time started by a click:
// collect the diff, send it for a summary or a guide, cancel. Nothing loads file contents
// until the click.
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
  generateGuide,
  generateSummary,
  listAiTools,
  lookupSummary,
  type Summary,
  type SummaryContent,
  SummaryError,
  type SummaryErrorKind,
  type SummaryTarget,
} from './api.ts'
import { collectPatch } from './collect.ts'
import { buildGuide, UnusableGuideError } from './guide.ts'
import { type GuideRecord, useGuide } from './guide-store.ts'
import { chooseModel, chooseTool, useChosenModel, useChosenTool } from './tool-choice.ts'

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

/** What a run makes. Each click runs one of them, never both. */
export type Operation = 'summary' | 'guide'

export type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; operation: Operation; startedAt: number }
  | { kind: 'error'; operation: Operation; error: SummaryErrorKind }

export interface SummaryController {
  tool: AiTool
  chooseTool(id: AiToolId): void
  /** The model the next run asks for; null for the tool's default. */
  model: AiTool['models'][number] | null
  /** By id; what was made before stays as it is. */
  chooseModel(id: string | null): void
  /** This update's summary, or an earlier update's (see `stale`), or null. */
  summary: Summary | null
  /** The summary describes an earlier update than the latest. */
  stale: boolean
  /** This update's review guide, or null. An earlier update's never shows. */
  guide: GuideRecord | null
  run: RunState
  /** False until the latest update's file list is known. */
  ready: boolean
  /** A guide is kept per signed-in user: false until they are known too. */
  guideReady: boolean
  /** `regenerate`: ask again although this update has a summary already. */
  start(operation: Operation, options?: { regenerate: boolean }): void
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
  const chosen = useChosenTool()
  const tool = tools.find((candidate) => candidate.id === chosen) ?? (tools[0] as AiTool)
  const model = useChosenModel(tool)
  const modelId = model?.id ?? null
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
  const { key: guideKey, record: guide } = useGuide({ scope, pullRequest, latest, tool: tool.id })

  useEffect(() => () => controller.current?.abort(), [])

  const start = useCallback(
    (operation: Operation, { regenerate } = { regenerate: false }) => {
      if (changeSet === undefined || (operation === 'guide' && guideKey === null)) return
      controller.current?.abort()
      const current = new AbortController()
      controller.current = current
      setRun({ kind: 'running', operation, startedAt: Date.now() })
      void (async () => {
        try {
          const collected = await collectPatch({
            changeSet,
            load: (key, source) => fetchContent(queryClient, scope, key, source),
            surroundings: operation === 'guide',
            signal: current.signal,
          })
          if (collected.files.included === 0) throw new SummaryError('nothing-to-summarize')
          const { title, description, targetBranch, sourceBranch } = pullRequest
          const content: SummaryContent = {
            title,
            description,
            targetBranch,
            sourceBranch,
            patch: collected.patch,
            includedFiles: collected.files.included,
            skipped: collected.skipped,
          }
          if (operation === 'guide') {
            const answer = await generateGuide(target, content, {
              model: modelId,
              signal: current.signal,
            })
            if (current.signal.aborted || guideKey === null) return
            const record: GuideRecord = {
              guide: buildGuide({ text: answer.guide, files: changeSet.files, collected }),
              tool: answer.tool,
              model: answer.model,
              iterationId: answer.iterationId,
              generatedAt: answer.generatedAt,
              title,
              description,
            }
            // Files looks the guide up by the chosen tool: make the one just used the choice.
            chooseTool(tool.id)
            queryClient.setQueryData(guideKey, record)
          } else {
            const result = await generateSummary(target, content, {
              model: modelId,
              regenerate,
              signal: current.signal,
            })
            if (current.signal.aborted) return
            queryClient.setQueryData(summaryKeys.summary(target), result)
          }
          setRun({ kind: 'idle' })
        } catch (error) {
          if (current.signal.aborted) return
          setRun({ kind: 'error', operation, error: errorKind(error) })
        }
      })()
    },
    [changeSet, guideKey, queryClient, scope, target, tool.id, modelId, pullRequest],
  )

  const cancel = useCallback(() => {
    // The aborted request closes the connection; the server then stops the tool.
    controller.current?.abort()
    controller.current = null
    setRun({ kind: 'idle' })
  }, [])

  // The prompt holds the title and the description: an answer about the old ones would be
  // thrown away, so a guide that is being made stops when they change.
  const makingGuide = run.kind === 'running' && run.operation === 'guide'
  const input = `${pullRequest.title}\n${pullRequest.description}`
  const guideInput = useRef(input)
  useEffect(() => {
    if (guideInput.current === input) return
    guideInput.current = input
    if (makingGuide) cancel()
  }, [input, makingGuide, cancel])

  const choose = useCallback(
    (id: AiToolId) => {
      cancel()
      chooseTool(id)
    },
    [cancel],
  )

  return {
    tool,
    chooseTool: choose,
    model,
    chooseModel: (id) => chooseModel(tool.id, id),
    summary,
    stale: summary !== null && summary.iterationId !== latest.id,
    guide,
    run,
    ready: changeSet !== undefined,
    guideReady: changeSet !== undefined && guideKey !== null,
    start,
    cancel,
  }
}

function errorKind(error: unknown): SummaryErrorKind {
  if (error instanceof SummaryError) return error.kind
  return error instanceof UnusableGuideError ? 'unusable-guide' : 'failed'
}
