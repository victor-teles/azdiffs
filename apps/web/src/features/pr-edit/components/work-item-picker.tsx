// "Link a work item" (Plan 020): one popover, three ways to find one in the pull request's
// project. Empty: the ten assigned to you. Digits: that id, from any project. Two or more
// characters: titles containing them. Already linked items cannot be chosen; choosing one
// links it at once and closes the popover. The field drives the list as a combobox.
import { getWorkItems, searchWorkItems, type WorkItemSummary } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useId, useState } from 'react'
import { IconButton, INPUT } from '../../../components/ui/controls.tsx'
import { LinkIcon } from '../../../components/ui/icons.tsx'
import { Popover } from '../../../components/ui/menu.tsx'
import { useT } from '../../../i18n/index.ts'
import { clientFor } from '../../../lib/azure-devops.ts'
import { parseWorkItemQuery, type WorkItemQuery } from '../edit-text.ts'
import { isWorkItemAccessError } from '../write-problems.ts'

/** Typing settles this long before a search is sent: one request, not one per key. */
export const WORK_ITEM_SEARCH_DEBOUNCE_MS = 300
const MINE = 10
const TITLES = 20

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms)
    return () => window.clearTimeout(timer)
  }, [value, ms])
  return settled
}

function useWorkItemSearch(organization: string, project: string, query: WorkItemQuery) {
  return useQuery<WorkItemSummary[]>({
    queryKey: [
      'pr-edit',
      'work-item-search',
      organization.toLowerCase(),
      project,
      query.kind,
      query.kind === 'id' ? query.id : query.kind === 'title' ? query.text : '',
    ],
    enabled: query.kind !== 'hint',
    queryFn: async ({ signal }) => {
      // A refusal says nothing about the sign-in: keep the session (decision 14).
      const client = clientFor(organization, { keepSessionOnUnauthorized: true })
      const ids =
        query.kind === 'id'
          ? [query.id]
          : await searchWorkItems(client, {
              project,
              text: query.kind === 'title' ? query.text : '',
              top: query.kind === 'mine' ? MINE : TITLES,
              signal,
            })
      if (ids.length === 0) return []
      const items = await getWorkItems(client, { ids, signal })
      const byId = new Map(items.map((item) => [item.id, item]))
      // The search's order (most recently changed first); a missing id is left out.
      return ids.flatMap((id) => byId.get(id) ?? [])
    },
    staleTime: 30_000,
    retry: false,
  })
}

export function WorkItemPicker({
  organization,
  project,
  linked,
  onChoose,
}: {
  organization: string
  project: string
  linked: ReadonlySet<number>
  onChoose(id: number): void
}) {
  const words = useT().overview.workItems
  return (
    <Popover
      label={words.link}
      testId="work-item-picker"
      trigger={(props) => (
        <IconButton {...props} label={words.link} size="sm" data-testid="link-work-item">
          <LinkIcon className="size-4" />
        </IconButton>
      )}
    >
      {(close) => (
        <WorkItemSearch
          organization={organization}
          project={project}
          linked={linked}
          onChoose={(id) => {
            close()
            onChoose(id)
          }}
        />
      )}
    </Popover>
  )
}

function WorkItemSearch({
  organization,
  project,
  linked,
  onChoose,
}: {
  organization: string
  project: string
  linked: ReadonlySet<number>
  onChoose(id: number): void
}) {
  const words = useT().overview.workItems
  const [text, setText] = useState('')
  const settled = useDebounced(text, WORK_ITEM_SEARCH_DEBOUNCE_MS)
  const query = parseWorkItemQuery(settled)
  const search = useWorkItemSearch(organization, project, query)
  const options = query.kind === 'hint' ? [] : (search.data ?? [])
  const [active, setActive] = useState(0)
  const id = useId()
  const optionId = (index: number) => `${id}-option-${index}`
  const current = Math.min(active, Math.max(0, options.length - 1))

  // A new list starts at its first item.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the results change.
  useEffect(() => setActive(0), [search.data])

  const choose = (item: WorkItemSummary | undefined) => {
    if (item === undefined || linked.has(item.id)) return
    onChoose(item.id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (options.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + options.length) % options.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // Not a result of an earlier search: the list must match what was typed.
      if (text !== settled || search.isFetching) return
      choose(options[current])
    }
  }

  let status: string | null = null
  if (query.kind === 'hint') status = words.searchHint
  else if (search.isPending) status = words.searching
  else if (search.isError)
    status = isWorkItemAccessError(search.error) ? words.searchNoAccess : words.loadFailed
  else if (options.length === 0) status = words.noResults

  return (
    <div className="space-y-2">
      <input
        type="search"
        role="combobox"
        aria-label={words.searchLabel}
        aria-expanded={options.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={options.length > 0 ? optionId(current) : undefined}
        placeholder={words.searchPlaceholder}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        className={INPUT}
        data-testid="work-item-search"
      />
      {query.kind === 'mine' && options.length > 0 && (
        <p id={`${id}-heading`} className="text-xs font-medium text-muted">
          {words.assignedToYou}
        </p>
      )}
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label={query.kind === 'mine' ? words.assignedToYou : words.results}
        className="azd-scrollbar max-h-72 space-y-0.5 overflow-auto"
      >
        {options.map((item, index) => {
          const isLinked = linked.has(item.id)
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field above handles the keys.
            <div
              key={item.id}
              id={optionId(index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === current}
              aria-disabled={isLinked}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(item)}
              className={`rounded-[7px] px-2 py-1.5 text-[13px] aria-selected:bg-[var(--azd-selected)] ${isLinked ? 'cursor-default opacity-60' : 'cursor-pointer'}`}
              data-testid="work-item-option"
              data-id={item.id}
            >
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 font-mono text-xs text-muted">#{item.id}</span>
                <span className="min-w-0 flex-1 truncate text-fg" title={item.title}>
                  {item.title.length > 0 ? item.title : words.untitled}
                </span>
                {isLinked && <span className="shrink-0 text-xs text-muted">{words.linked}</span>}
              </span>
              <span className="block truncate text-xs text-muted">
                {[item.type, item.state].filter((part) => part.length > 0).join(' · ')}
              </span>
            </div>
          )
        })}
      </div>
      {status !== null && (
        <p role="status" className="text-[13px] text-muted" data-testid="work-item-search-status">
          {status}
        </p>
      )}
    </div>
  )
}
