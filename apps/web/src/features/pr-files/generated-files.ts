// Files that are produced by tools rather than written by people: shown collapsed with
// a "Generated file" note. The one place this list lives (pure).

const GENERATED_NAMES: ReadonlySet<string> = new Set([
  'bun.lock',
  'bun.lockb',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'cargo.lock',
  'packages.lock.json',
  'composer.lock',
  'gemfile.lock',
  'poetry.lock',
])

const GENERATED_SUFFIXES: readonly string[] = [
  '.lock',
  '.min.js',
  '.min.css',
  '.snap',
  '.designer.cs',
  '.g.cs',
  '.g.i.cs',
]

const GENERATED_DIRECTORIES: ReadonlySet<string> = new Set(['dist', 'node_modules'])

/** Whether a repository path (with or without a leading `/`) names a generated file. */
export function isGeneratedFile(path: string): boolean {
  const segments = path.replace(/^\/+/, '').split('/')
  const name = (segments.at(-1) ?? '').toLowerCase()
  if (name.length === 0) return false
  if (GENERATED_NAMES.has(name)) return true
  if (GENERATED_SUFFIXES.some((suffix) => name.endsWith(suffix) && name.length > suffix.length)) {
    return true
  }
  return segments.slice(0, -1).some((directory) => GENERATED_DIRECTORIES.has(directory))
}
