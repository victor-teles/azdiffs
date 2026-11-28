// Node-only: requests Azure DevOps access tokens from the Azure CLI. Exposed as the
// separate package entry `@azdiffs/azure-devops/az-cli` so browser code cannot import
// node:child_process by accident.
import * as v from 'valibot'
import { AzCliError } from './errors.ts'
import { type AzRunner, runProcess } from './runner.ts'

export { AzCliError, type AzCliErrorKind, isAzCliError } from './errors.ts'
export { type AzRunner, type AzRunResult, runProcess } from './runner.ts'

/** The Microsoft Entra application id of Azure DevOps, used as the token resource. */
export const AZURE_DEVOPS_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798'
export const AZ_TIMEOUT_MS = 30_000

export interface AzCliToken {
  accessToken: string
  /** Epoch milliseconds. */
  expiresAt: number
  tenantId: string
}

export interface AzCliTokenOptions {
  /** A tenant GUID or domain name. Validated before it reaches the argument list. */
  tenant?: string | null
  /** Overrides the executable (`az`, or `az.cmd` on Windows). */
  executable?: string | null
  run?: AzRunner
  now?: () => number
  timeoutMs?: number
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

/** A Microsoft Entra tenant: a GUID or a domain name such as `contoso.onmicrosoft.com`. */
export function isValidTenant(value: string): boolean {
  return GUID.test(value) || DOMAIN.test(value)
}

export function defaultAzExecutable(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'az.cmd' : 'az'
}

/** The fixed argument list. Nothing from an HTTP request ever reaches it. */
export function azTokenArguments(tenant: string | null): string[] {
  const args = [
    'account',
    'get-access-token',
    '--resource',
    AZURE_DEVOPS_RESOURCE,
    '--output',
    'json',
  ]
  if (tenant !== null) {
    if (!isValidTenant(tenant))
      throw new AzCliError('failed', 'Invalid tenant: expected a GUID or a domain name')
    args.push('--tenant', tenant)
  }
  return args
}

export async function getAzCliAccessToken(options: AzCliTokenOptions = {}): Promise<AzCliToken> {
  const args = azTokenArguments(options.tenant ?? null)
  const run = options.run ?? runProcess
  const now = options.now ?? Date.now
  const executable = options.executable ?? defaultAzExecutable()

  const result = await run(executable, args, { timeoutMs: options.timeoutMs ?? AZ_TIMEOUT_MS })
  switch (result.kind) {
    case 'not-found':
      throw new AzCliError('not-installed', 'Azure CLI not found')
    case 'timeout':
      throw new AzCliError('timeout', 'The Azure CLI did not answer within 30 seconds')
    case 'exited':
      if (result.code !== 0) throw failureFor(result.stderr)
      return parseAzTokenOutput(result.stdout, now())
  }
}

const TokenOutputSchema = v.object({
  accessToken: v.pipe(v.string(), v.minLength(1)),
  tokenType: v.optional(v.string()),
  tenant: v.string(),
  expiresOn: v.optional(v.string()),
  expires_on: v.optional(v.union([v.number(), v.pipe(v.string(), v.regex(/^\d+$/))])),
})

/** Parses `az account get-access-token --output json`. Never echoes the output. */
export function parseAzTokenOutput(stdout: string, now: number): AzCliToken {
  let json: unknown
  try {
    json = JSON.parse(stdout)
  } catch {
    throw new AzCliError('failed', 'The Azure CLI returned output that is not JSON')
  }
  const parsed = v.safeParse(TokenOutputSchema, json)
  if (!parsed.success) {
    throw new AzCliError('failed', 'The Azure CLI returned a token response azdiffs cannot read')
  }
  const output = parsed.output
  if (output.tokenType !== undefined && output.tokenType.toLowerCase() !== 'bearer') {
    throw new AzCliError('failed', 'The Azure CLI returned a token that is not a bearer token')
  }

  const expiresAt =
    output.expires_on !== undefined
      ? Number(output.expires_on) * 1000
      : output.expiresOn !== undefined
        ? parseLocalTimestamp(output.expiresOn)
        : Number.NaN
  if (!Number.isFinite(expiresAt)) {
    throw new AzCliError('failed', 'The Azure CLI returned a token without a readable expiry')
  }
  if (expiresAt <= now) {
    throw new AzCliError('failed', 'The Azure CLI returned an expired token')
  }
  return { accessToken: output.accessToken, expiresAt, tenantId: output.tenant }
}

/** `2026-11-26 15:04:05.000000` in the machine's local time zone → epoch ms. */
export function parseLocalTimestamp(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec(
    value.trim(),
  )
  if (match === null) return Number.NaN
  const [, year, month, day, hour, minute, second, fraction] = match
  const milliseconds = fraction === undefined ? 0 : Number(fraction.slice(0, 3).padEnd(3, '0'))
  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    milliseconds,
  ).getTime()
}

function failureFor(stderr: string): AzCliError {
  const message = azErrorLine(stderr)
  if (/\baz login\b/i.test(stderr)) return new AzCliError('not-logged-in', message)
  return new AzCliError('failed', message)
}

const JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g
const LONG_OPAQUE = /[A-Za-z0-9+/_=-]{40,}/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping terminal escape sequences is the point.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping terminal control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g

/**
 * One line of the Azure CLI's error text, suitable for a terminal or a page: the
 * first `ERROR:` line (or first non-empty line), without control characters, with
 * anything shaped like a token removed, at most 300 characters.
 */
export function azErrorLine(stderr: string): string {
  const lines = stderr
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const chosen = lines.find((line) => /^ERROR:/i.test(line)) ?? lines[0] ?? ''
  const cleaned = chosen
    .replace(/^ERROR:\s*/i, '')
    .replace(CONTROL, '')
    .replace(JWT, '[redacted]')
    .replace(LONG_OPAQUE, '[redacted]')
    .slice(0, 300)
  return cleaned.length > 0 ? cleaned : 'The Azure CLI failed without an error message'
}
