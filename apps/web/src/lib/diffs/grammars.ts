// The syntax grammars azdiffs ships. The build points the diff engine's `shiki/langs`
// import at this module (see vite.config.ts), so only these grammars are emitted, each
// as its own chunk loaded the first time a file needs it. Keep this module free of
// other imports: the diff engine loads it lazily.
type GrammarLoader = () => Promise<{ default: unknown[] }>

/** [names the engine may ask for (the grammar name first, then aliases), loader]. */
const GRAMMARS: readonly (readonly [readonly string[], GrammarLoader])[] = [
  [['typescript', 'ts', 'cts', 'mts'], () => import('@shikijs/langs/typescript')],
  [['tsx'], () => import('@shikijs/langs/tsx')],
  [['javascript', 'js', 'cjs', 'mjs'], () => import('@shikijs/langs/javascript')],
  [['jsx'], () => import('@shikijs/langs/jsx')],
  [['json'], () => import('@shikijs/langs/json')],
  [['jsonc'], () => import('@shikijs/langs/jsonc')],
  [['json5'], () => import('@shikijs/langs/json5')],
  [['css'], () => import('@shikijs/langs/css')],
  [['scss'], () => import('@shikijs/langs/scss')],
  [['less'], () => import('@shikijs/langs/less')],
  [['html'], () => import('@shikijs/langs/html')],
  [['xml'], () => import('@shikijs/langs/xml')],
  [['markdown', 'md'], () => import('@shikijs/langs/markdown')],
  [['yaml', 'yml'], () => import('@shikijs/langs/yaml')],
  [['toml'], () => import('@shikijs/langs/toml')],
  [['ini'], () => import('@shikijs/langs/ini')],
  [['properties'], () => import('@shikijs/langs/properties')],
  [['dotenv'], () => import('@shikijs/langs/dotenv')],
  [['shellscript', 'bash', 'sh', 'shell', 'zsh'], () => import('@shikijs/langs/shellscript')],
  [['powershell', 'ps', 'ps1'], () => import('@shikijs/langs/powershell')],
  [['bat', 'batch', 'cmd'], () => import('@shikijs/langs/bat')],
  [['csharp', 'c#', 'cs'], () => import('@shikijs/langs/csharp')],
  [['fsharp', 'f#', 'fs'], () => import('@shikijs/langs/fsharp')],
  [['vb'], () => import('@shikijs/langs/vb')],
  [['razor'], () => import('@shikijs/langs/razor')],
  [['java'], () => import('@shikijs/langs/java')],
  [['kotlin', 'kt', 'kts'], () => import('@shikijs/langs/kotlin')],
  [['groovy'], () => import('@shikijs/langs/groovy')],
  [['scala'], () => import('@shikijs/langs/scala')],
  [['go'], () => import('@shikijs/langs/go')],
  [['rust', 'rs'], () => import('@shikijs/langs/rust')],
  [['python', 'py'], () => import('@shikijs/langs/python')],
  [['php'], () => import('@shikijs/langs/php')],
  [['c'], () => import('@shikijs/langs/c')],
  [['cpp', 'c++'], () => import('@shikijs/langs/cpp')],
  [['swift'], () => import('@shikijs/langs/swift')],
  [['dart'], () => import('@shikijs/langs/dart')],
  [['lua'], () => import('@shikijs/langs/lua')],
  [['sql'], () => import('@shikijs/langs/sql')],
  [['graphql', 'gql'], () => import('@shikijs/langs/graphql')],
  [['protobuf', 'proto'], () => import('@shikijs/langs/proto')],
  [['dockerfile', 'docker'], () => import('@shikijs/langs/docker')],
  [['makefile', 'make'], () => import('@shikijs/langs/makefile')],
  [['cmake'], () => import('@shikijs/langs/cmake')],
  [['hcl'], () => import('@shikijs/langs/hcl')],
  [['terraform', 'tf', 'tfvars'], () => import('@shikijs/langs/terraform')],
  [['bicep'], () => import('@shikijs/langs/bicep')],
  [['vue'], () => import('@shikijs/langs/vue')],
  [['svelte'], () => import('@shikijs/langs/svelte')],
  [['diff'], () => import('@shikijs/langs/diff')],
]

/** The `shiki/langs` surface the diff engine reads: language name → grammar loader. */
export const bundledLanguages: Record<string, GrammarLoader> = Object.fromEntries(
  GRAMMARS.flatMap(([names, loader]) => names.map((name) => [name, loader] as const)),
)
