// Files where a small mistake can cost a lot, from their path alone (pure). A hint for the
// reviewer, never a reason to hide a file.

/** Kinds of files worth reading in code even when nothing was reported about them. */
export type SensitiveKind =
  | 'pipeline'
  | 'database'
  | 'dependencies'
  | 'infrastructure'
  | 'credentials'

/** Whole words of a file name, so `author.ts` and `tokenizer.ts` stay out. */
const CREDENTIAL_WORDS: ReadonlySet<string> = new Set([
  'auth',
  'oauth',
  'authentication',
  'authorization',
  'permission',
  'permissions',
  'secret',
  'secrets',
  'token',
  'tokens',
  'credential',
  'credentials',
])

/** Dependency manifests. Lockfiles are generated (pr-files/generated-files.ts). */
const MANIFESTS: ReadonlySet<string> = new Set([
  'package.json',
  'pyproject.toml',
  'cargo.toml',
  'go.mod',
  'gemfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'packages.config',
  'directory.packages.props',
])

const PIPELINE = /^azure-pipelines.*\.ya?ml$/
const REQUIREMENTS = /^requirements.*\.txt$/
const PROJECT_FILE = /\.(?:cs|fs|vb)proj$/
const INFRASTRUCTURE = /^dockerfile|\.dockerfile$|\.(?:tf|tfvars|bicep)$/

export function sensitiveKind(path: string): SensitiveKind | null {
  const folders = path.split('/')
  const original = folders.pop() ?? ''
  const name = original.toLowerCase()
  const inFolder = (folder: string) => folders.some((entry) => entry.toLowerCase() === folder)
  if (/(?:^|\/)\.github\/workflows\//.test(path) || PIPELINE.test(name)) return 'pipeline'
  if (inFolder('migrations') || name.endsWith('.sql')) return 'database'
  if (MANIFESTS.has(name) || REQUIREMENTS.test(name) || PROJECT_FILE.test(name)) {
    return 'dependencies'
  }
  if (INFRASTRUCTURE.test(name)) return 'infrastructure'
  return wordsOf(original).some((word) => CREDENTIAL_WORDS.has(word)) ? 'credentials' : null
}

/** `refreshAuthToken.ts` → refresh, auth, token, ts. */
function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
}
