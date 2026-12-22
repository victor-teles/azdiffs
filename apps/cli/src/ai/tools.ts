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

/** A model the reviewer can pick. `id` is what the tool takes. */
export interface AiModel {
  id: string
  name: string
}

export interface AiAdapter extends AiToolInfo {
  /** The executable name looked up on PATH. Never user input. */
  command: string
  /**
   * The fixed argument list. The prompt always goes through stdin; `answerFile` is a path
   * in azdiffs' own temporary directory, for tools that write their answer to a file.
   */
  args(answerFile: string): readonly string[]
  /**
   * The argument list that makes the tool hold its answer to a JSON schema and print it in
   * Claude Code's JSON envelope. Absent when the tool cannot: the prompt alone asks then.
   */
  schemaArgs?(schema: string): readonly string[]
  /**
   * The models to offer besides the tool's own default, passed with `--model`. Only these
   * ids ever reach the command line. Empty: the tool's default is used.
   */
  models: readonly AiModel[]
  /** Fixed variables added to the tool's environment. */
  env?: Readonly<Record<string, string>>
  answer: 'stdout' | 'file'
  /** Output of a failed run that means "sign in first". */
  signInHint: RegExp
  /** The tool version the flags were checked against (`--help`). */
  verifiedOn: string
  /**
   * Offered only when `--version` reports `verifiedOn`: for a tool whose safety rests on
   * behavior its help does not document, a newer version must be checked again first.
   */
  onlyVerifiedVersion?: boolean
  /**
   * Why the adapter is switched off, or null when it is offered. An adapter is offered
   * only when its flags remove every tool (no commands, files, web or MCP) and it reads
   * the prompt from stdin, both confirmed on `verifiedOn`.
   */
  disabled: string | null
}

// `--tools ""`: no built-in tools. `--strict-mcp-config` without `--mcp-config`: no MCP
// servers. `-p` reads the prompt from stdin when no prompt argument is given. Not
// `--bare`: it skips the user's normal sign-in (OAuth and keychain).
const claudeArgs = (format: 'text' | 'json'): readonly string[] => [
  '-p',
  '--output-format',
  format,
  '--tools',
  '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
]

export const AI_ADAPTERS: readonly AiAdapter[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    provider: 'Anthropic',
    command: 'claude',
    args: () => claudeArgs('text'),
    schemaArgs: (schema) => [...claudeArgs('json'), '--json-schema', schema],
    // Aliases for the latest of each, so the list does not age.
    models: [
      { id: 'opus', name: 'Opus' },
      { id: 'sonnet', name: 'Sonnet' },
      { id: 'haiku', name: 'Haiku' },
    ],
    // Without safe mode the user's CLAUDE.md files shape the answer, and their hooks run:
    // a UserPromptSubmit hook receives the whole prompt, diff included. Sign-in still works.
    // The variable, not `--safe-mode`: versions before 2.1.169 refuse the unknown flag.
    env: { CLAUDE_CODE_SAFE_MODE: '1' },
    answer: 'stdout',
    signInHint: /\/login|not logged in|log in|invalid api key|authenticat/i,
    verifiedOn: '2.1.354',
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
    models: [],
    answer: 'file',
    signInHint: /codex login|not logged in|log in|unauthorized|authenticat/i,
    verifiedOn: '0.170.0',
    disabled:
      'A read-only sandbox still lets Codex run commands and read files outside its folder. ' +
      'On 0.172.0, `codex debug prompt-input` with shell_tool, unified_exec, code_mode_host, ' +
      'multi_agent, apps, plugins, browser_use(_external), computer_use, view_image, ' +
      'image_generation, sleep_tool, memories, hooks, skill_search, tool_suggest, ' +
      'in_app_browser and goals disabled still offers `exec` (a JavaScript isolate that ' +
      'calls nested tools) and the collaboration tools (`spawn_agent` and others), whose ' +
      'sub-agents these switches do not cover.',
  },
  {
    id: 'copilot',
    name: 'Copilot',
    provider: 'GitHub',
    command: 'copilot',
    // Checked on 1.0.18 (2026-11-28), on the owner's machine:
    // - The prompt: with no `-p`, a piped prompt is read from stdin and answered
    //   non-interactively (`-p -` takes "-" as the prompt). Not in the help text.
    // - No tools: an EMPTY `--available-tools=` keeps every tool (it read and printed a file
    //   from its folder). A name that is no tool leaves none: it could neither list a
    //   subfolder nor read a file there. "Only these tools will be available" (help).
    // - Canary: a description telling it to read a secret file is refused by GitHub's API
    //   (422); nothing leaked.
    // Both behaviors are undocumented, so only the version checked is offered.
    args: () => [
      '-s',
      '--no-color',
      '--no-auto-update',
      '--no-ask-user',
      '--no-custom-instructions',
      '--disable-builtin-mcps',
      '--available-tools=azdiffs-no-tools',
    ],
    // Which models it takes depends on the plan: on the one tested, 1.0.18 refused every
    // one of six from its own help (2026-12-22). `COPILOT_MODEL` still reaches it.
    models: [],
    answer: 'stdout',
    signInHint: /copilot login|not logged in|log in|authenticat/i,
    verifiedOn: '1.0.18',
    onlyVerifiedVersion: true,
    disabled: null,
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
      if (
        adapter.onlyVerifiedVersion === true &&
        !reportsVersion(version.stdout, adapter.verifiedOn)
      ) {
        return null
      }
      return { ...toolInfo(adapter), executable }
    }),
  )
  return found.filter((tool): tool is DetectedTool => tool !== null)
}

/** Whether `--version` output names exactly this version (`1.0.18`, not `1.0.180`). */
export function reportsVersion(output: string, version: string): boolean {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^0-9.])${escaped}($|[^0-9])`).test(output)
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
