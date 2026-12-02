// A menu button's menu and a disclosure popover, both anchored under their trigger.
// Menus: arrow keys, Home/End, Esc returns focus to the trigger, Tab or an outside press
// closes. Popovers: Esc or an outside press closes, focus goes to the first control.
//
// Both open in the top layer (the `popover` attribute), placed next to their trigger with
// fixed coordinates: a trigger inside a clipped container (a diff file card) or under a
// later sibling would otherwise cut the menu off. They stay where they are in the DOM, so
// focus order and React events are unchanged.
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { CheckIcon } from './icons.tsx'

export type MenuEntry =
  | {
      kind?: 'item'
      label: ReactNode
      onSelect(): void
      disabled?: boolean
      danger?: boolean
      icon?: ReactNode
      testId?: string
      /** Shown right-aligned and muted (a shortcut or a short note). */
      hint?: string
    }
  | {
      kind: 'radio'
      label: ReactNode
      checked: boolean
      onSelect(): void
      disabled?: boolean
      testId?: string
    }
  | { kind: 'separator' }
  | { kind: 'heading'; label: string }

function menuItems(menu: HTMLElement | null): HTMLElement[] {
  return Array.from(menu?.querySelectorAll<HTMLElement>('[data-menu-item]') ?? [])
}

/** Closes on a press outside both elements. */
function useOutsidePress(
  open: boolean,
  refs: readonly RefObject<HTMLElement | null>[],
  onOutside: () => void,
): void {
  const callback = useRef(onOutside)
  callback.current = onOutside
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (refs.some((ref) => ref.current?.contains(target))) return
      callback.current()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, refs])
}

const GAP = 6

/**
 * Shows `layer` in the top layer while `open` and keeps it beside `anchor`: under it
 * (above for `side: 'top'`), flipped when the other side has more room, and aligned to
 * the anchor's start or end edge. Follows the anchor through scrolling and resizing.
 */
function useAnchoredLayer(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  layer: RefObject<HTMLElement | null>,
  { side, align }: { side: 'top' | 'bottom'; align: 'start' | 'end' },
): void {
  useLayoutEffect(() => {
    const element = layer.current
    if (!open || element === null) return
    if (typeof element.showPopover === 'function' && !element.matches(':popover-open')) {
      element.showPopover()
    }
    const place = () => {
      const trigger = anchor.current
      if (trigger === null) return
      const rect = trigger.getBoundingClientRect()
      const height = element.offsetHeight
      const width = element.offsetWidth
      const viewportHeight = document.documentElement.clientHeight
      const viewportWidth = document.documentElement.clientWidth
      const below = viewportHeight - rect.bottom - GAP
      const above = rect.top - GAP
      const top =
        side === 'bottom'
          ? height > below && above > below
            ? rect.top - GAP - height
            : rect.bottom + GAP
          : height > above && below > above
            ? rect.bottom + GAP
            : rect.top - GAP - height
      const left = align === 'end' ? rect.right - width : rect.left
      element.style.top = `${Math.max(GAP, top)}px`
      element.style.left = `${Math.min(Math.max(GAP, left), viewportWidth - width - GAP)}px`
    }
    place()
    window.addEventListener('scroll', place, { capture: true, passive: true })
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, { capture: true })
      window.removeEventListener('resize', place)
    }
  }, [open, anchor, layer, side, align])
}

/** Top-layer placement: fixed, positioned by `useAnchoredLayer`, without the UA popover box. */
const LAYER = 'fixed inset-auto m-0 overflow-visible text-fg'

const ITEM =
  'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] text-fg outline-none hover:bg-hover focus:bg-hover focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:text-muted aria-disabled:hover:bg-transparent'

export const MENU_SURFACE =
  'z-50 min-w-48 rounded-[10px] border border-border bg-surface p-1 shadow-[var(--azd-shadow)]'

/**
 * A menu button. `trigger` receives the props to spread on the button that opens it.
 */
