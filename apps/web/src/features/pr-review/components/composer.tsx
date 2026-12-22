// The comment editor used for new threads, replies and edits: Markdown with a preview,
// Cmd/Ctrl+Enter to send, Esc to cancel (asking first when there is text). The text is
// saved as a draft on every change, so a reload or a remount keeps it. A toolbar and
// shortcuts insert Markdown (Plan 009); every helper edits the field the way typing does,
// so the browser's undo and redo keep working. Images pasted, dropped or picked are
// uploaded at once (Plan 017): an "Uploading …" line holds their place until the upload
// answers, and sending waits for every upload.
import {
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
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
  attachmentName,
  detectImageType,
  IMAGE_ACCEPT,
  imageMarkdown,
  MAX_IMAGE_BYTES,
  uploadingLine,
} from '../images.ts'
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

/** Uploads for "Attach image", paste and drop; without it the composer takes no images. */
export interface ComposerImages {
  /** Uploads one checked image under its unique name and answers the URL to link it by. */
  upload(image: { name: string; bytes: Uint8Array }, signal: AbortSignal): Promise<string>
  /** One sentence saying why an upload failed. */
  describe(error: unknown): string
}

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
  /** Accept images (upload them to the pull request). */
  images?: ComposerImages | undefined
  /** Send with empty text (the pull request description may be emptied). */
  allowEmpty?: boolean
  /** Shown next to the buttons, from the current text (a character count). */
  footer?: ((text: string) => ReactNode) | undefined
  /** False keeps the submit buttons disabled while the text stays editable. */
  canSubmit?: ((text: string) => boolean) | undefined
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
  images,
  allowEmpty = false,
  footer,
  canSubmit,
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
  const filePicker = useRef<HTMLInputElement>(null)
  const id = useId()
  const latestText = useRef(text)
  latestText.current = text
  const [uploads, setUploads] = useState(0)
  const [uploadProblem, setUploadProblem] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const inFlight = useRef(new Set<AbortController>())
  // An unmounted composer stops its uploads (their lines stay in the draft).
  useEffect(() => {
    const controllers = inFlight.current
    return () => {
      for (const controller of controllers) controller.abort()
    }
  }, [])

  useEffect(() => {
    if (!autoFocus) return
    const field = textarea.current
    field?.focus()
    // Writing goes on after the text that is already there.
    field?.setSelectionRange(field.value.length, field.value.length)
    onFocused?.()
  }, [autoFocus, onFocused])

  useEffect(() => {
    if (confirming) keepEditing.current?.focus()
  }, [confirming])

  const change = (value: string) => {
    // Read by uploads that finish before the next render (two in the same tick).
    latestText.current = value
    setText(value)
    // An edit that matches the comment again is not a draft.
    drafts.write(draftKey, value === initialText ? '' : value)
  }

  const empty = text.trim().length === 0
  const uploading = uploads > 0
  const blocked = (empty && !allowEmpty) || (canSubmit !== undefined && !canSubmit(text))
  // The controller refuses a second send while one is in flight for this key; an image
  // still uploading would send its placeholder.
  const send = (action: (text: string) => void) => {
    if (busy || blocked || uploading) return
    action(text)
  }

  /** Puts `next` in the field: as typing when it has focus (undo works), else as state. */
  const replaceText = (next: string, keepSelection: (start: number) => number) => {
    const element = textarea.current
    if (element !== null && document.activeElement === element) {
      applyToTextarea(element, {
        text: next,
        selectionStart: keepSelection(element.selectionStart),
        selectionEnd: keepSelection(element.selectionEnd),
      })
    } else {
      change(next)
    }
  }

  /** Swaps an upload's line for its Markdown, or removes it (null). A deleted line stays deleted. */
  const settle = (placeholder: string, markdown: string | null) => {
    const current = latestText.current
    const at = current.indexOf(placeholder)
    if (at === -1) return
    let end = at + placeholder.length
    const replacement = markdown ?? ''
    if (markdown === null && current[end] === '\n') end++
    const next = current.slice(0, at) + replacement + current.slice(end)
    const delta = replacement.length - (end - at)
    replaceText(next, (position) =>
      position >= end ? position + delta : Math.min(position, at + replacement.length),
    )
  }

  const attach = async (files: readonly File[]) => {
    const element = textarea.current
    if (images === undefined || element === null || busy || files.length === 0) return
    setUploadProblem(null)
    const problems: string[] = []
    const accepted: { name: string; alt: string; bytes: Uint8Array }[] = []
    for (const file of files) {
      const shown = file.name.length > 0 ? file.name : 'image'
      // The size first: a huge file is never read.
      if (file.size > MAX_IMAGE_BYTES) {
        problems.push(words.imageTooLarge(shown))
        continue
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const type = detectImageType(bytes)
      if (type === null) {
        problems.push(words.notAnImage(shown))
        continue
      }
      accepted.push({ name: attachmentName(file.name || null, type), alt: shown, bytes })
    }
    if (problems.length > 0) setUploadProblem(problems.join(' '))
    if (accepted.length === 0) return

    // One line per image at the caret, on lines of their own.
    const state = editState(element)
    const before = state.text.slice(0, state.selectionStart)
    const after = state.text.slice(state.selectionEnd)
    const block = accepted.map((image) => uploadingLine(image.name)).join('\n')
    const lead = before.length === 0 || before.endsWith('\n') ? '' : '\n'
    const trail = after.length === 0 || after.startsWith('\n') ? '' : '\n'
    const caret = before.length + lead.length + block.length + trail.length
    applyToTextarea(element, {
      text: `${before}${lead}${block}${trail}${after}`,
      selectionStart: caret,
      selectionEnd: caret,
    })

    for (const image of accepted) {
      const controller = new AbortController()
      inFlight.current.add(controller)
      setUploads((count) => count + 1)
      const placeholder = uploadingLine(image.name)
      images
        .upload({ name: image.name, bytes: image.bytes }, controller.signal)
        .then(
          (url) => {
            if (!controller.signal.aborted) settle(placeholder, imageMarkdown(image.alt, url))
          },
          (error: unknown) => {
            if (controller.signal.aborted) return
            settle(placeholder, null)
            setUploadProblem(words.uploadFailed(image.alt, images.describe(error)))
          },
        )
        .finally(() => {
          inFlight.current.delete(controller)
          if (!controller.signal.aborted) setUploads((count) => count - 1)
        })
    }
  }

  const onFilesPicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? [])
    // The same file can be picked again.
    event.currentTarget.value = ''
    void attach(files)
  }

  const hasFiles = (event: ReactDragEvent<HTMLTextAreaElement>) =>
    images !== undefined && !busy && event.dataTransfer.types.includes('Files')
  const onDragOver = (event: ReactDragEvent<HTMLTextAreaElement>) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }
  const onDrop = (event: ReactDragEvent<HTMLTextAreaElement>) => {
    setDragging(false)
    if (!hasFiles(event) || event.dataTransfer.files.length === 0) return
    event.preventDefault()
    event.currentTarget.focus()
    void attach(Array.from(event.dataTransfer.files))
  }

  const discard = () => {
    drafts.clear(draftKey)
    setConfirming(false)
    onCancel()
    returnFocus?.()
  }
  const cancel = () => {
    if (busy) return
    if (text === initialText || (empty && !allowEmpty)) discard()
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
    if (action === 'image') {
      filePicker.current?.click()
      return
    }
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
    // Text wins: copying spreadsheet cells gives both text and an image of them.
    if (images !== undefined && pasted.length === 0 && event.clipboardData.files.length > 0) {
      event.preventDefault()
      void attach(Array.from(event.clipboardData.files))
      return
    }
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
              image={images !== undefined}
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
            onDragOver={onDragOver}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            data-dragging={dragging ? 'true' : undefined}
            rows={Math.min(12, Math.max(3, text.split('\n').length + 1))}
            className="block w-full resize-y rounded-[7px] border border-border bg-canvas data-[dragging=true]:border-[var(--azd-focus)] px-2.5 py-2 font-sans text-[13px] leading-relaxed text-fg placeholder:text-muted focus:border-[var(--azd-focus)] focus:outline-none disabled:opacity-60"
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
      {images !== undefined && (
        <input
          ref={filePicker}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple={true}
          hidden={true}
          tabIndex={-1}
          onChange={onFilesPicked}
          data-testid="image-picker"
        />
      )}
      {uploadProblem !== null && (
        <p role="alert" className="px-2 pt-2 text-xs text-danger" data-testid="upload-problem">
          {uploadProblem}
        </p>
      )}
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
              {busy ? words.sending : uploading ? words.uploading : words.hint(shortcut)}
            </span>
            <span className="ml-auto flex items-center gap-2">
              {footer?.(text)}
              <button type="button" className={BUTTON} onClick={cancel} disabled={busy}>
                {words.cancel}
              </button>
              {secondary !== undefined && (
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => send(secondary.onSubmit)}
                  disabled={busy || blocked || uploading}
                >
                  {secondary.label}
                </button>
              )}
              <button
                type="button"
                className={PRIMARY}
                onClick={() => send(onSubmit)}
                disabled={busy || blocked || uploading}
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
