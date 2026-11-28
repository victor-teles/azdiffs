// The comment editor used for new threads, replies and edits: Markdown with a preview,
// Cmd/Ctrl+Enter to send, Esc to cancel (asking first when there is text). The text is
// saved as a draft on every change, so a reload or a remount keeps it. A toolbar and
// shortcuts insert Markdown (Plan 009); every helper edits the field the way typing does,
// so the browser's undo and redo keep working.
import {
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { type CodeBlockInfo, Markdown } from '../../../components/markdown.tsx'
import { useT } from '../../../i18n/index.ts'
import type { DraftStore } from '../drafts.ts'
import {
  applyMarkdownAction,
  continueList,
  type EditState,
  pasteLink,
  textChange,
} from '../markdown-editing.ts'
import { extractSuggestions, suggestionLines } from '../suggestions.ts'
import { MarkdownToolbar, shortcutAction, type ToolbarAction } from './markdown-toolbar.tsx'
import { SuggestedChange } from './suggested-change.tsx'

export interface ComposerAction {
  label: string
  onSubmit(text: string): void
}

export interface ComposerProps {
  drafts: DraftStore
  draftKey: string
  /** The textarea's accessible name, for example "Comment on line 30". */
  label: string
  placeholder?: string
  /** Starting text when there is no draft (an edit starts from the comment). */
  initialText?: string
  submitLabel: string
  /** A second way to send, for example "Reply & resolve". */
  secondary?: ComposerAction | undefined
  onSubmit(text: string): void
  onCancel(): void
  /** A write for this key is in flight: everything is disabled. */
  busy: boolean
  /** Shown next to the buttons; the text stays. */
  problem?: ReactNode
  autoFocus: boolean
  onFocused?(): void
  /** Where focus goes after a cancel. */
  returnFocus?(): void
  testId?: string
  /**
   * Offer "Suggest change": the current text of the right-side lines this comment is
   * about (pre-filled into the block, and the "before" of the preview).
   */
  suggestion?: { original: readonly string[] } | undefined
}

/** Puts the textarea in `next`'s state through the editing commands, keeping undo history. */
export function applyToTextarea(textarea: HTMLTextAreaElement, next: EditState): void {
  const before = textarea.value
  const change = textChange(before, next.text)
  textarea.focus()
  if (change.start !== change.end || change.insert.length > 0) {
    textarea.setSelectionRange(change.start, change.end)
    let done = false
    try {
      done =
        change.insert.length > 0
          ? document.execCommand('insertText', false, change.insert)
          : document.execCommand('delete', false)
    } catch {
      done = false
    }
    if (!done || textarea.value !== next.text) {
      // No editing commands here: replace the text and tell React (undo may not cover this).
      textarea.setRangeText(next.text, 0, textarea.value.length)
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  textarea.setSelectionRange(next.selectionStart, next.selectionEnd)
}

function editState(textarea: HTMLTextAreaElement): EditState {
  return {
    text: textarea.value,
    selectionStart: textarea.selectionStart,
    selectionEnd: textarea.selectionEnd,
  }
}

const BUTTON =
  'inline-flex h-7 items-center rounded-[7px] border border-border bg-raised px-2.5 text-xs font-medium text-fg hover:border-border-strong hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50'
const PRIMARY =
  'inline-flex h-7 items-center rounded-[7px] bg-primary px-2.5 text-xs font-medium text-primary-fg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
const TAB =
  'h-6 rounded-md px-2 text-xs font-medium text-muted hover:text-fg aria-selected:bg-[var(--azd-selected)] aria-selected:text-fg'

export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')

export function Composer({
  drafts,
  draftKey,
  label,
  placeholder,
  initialText = '',
  submitLabel,
  secondary,
  onSubmit,
  onCancel,
  busy,
  problem,
  autoFocus,
  onFocused,
  returnFocus,
  testId = 'composer',
  suggestion,
}: ComposerProps) {
  const t = useT()
  const words = t.review.composer
  const [text, setText] = useState(() => {
    const draft = drafts.read(draftKey)
    return draft.length > 0 ? draft : initialText
  })
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  const [confirming, setConfirming] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const keepEditing = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!autoFocus) return
    textarea.current?.focus()
    onFocused?.()
  }, [autoFocus, onFocused])

  useEffect(() => {
    if (confirming) keepEditing.current?.focus()
  }, [confirming])

  const change = (value: string) => {
    setText(value)
    // An edit that matches the comment again is not a draft.
    drafts.write(draftKey, value === initialText ? '' : value)
  }

  const empty = text.trim().length === 0
  // The controller refuses a second send while one is in flight for this key.
  const send = (action: (text: string) => void) => {
    if (busy || empty) return
    action(text)
  }

  const discard = () => {
    drafts.clear(draftKey)
    setConfirming(false)
    onCancel()
    returnFocus?.()
  }
  const cancel = () => {
    if (busy) return
    if (empty || text === initialText) discard()
    else setConfirming(true)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      if (!confirming) send(onSubmit)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (confirming) {
        setConfirming(false)
        textarea.current?.focus()
      } else cancel()
    }
  }

  const runAction = (action: ToolbarAction) => {
    const element = textarea.current
    if (element === null || busy) return
    if (action === 'suggestion' && suggestion === undefined) return
    const next = applyMarkdownAction(
      editState(element),
      action === 'suggestion' ? { kind: 'suggestion', lines: suggestion?.original ?? [] } : action,
    )
    applyToTextarea(element, next)
  }

  const onTextKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const element = event.currentTarget
    const action = shortcutAction(event, suggestion !== undefined)
    if (action !== null) {
      event.preventDefault()
      event.stopPropagation()
      runAction(action)
      return
    }
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.nativeEvent.isComposing
    ) {
      const next = continueList(editState(element))
      if (next !== null) {
        event.preventDefault()
        applyToTextarea(element, next)
      }
    }
  }

  const onPaste = (event: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData('text/plain')
    const next = pasteLink(editState(event.currentTarget), pasted)
    if (next === null) return
    event.preventDefault()
    applyToTextarea(event.currentTarget, next)
  }

  const original = suggestion?.original ?? null
  const codeBlock = useCallback(
    (block: CodeBlockInfo) => {
      if (block.language !== 'suggestion') return null
      const lines = extractSuggestions(text)[block.index]?.lines ?? suggestionLines(block.text)
      return <SuggestedChange original={original} suggestion={lines} />
    },
    [original, text],
  )

  const shortcut = IS_MAC ? '⌘↵' : 'Ctrl+Enter'
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for the fields inside.
    <div
      className="max-w-3xl overflow-hidden rounded-[10px] border border-border bg-surface text-fg shadow-[0_1px_2px_rgb(0_0_0/0.08)] focus-within:border-border-strong"
      data-testid={testId}
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-1 border-b border-border px-2 py-1.5" role="tablist">
        <button
          type="button"
          role="tab"
          id={`${id}-write`}
          aria-selected={mode === 'write'}
          aria-controls={`${id}-panel`}
          className={TAB}
          onClick={() => {
            setMode('write')
            requestAnimationFrame(() => textarea.current?.focus())
          }}
        >
          {words.write}
        </button>
        <button
          type="button"
          role="tab"
          id={`${id}-preview`}
          aria-selected={mode === 'preview'}
          aria-controls={`${id}-panel`}
          className={TAB}
          onClick={() => setMode('preview')}
        >
          {words.preview}
        </button>
        <span className="ml-auto truncate pl-2 text-xs text-muted">{label}</span>
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${mode}`}
        className="px-2 pt-2"
      >
        {mode === 'write' && (
          <div className="@container pb-1.5">
            <MarkdownToolbar
              label={words.formattingFor(label)}
              suggestion={suggestion !== undefined}
              disabled={busy}
              onAction={runAction}
            />
          </div>
        )}
        {mode === 'write' ? (
          <textarea
            ref={textarea}
            data-markdown-editor=""
            aria-label={label}
            placeholder={placeholder ?? words.placeholder}
            value={text}
            disabled={busy}
            onChange={(event) => change(event.currentTarget.value)}
            onKeyDown={onTextKeyDown}
            onPaste={onPaste}
            rows={Math.min(12, Math.max(3, text.split('\n').length + 1))}
            className="block w-full resize-y rounded-[7px] border border-border bg-canvas px-2.5 py-2 font-sans text-[13px] leading-relaxed text-fg placeholder:text-muted focus:border-[var(--azd-focus)] focus:outline-none disabled:opacity-60"
          />
        ) : (
          <div className="min-h-[4.5rem] rounded-[7px] border border-border bg-canvas px-2.5 py-2 text-[13px]">
            {empty ? (
              <p className="text-xs text-muted">{words.nothingToPreview}</p>
            ) : (
              <Markdown source={text} codeBlock={codeBlock} />
            )}
          </div>
        )}
      </div>
      {problem !== undefined && problem !== null && <div className="px-2 pt-2">{problem}</div>}
      <div className="flex flex-wrap items-center gap-2 px-2 py-2">
        {confirming ? (
          <>
            <span className="text-xs text-fg" role="alert">
              {words.discardQuestion}
            </span>
            <button type="button" className={BUTTON} onClick={discard}>
              {words.discard}
            </button>
            <button
              ref={keepEditing}
              type="button"
              className={BUTTON}
              onClick={() => {
                setConfirming(false)
                textarea.current?.focus()
              }}
            >
              {words.keepEditing}
            </button>
          </>
        ) : (
          <>
            <span className="text-xs text-muted">
              {busy ? words.sending : words.hint(shortcut)}
            </span>
            <span className="ml-auto flex items-center gap-2">
              <button type="button" className={BUTTON} onClick={cancel} disabled={busy}>
                {words.cancel}
              </button>
              {secondary !== undefined && (
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => send(secondary.onSubmit)}
                  disabled={busy || empty}
                >
                  {secondary.label}
                </button>
              )}
              <button
                type="button"
                className={PRIMARY}
                onClick={() => send(onSubmit)}
                disabled={busy || empty}
              >
                {submitLabel}
              </button>
            </span>
          </>
        )}
      </div>
    </div>
  )
}