export function MenuButton({
  label,
  entries,
  align = 'end',
  side = 'bottom',
  trigger,
  onOpenChange,
}: {
  /** The menu's accessible name. */
  label: string
  entries: readonly MenuEntry[]
  align?: 'start' | 'end'
  /** `top` opens the menu above its trigger (a trigger at the bottom of the screen). */
  side?: 'top' | 'bottom'
  trigger(props: {
    ref: RefObject<HTMLButtonElement | null>
    'aria-haspopup': 'menu'
    'aria-expanded': boolean
    'aria-controls': string | undefined
    onClick(): void
    onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void
  }): ReactNode
  onOpenChange?(open: boolean): void
}) {
  const [open, setOpenState] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const id = useId()
  const setOpen = (value: boolean) => {
    setOpenState(value)
    onOpenChange?.(value)
  }
  useOutsidePress(open, [triggerRef, menuRef], () => setOpen(false))
  useAnchoredLayer(open, triggerRef, menuRef, { side, align })

  const items = () => menuItems(menuRef.current)

  useEffect(() => {
    if (!open) return
    const list = menuItems(menuRef.current)
    const checked = list.find((item) => item.getAttribute('aria-checked') === 'true')
    const first = list.find((item) => item.getAttribute('aria-disabled') !== 'true')
    ;(checked ?? first ?? list[0])?.focus()
  }, [open])

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = items()
    const index = list.indexOf(document.activeElement as HTMLElement)
    let next: number | null = null
    if (event.key === 'ArrowDown') next = (index + 1) % list.length
    else if (event.key === 'ArrowUp') next = (index - 1 + list.length) % list.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = list.length - 1
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    } else if (event.key === 'Tab') {
      close(false)
      return
    }
    if (next !== null) {
      event.preventDefault()
      list[next]?.focus()
    }
  }

  return (
    <div className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
        onClick: () => setOpen(!open),
        onKeyDown: (event) => {
          if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !open) {
            event.preventDefault()
            setOpen(true)
          }
        },
      })}
      {open && (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          popover="manual"
          onKeyDown={onMenuKeyDown}
          className={`${LAYER} ${MENU_SURFACE}`}
        >
          {entries.map((entry, index) => {
            const key = `${index}`
            if (entry.kind === 'separator') {
              return <hr key={key} className="my-1 border-border" />
            }
            if (entry.kind === 'heading') {
              return (
                <p key={key} className="px-2 pt-1.5 pb-1 text-xs text-muted" aria-hidden="true">
                  {entry.label}
                </p>
              )
            }
            const disabled = entry.disabled === true
            const select = () => {
              if (disabled) return
              close(true)
              entry.onSelect()
            }
            if (entry.kind === 'radio') {
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={entry.checked}
                  aria-disabled={disabled}
                  tabIndex={-1}
                  data-menu-item=""
                  onClick={select}
                  className={ITEM}
                  {...(entry.testId === undefined ? {} : { 'data-testid': entry.testId })}
                >
                  <span className="flex w-4 justify-center text-fg">
                    {entry.checked && <CheckIcon className="size-3.5" />}
                  </span>
                  {entry.label}
                </button>
              )
            }
            return (
              <button
                key={key}
                type="button"
                role="menuitem"
                aria-disabled={disabled}
                tabIndex={-1}
                data-menu-item=""
                onClick={select}
                className={`${ITEM} ${entry.danger === true ? 'text-danger' : ''}`}
                {...(entry.testId === undefined ? {} : { 'data-testid': entry.testId })}
              >
                {entry.icon !== undefined && (
                  <span className="flex w-4 justify-center text-muted">{entry.icon}</span>
                )}
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.hint !== undefined && (
                  <span className="text-xs text-muted">{entry.hint}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/**
 * A disclosure popover (non-modal dialog) under its trigger: for small forms such as the
 * diff's view options.
 */
export function Popover({
  label,
  trigger,
  children,
  align = 'end',
  testId,
}: {
  label: string
  trigger(props: {
    ref: RefObject<HTMLButtonElement | null>
    'aria-expanded': boolean
    'aria-controls': string | undefined
    'aria-haspopup': 'dialog'
    onClick(): void
  }): ReactNode
  /** A function gets `close` (focus returns to the trigger), for a choice that ends the popover. */
  children: ReactNode | ((close: () => void) => ReactNode)
  align?: 'start' | 'end'
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const id = useId()
  useOutsidePress(open, [triggerRef, panelRef], () => setOpen(false))
  useAnchoredLayer(open, triggerRef, panelRef, { side: 'bottom', align })
  useEffect(() => {
    if (!open) return
    const focusable = panelRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), button:not([disabled])[tabindex="0"], button:not([disabled]):not([tabindex])',
    )
    focusable?.focus()
  }, [open])
  return (
    <div className="relative inline-flex">
      {trigger({
        ref: triggerRef,
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
        'aria-haspopup': 'dialog',
        onClick: () => setOpen((value) => !value),
      })}
      {open && (
        <div
          ref={panelRef}
          id={id}
          role="dialog"
          aria-label={label}
          popover="manual"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setOpen(false)
              triggerRef.current?.focus()
            }
          }}
          className={`${LAYER} z-50 w-72 rounded-[10px] border border-border bg-surface p-3 shadow-[var(--azd-shadow)]`}
          {...(testId === undefined ? {} : { 'data-testid': testId })}
        >
          {typeof children === 'function'
            ? children(() => {
                setOpen(false)
                triggerRef.current?.focus()
              })
            : children}
        </div>
      )}
    </div>
  )
}
