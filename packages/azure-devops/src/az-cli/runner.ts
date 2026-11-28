import { spawn } from 'node:child_process'

export type AzRunResult =
  | { kind: 'exited'; code: number; stdout: string; stderr: string }
  | { kind: 'not-found' }
  | { kind: 'timeout' }

/**
 * Runs an executable with a fixed argument list and no shell. Injectable so tests can
 * replace the process without a test-only branch in product code.
 */
export type AzRunner = (
  executable: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<AzRunResult>

const MAX_OUTPUT_BYTES = 1024 * 1024
/** Characters cmd.exe interprets; an executable path holding one is refused on Windows. */
const CMD_SPECIAL = /["%^&|<>!\r\n]/

export const runProcess: AzRunner = (executable, args, { timeoutMs }) =>
  new Promise((resolve) => {
    const { command, commandArgs, verbatim } = commandLine(executable, args)
    if (command === null) {
      resolve({ kind: 'not-found' })
      return
    }

    let settled = false
    const finish = (result: AzRunResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const child = spawn(command, commandArgs, {
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: verbatim,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let size = 0
    const collect =
      (into: Buffer[]) =>
      (chunk: Buffer): void => {
        size += chunk.length
        if (size <= MAX_OUTPUT_BYTES) into.push(chunk)
      }
    child.stdout.on('data', collect(stdout))
    child.stderr.on('data', collect(stderr))

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish({ kind: 'timeout' })
    }, timeoutMs)

    child.once('error', (error: NodeJS.ErrnoException) => {
      finish(
        error.code === 'ENOENT' || error.code === 'EACCES'
          ? { kind: 'not-found' }
          : { kind: 'exited', code: -1, stdout: '', stderr: error.message },
      )
    })
    child.once('close', (code) => {
      const text = Buffer.concat(stderr).toString('utf8')
      // cmd.exe reports a missing command as exit 9009 / "is not recognized".
      if (process.platform === 'win32' && (code === 9009 || /is not recognized as/i.test(text))) {
        finish({ kind: 'not-found' })
        return
      }
      finish({
        kind: 'exited',
        code: code ?? -1,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: text,
      })
    })
  })

/**
 * On Windows the Azure CLI is `az.cmd`, a batch file Node refuses to spawn without a
 * shell. It is run through `cmd.exe /d /s /c` with a command line built only from the
 * fixed arguments (the tenant is validated to letters, digits, dots and hyphens).
 */
function commandLine(
  executable: string,
  args: readonly string[],
): { command: string | null; commandArgs: string[]; verbatim: boolean } {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(executable)) {
    return { command: executable, commandArgs: [...args], verbatim: false }
  }
  if (CMD_SPECIAL.test(executable) || args.some((arg) => CMD_SPECIAL.test(arg) || /\s/.test(arg))) {
    return { command: null, commandArgs: [], verbatim: false }
  }
  const line = [`"${executable}"`, ...args].join(' ')
  return { command: 'cmd.exe', commandArgs: ['/d', '/s', '/c', `"${line}"`], verbatim: true }
}
