// How a tool's executable and fixed arguments become a process on each platform. On
// Windows, npm installs tools as `.cmd` shims that Node will not spawn without a shell;
// they run through `cmd.exe /d /s /c` under the Azure CLI runner's rule
// (packages/azure-devops/src/az-cli/runner.ts).

/** Characters cmd.exe interprets. */
const CMD_SPECIAL = /["%^&|<>!\r\n]/

function isBatchShim(executable: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(executable)
}

/**
 * Whether the command line is safe: always, except for a Windows batch shim, where the
 * executable and every argument must be free of cmd.exe's special characters and
 * whitespace, and no argument may be empty (it would vanish from the command line).
 */
export function canRunThroughCmd(
  executable: string,
  args: readonly string[],
  platform: NodeJS.Platform,
): boolean {
  if (!isBatchShim(executable, platform)) return true
  if (CMD_SPECIAL.test(executable)) return false
  return args.every((arg) => arg.length > 0 && !CMD_SPECIAL.test(arg) && !/\s/.test(arg))
}

/** What to spawn, or null when the arguments cannot pass through cmd.exe safely. */
export function commandLine(
  executable: string,
  args: readonly string[],
  platform: NodeJS.Platform,
): { command: string; commandArgs: string[]; verbatim: boolean } | null {
  if (!isBatchShim(executable, platform)) {
    return { command: executable, commandArgs: [...args], verbatim: false }
  }
  if (!canRunThroughCmd(executable, args, platform)) return null
  const line = [`"${executable}"`, ...args].join(' ')
  return { command: 'cmd.exe', commandArgs: ['/d', '/s', '/c', `"${line}"`], verbatim: true }
}
