import { type FileContents, parseDiffFromFile } from '@pierre/diffs'
import { CodeView, type CodeViewItem } from '@pierre/diffs/react'
import { type ReactNode, useMemo, useState } from 'react'
import { useSyntaxTheme } from '../lib/diffs/syntax-theme-store.ts'
import { DiffsWorkerPool } from '../lib/diffs/worker-pool.tsx'

// Development and e2e only: three hard-coded diffs for exercising the diff engine.
// Keep it small; it is also where diff engine bugs get reproduced.

const unchangedHelpers = Array.from(
  { length: 40 },
  (_, index) => `export const limit${index} = ${(index + 1) * 10}`,
).join('\n')

const modifiedOld: FileContents = {
  name: 'src/payments/retry.ts',
  contents: `import { sleep } from './sleep'

export interface RetryOptions {
  attempts: number
  delayMs: number
}

export async function retry<T>(task: () => Promise<T>, options: RetryOptions): Promise<T> {
  let lastError: unknown
  for (let attempt = 0; attempt < options.attempts; attempt++) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      await sleep(options.delayMs)
    }
  }
  throw lastError
}

${unchangedHelpers}

export function describeRetry(options: RetryOptions): string {
  return \`\${options.attempts} attempts\`
}
`,
}

const modifiedNew: FileContents = {
  name: 'src/payments/retry.ts',
  contents: `import { sleep } from './sleep'

export interface RetryOptions {
  attempts: number
  delayMs: number
  /** Multiplies the delay after every failed attempt. */
  backoff?: number
}

export async function retry<T>(task: () => Promise<T>, options: RetryOptions): Promise<T> {
  let lastError: unknown
  let delay = options.delayMs
  for (let attempt = 0; attempt < options.attempts; attempt++) {
    try {
      return await task()
    } catch (error) {
      lastError = error
      await sleep(delay)
      delay *= options.backoff ?? 1
    }
  }
  throw new Error('Retry limit reached', { cause: lastError })
}

${unchangedHelpers}

export function describeRetry(options: RetryOptions): string {
  const backoff = options.backoff === undefined ? '' : \` with \${options.backoff}x backoff\`
  return \`\${options.attempts} attempts\${backoff}\`
}
`,
}

const addedFile: FileContents = {
  name: 'src/payments/sleep.ts',
  contents: `export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
`,
}

const deletedFile: FileContents = {
  name: 'src/payments/legacy-retry.js',
  contents: `module.exports = function retry(task, attempts) {
  return task().catch(function (error) {
    if (attempts <= 1) throw error
    return retry(task, attempts - 1)
  })
}
`,
}

function buildItems(): CodeViewItem<undefined>[] {
  return [
    { id: 'modified', type: 'diff', fileDiff: parseDiffFromFile(modifiedOld, modifiedNew) },
    { id: 'added', type: 'diff', fileDiff: parseDiffFromFile(null, addedFile) },
    { id: 'deleted', type: 'diff', fileDiff: parseDiffFromFile(deletedFile, null) },
  ]
}

const DIFF_STYLES = ['split', 'unified'] as const
const OVERFLOWS = ['scroll', 'wrap'] as const
type DiffStyle = (typeof DIFF_STYLES)[number]
type Overflow = (typeof OVERFLOWS)[number]

export default function DiffFixture() {
  const items = useMemo(buildItems, [])
  const [diffStyle, setDiffStyle] = useState<DiffStyle>('split')
  const [overflow, setOverflow] = useState<Overflow>('scroll')

  const theme = useSyntaxTheme()
  const options = useMemo(
    () => ({ diffStyle, overflow, themeType: 'system' as const, theme }),
    [diffStyle, overflow, theme],
  )

  return (
    <DiffsWorkerPool>
      <div className="flex h-10 shrink-0 items-center gap-4 border-b border-border px-4">
        <span className="font-medium">Diff engine fixture</span>
        <Toggle<DiffStyle>
          label="Layout"
          value={diffStyle}
          choices={DIFF_STYLES}
          onChange={setDiffStyle}
        />
        <Toggle<Overflow>
          label="Long lines"
          value={overflow}
          choices={OVERFLOWS}
          onChange={setOverflow}
        />
      </div>
      <CodeView
        items={items}
        options={options}
        className="min-h-0 flex-1"
        style={{ height: '100%' }}
      />
    </DiffsWorkerPool>
  )
}

interface ToggleProps<T extends string> {
  label: string
  value: T
  choices: readonly T[]
  onChange(value: T): void
}

function Toggle<T extends string>({ label, value, choices, onChange }: ToggleProps<T>): ReactNode {
  return (
    <fieldset className="flex items-center gap-1">
      <legend className="sr-only">{label}</legend>
      <span className="mr-1 text-xs text-muted" aria-hidden="true">
        {label}
      </span>
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={choice === value}
          onClick={() => onChange(choice)}
          className="rounded border border-border px-2 py-0.5 text-xs capitalize text-muted aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-fg"
        >
          {choice}
        </button>
      ))}
    </fieldset>
  )
}
