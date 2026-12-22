// The reviewer's vote in the pull request header: "Approve" plus a menu with the other
// votes. The header updates at once and rolls back if Azure DevOps refuses.
import { type PullRequest, VOTES, type Vote } from '@azdiffs/azure-devops'
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { CheckIcon, ChevronDownIcon } from '../../../components/ui/icons.tsx'
import { MENU_SURFACE } from '../../../components/ui/menu.tsx'
import { useT } from '../../../i18n/index.ts'
import type { PullRequestLocation } from '../../pull-request/queries.ts'
import { useVote } from '../use-vote.ts'
import { voteOption, voteOptions } from '../votes.ts'

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] text-fg outline-none hover:bg-hover focus:bg-hover aria-disabled:cursor-not-allowed aria-disabled:text-muted'

const SEGMENT =
  'flex h-8 items-center border border-border bg-raised px-2.5 text-[13px] font-medium text-fg hover:border-border-strong hover:bg-hover focus-visible:z-10 disabled:cursor-not-allowed disabled:opacity-50'

export function VoteControl({
  location,
  pullRequest,
}: {
  location: PullRequestLocation
  pullRequest: PullRequest
}) {
  const t = useT()
  const { current, ready, busy, problem, cast: castVote } = useVote(location, pullRequest)
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const menuId = useId()

  const currentOption = voteOption(current)
  /** The votes the menu offers as a choice; "Reset feedback" follows them. */
  const choices = voteOptions().filter((option) => option.vote !== VOTES.none)
  // Buttons stay focusable while a vote is in flight (focus returns to the menu button);
  // a second vote waits until the first one settled.
  const disabled = !ready

  const cast = (vote: Vote) => {
    setOpen(false)
    trigger.current?.focus()
    castVote(vote)
  }

  // The menu: focus the current vote (or the first item), close on outside press.
  useEffect(() => {
    if (!open) return
    const index = Math.max(
      0,
      voteOptions()
        .filter((option) => option.vote !== VOTES.none)
        .findIndex((option) => option.vote === current),
    )
    items.current[index]?.focus()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, current])

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = items.current.filter((item): item is HTMLButtonElement => item !== null)
    const index = list.indexOf(document.activeElement as HTMLButtonElement)
    let next: number | null = null
    if (event.key === 'ArrowDown') next = (index + 1) % list.length
    else if (event.key === 'ArrowUp') next = (index - 1 + list.length) % list.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = list.length - 1
    else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      trigger.current?.focus()
      return
    } else if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (next !== null) {
      event.preventDefault()
      list[next]?.focus()
    }
  }

  const approved = current === VOTES.approved
  const showState = current !== VOTES.none && !approved
  return (
    <div className="relative flex items-center gap-2" data-testid="vote-control">
      {problem !== null && (
        <p role="alert" className="max-w-[16rem] truncate text-xs text-danger" title={problem}>
          {problem}
        </p>
      )}
      <div className="flex items-center">
        <button
          type="button"
          className={`${SEGMENT} gap-1.5 rounded-l-[7px] ${approved ? 'text-added' : ''}`}
          aria-pressed={approved}
          aria-disabled={busy}
          disabled={disabled}
          onClick={() => cast(VOTES.approved)}
          data-testid="vote-approve"
        >
          <CheckIcon className="size-3.5" />
          {approved ? t.review.votes.approved.state : t.review.votes.approved.action}
        </button>
        <button
          ref={trigger}
          type="button"
          className={`${SEGMENT} -ml-px gap-1 rounded-r-[7px] px-1.5`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={
            showState && currentOption !== undefined
              ? t.review.voteControl.yourVote(currentOption.state)
              : t.review.voteControl.otherVotes
          }
          disabled={disabled}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && !open) {
              event.preventDefault()
              setOpen(true)
            }
          }}
          data-testid="vote-menu-button"
        >
          {showState && currentOption !== undefined && (
            <span className={currentOption.tone} data-testid="vote-state">
              {currentOption.state}
            </span>
          )}
          <ChevronDownIcon className="size-3.5 text-muted" />
        </button>
      </div>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={t.review.voteControl.menu}
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          className={`absolute top-[calc(100%+6px)] right-0 w-60 ${MENU_SURFACE}`}
        >
          {choices.map((option, index) => (
            <button
              key={option.vote}
              ref={(element) => {
                items.current[index] = element
              }}
              type="button"
              role="menuitemradio"
              aria-checked={option.vote === current}
              tabIndex={-1}
              onClick={() => cast(option.vote)}
              className={MENU_ITEM}
            >
              <span aria-hidden="true" className="flex w-4 justify-center text-fg">
                {option.vote === current && <CheckIcon className="size-3.5" />}
              </span>
              {option.action}
            </button>
          ))}
          <hr className="my-1 border-border" />
          {/* Reset is an action, not one of the votes; with no vote there is nothing to reset. */}
          <button
            ref={(element) => {
              items.current[choices.length] = element
            }}
            type="button"
            role="menuitem"
            aria-disabled={current === VOTES.none}
            tabIndex={-1}
            onClick={() => cast(VOTES.none)}
            className={MENU_ITEM}
          >
            <span aria-hidden="true" className="w-4" />
            {t.review.votes.none.action}
          </button>
        </div>
      )}
    </div>
  )
}
