// The AI command-line tools azdiffs can summarize a pull request with: one row per tool
// (fixed arguments, where the answer comes from, the sign-in hint), and detection on
// PATH. Adding a tool (opencode, Gemini) is a new row here.
import { accessSync, constants, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { canRunThroughCmd } from './command-line.ts'
import type { ToolRunResult } from './run-tool.ts'

export type AiToolId = 'claude' | 'codex' | 'copilot'

/** What the page may know about a tool. */
export interface AiToolInfo {
  id: AiToolId
  /** `Claude Code` */
  name: string
  /** Who receives the code: `Anthropic`. */
  provider: string
}

export interface AiAdapter extends AiToolInfo {
  /** The executable name looked up on PATH. Never user input. */
  command: string
  /**
   * The fixed argument list. The prompt always goes through stdin; `answerFile` is a path
   * in azdiffs' own temporary directory, for tools that write their answer to a file.
   */
  args(answerFile: string): readonly string[]
  answer: 'stdout' | 'file'
  /** Output of a failed run that means "sign in first". */
  signInHint: RegExp
  /** The tool version the flags were checked against (`--help`). */
  verifiedOn: string
  /**
   * Why the adapter is switched off, or null when it is offered. An adapter is offered
   * only when its flags remove every tool (no commands, files, web or MCP) and it reads
   * the prompt from stdin, both confirmed on `verifiedOn`.
   */
  disabled: string | null
}

export const AI_ADAPTERS: readonly AiAdapter[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    provider: 'Anthropic',
    command: 'claude',
    // `--tools ""`: no built-in tools. `--strict-mcp-config` without `--mcp-config`: no MCP
    // servers. `-p` reads the prompt from stdin when no prompt argument is given. Not
    // `--bare`: it skips the user's normal sign-in (OAuth and keychain).
    args: () => [
      '-p',
      '--output-format',
      'text',
      '--tools',
      '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence',
    ],
    answer: 'stdout',
    signInHint: /\/login|not logged in|log in|invalid api key|authenticat/i,
    verifiedOn: '2.1.332',
    disabled: null,
  },
  {
    id: 'codex',
    name: 'Codex',
    provider: 'OpenAI',
    command: 'codex',
    args: (answerFile) => [
      'exec',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--disable',
      'shell_tool',
      '--disable',
      'unified_exec',
      '--color',
      'never',
      '-o',
      answerFile,
      '-',
    ],
    answer: 'file',
    signInHint: /codex login|not logged in|log in|unauthorized|authenticat/i,
    verifiedOn: '0.170.0',
    disabled:
      'A read-only sandbox still lets Codex run commands and read files outside its folder. ' +
      '`--disable shell_tool --disable unified_exec` may remove command execution, but help ' +
      'text does not confirm that no other tool (apply_patch, view_image, code mode, apps, ' +
      'browser or computer use, web search) remains.',
  },
  {
    id: 'copilot',
    name: 'Copilot',
    provider: 'GitHub',
    command: 'copilot',
    args: () => [
      '-s',
      '--no-color',
      '--no-auto-update',
      '--no-ask-user',
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      '--available-tools=',
    ],
    answer: 'stdout',
    signInHint: /copilot login|not logged in|log in|authenticat/i,
    verifiedOn: '1.0.18',
    disabled:
      'Copilot takes the prompt only as the `-p` argument; its help does not say it reads ' +
      'stdin, and the prompt must never be in argv.',
  },
]

/** A tool found on PATH that answered `--version`. */
export interface DetectedTool extends AiToolInfo {
  /** The resolved executable path. */
  executable: string
}

export function adapterFor(id: AiToolId): AiAdapter {
  const adapter = AI_ADAPTERS.find((candidate) => candidate.id === id)
  if (adapter === undefined) throw new Error(`Unknown AI tool: ${id}`)
  return adapter
}

export function toolInfo(tool: AiToolInfo): AiToolInfo {
  return { id: tool.id, name: tool.name, provider: tool.provider }
}

const VERSION_TIMEOUT_MS = 3000
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD'

export interface DetectorOptions {
  env: Readonly<Record<string, string | undefined>>
  platform: NodeJS.Platform
  /** Runs `<executable> --version`. */
  runVersion(executable: string, timeoutMs: number): Promise<ToolRunResult>
  /** Whether a path is an executable file (tests replace the file system). */
  isExecutable?(path: string): boolean
  adapters?: readonly AiAdapter[]
}

/**
 * Detection runs once, on the first call, and the answer is kept for the server's
 * lifetime. A tool counts when it is on PATH and `--version` exits 0 within 3 s.
 */
export function createToolDetector(options: DetectorOptions): () => Promise<DetectedTool[]> {
  let detected: Promise<DetectedTool[]> | null = null
  return () => {
    detected ??= detectTools(options)
    return detected
  }
}

async function detectTools(options: DetectorOptions): Promise<DetectedTool[]> {
  const adapters = (options.adapters ?? AI_ADAPTERS).filter((adapter) => adapter.disabled === null)
  const isExecutable = options.isExecutable ?? defaultIsExecutable(options.platform)
  const found = await Promise.all(
    adapters.map(async (adapter): Promise<DetectedTool | null> => {
      const executable = findExecutable(
        adapter.command,
        options.env,
        options.platform,
        isExecutable,
      )
      if (executable === null) return null
      // A Windows batch shim runs through cmd.exe, which only fixed, plain arguments survive.
      if (!canRunThroughCmd(executable, adapter.args('answer.md'), options.platform)) return null
      const version = await options.runVersion(executable, VERSION_TIMEOUT_MS)
      if (version.kind !== 'exited' || version.code !== 0) return null
      return { ...toolInfo(adapter), executable }
    }),
  )
  return found.filter((tool): tool is DetectedTool => tool !== null)
}

/** The first match for `command` on PATH (with each PATHEXT extension on Windows). */
export function findExecutable(
  command: string,
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  isExecutable: (path: string) => boolean,
): string | null {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  // Windows keeps the variable as `Path`; names are case-insensitive there.
  const searchPath = windows ? envValue(env, 'PATH') : env.PATH
  if (searchPath === undefined || searchPath.length === 0) return null
  const extensions = windows
    ? (envValue(env, 'PATHEXT') ?? DEFAULT_PATHEXT)
        .split(';')
        .filter((extension) => extension.length > 0)
    : ['']
  for (const directory of searchPath.split(path.delimiter)) {
    // An empty or relative entry would mean the current directory: never search it.
    if (directory.length === 0 || !path.isAbsolute(directory)) continue
    for (const extension of extensions) {
      const candidate = path.join(directory, `${command}${extension.toLowerCase()}`)
      if (isExecutable(candidate)) return candidate
    }
  }
  return null
}

function envValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined {
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name)
  return key === undefined ? undefined : env[key]
}

function defaultIsExecutable(platform: NodeJS.Platform): (path: string) => boolean {
  return (path) => {
    try {
      if (!statSync(path).isFile()) return false
      if (platform !== 'win32') accessSync(path, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
}
