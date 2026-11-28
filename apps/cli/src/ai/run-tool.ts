// Runs an AI command-line tool on a prompt: fixed arguments, the prompt on stdin, an
// empty temporary working directory, an environment without azdiffs' own variables, a
// timeout, an output cap and cancellation. Modeled on the Azure CLI runner
// (packages/azure-devops/src/az-cli/runner.ts), which has no stdin, signal or cwd.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sanitizeTerminalText } from '../prompts/sanitize.ts'
import { commandLine } from './command-line.ts'
import { adapterFor, type DetectedTool } from './tools.ts'

export type ToolRunResult =
  | { kind: 'exited'; code: number; stdout: string; stderr: string }
  | { kind: 'not-found' }
  | { kind: 'timeout' }
  | { kind: 'aborted' }

export interface ToolProcessOptions {
  executable: string
  args: readonly string[]
  stdin: string
  cwd: string
  env: Readonly<Record<string, string | undefined>>
  timeoutMs: number
  signal?: AbortSignal
  /** Each of stdout and stderr is cut here. */
  maxOutputBytes: number
  platform?: NodeJS.Platform
}

export function runToolProcess(options: ToolProcessOptions): Promise<ToolRunResult> {
  const platform = options.platform ?? process.platform
  return new Promise((resolve) => {
    const line = commandLine(options.executable, options.args, platform)
    if (line === null || options.signal?.aborted === true) {
      resolve(line === null ? { kind: 'not-found' } : { kind: 'aborted' })
      return
    }

    let settled = false
    const finish = (result: ToolRunResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }

    const child = spawn(line.command, line.commandArgs, {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: line.verbatim,
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const collect = () => {
      const chunks: Buffer[] = []
      let size = 0
      return {
        chunks,
        push: (chunk: Buffer): void => {
          const room = options.maxOutputBytes - size
          if (room <= 0) return
          const kept = chunk.length > room ? chunk.subarray(0, room) : chunk
          chunks.push(kept)
          size += kept.length
        },
      }
    }
    const stdout = collect()
    const stderr = collect()
    child.stdout.on('data', stdout.push)
    child.stderr.on('data', stderr.push)
    // A child that exits without reading its input makes the write fail (EPIPE).
    child.stdin.on('error', () => {})
    child.stdin.end(options.stdin)

    const kill = (result: ToolRunResult): void => {
      child.kill('SIGKILL')
      finish(result)
    }
    const timer = setTimeout(() => kill({ kind: 'timeout' }), options.timeoutMs)
    const onAbort = (): void => kill({ kind: 'aborted' })
    options.signal?.addEventListener('abort', onAbort, { once: true })

    child.once('error', (error: NodeJS.ErrnoException) => {
      finish(
        error.code === 'ENOENT' || error.code === 'EACCES'
          ? { kind: 'not-found' }
          : { kind: 'exited', code: -1, stdout: '', stderr: error.message },
      )
    })
    child.once('close', (code) => {
      const errorText = Buffer.concat(stderr.chunks).toString('utf8')
      if (platform === 'win32' && (code === 9009 || /is not recognized as/i.test(errorText))) {
        finish({ kind: 'not-found' })
        return
      }
      finish({
        kind: 'exited',
        code: code ?? -1,
        stdout: Buffer.concat(stdout.chunks).toString('utf8'),
        stderr: errorText,
      })
    })
  })
}

/** The child's environment: everything except azdiffs' own variables (`AZDIFFS_PAT`, …). */
export function childEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !/^AZDIFFS_/i.test(name)) result[name] = value
  }
  return result
}

const ESCAPE_SEQUENCE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing terminal escape sequences is the point.
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing control characters is the point.
const CONTROL_EXCEPT_LINES = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

/** Tool output as Markdown: escape sequences and control characters (not tabs or line breaks) removed. */
export function cleanOutput(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(ESCAPE_SEQUENCE, '')
    .replace(CONTROL_EXCEPT_LINES, '')
    .trim()
}

export type SummaryFailure = 'tool-missing' | 'not-signed-in' | 'timeout' | 'failed' | 'aborted'

export type SummaryOutcome = { kind: 'ok'; text: string } | { kind: 'error'; error: SummaryFailure }

/** Runs a detected tool on a prompt. Injectable so the endpoint tests need no process. */
export type Summarizer = (
  tool: DetectedTool,
  prompt: string,
  signal: AbortSignal,
) => Promise<SummaryOutcome>

export const SUMMARY_TIMEOUT_MS = 180_000
export const MAX_ANSWER_BYTES = 64 * 1024
const STDERR_EXCERPT = 300

export interface SummarizerOptions {
  env: Readonly<Record<string, string | undefined>>
  /** Where a failed run's stderr excerpt goes (the terminal). Never the prompt or answer. */
  log(line: string): void
  timeoutMs?: number
  platform?: NodeJS.Platform
  run?: (options: ToolProcessOptions) => Promise<ToolRunResult>
}

export function createSummarizer(options: SummarizerOptions): Summarizer {
  const run = options.run ?? runToolProcess
  return async (tool, prompt, signal) => {
    const adapter = adapterFor(tool.id)
    // `work` stays empty: the tool's working directory. The answer file sits next to it.
    const root = await mkdtemp(join(tmpdir(), 'azdiffs-ai-'))
    const work = join(root, 'work')
    const answerFile = join(root, 'answer.md')
    try {
      await mkdir(work)
      const result = await run({
        executable: tool.executable,
        args: adapter.args(answerFile),
        stdin: prompt,
        cwd: work,
        env: childEnvironment(options.env),
        timeoutMs: options.timeoutMs ?? SUMMARY_TIMEOUT_MS,
        signal,
        maxOutputBytes: MAX_ANSWER_BYTES,
        ...(options.platform === undefined ? {} : { platform: options.platform }),
      })
      switch (result.kind) {
        case 'not-found':
          return { kind: 'error', error: 'tool-missing' }
        case 'timeout':
          return { kind: 'error', error: 'timeout' }
        case 'aborted':
          return { kind: 'error', error: 'aborted' }
        case 'exited':
          break
      }
      if (result.code !== 0) {
        const excerpt = sanitizeTerminalText(result.stderr.slice(0, STDERR_EXCERPT)).trim()
        options.log(
          `${tool.name} could not summarize (exit ${result.code})${excerpt.length > 0 ? `: ${excerpt}` : ''}`,
        )
        const signInText = `${result.stderr}\n${result.stdout}`.slice(0, 4096)
        return {
          kind: 'error',
          error: adapter.signInHint.test(signInText) ? 'not-signed-in' : 'failed',
        }
      }
      const raw =
        adapter.answer === 'stdout'
          ? result.stdout
          : await readFile(answerFile, 'utf8').catch(() => '')
      const text = cleanOutput(truncateUtf8(raw, MAX_ANSWER_BYTES))
      return text.length > 0 ? { kind: 'ok', text } : { kind: 'error', error: 'failed' }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
}

function truncateUtf8(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= maxBytes) return text
  // Dropping a partial character at the cut leaves a replacement mark at worst.
  return bytes.subarray(0, maxBytes).toString('utf8').replace(/�$/, '')
}

/** `<executable> --version`, for detection. */
export function runVersion(
  env: Readonly<Record<string, string | undefined>>,
): (executable: string, timeoutMs: number) => Promise<ToolRunResult> {
  return (executable, timeoutMs) =>
    runToolProcess({
      executable,
      args: ['--version'],
      stdin: '',
      cwd: tmpdir(),
      env: childEnvironment(env),
      timeoutMs,
      maxOutputBytes: 4096,
    })
}
