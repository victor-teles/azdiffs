// A fictional search change for the review guide (Plan 021) and what the fake AI tool
// answers about it. Clearing the filters loses the selected workspace, and a slow search
// can replace a newer one; update 3 fixes the first. A one-file backend change, a lockfile
// and an image go with it. No real organization, person, or code.

const lines = (name: string, count: number, changes: Record<number, string> = {}): string =>
  `${Array.from({ length: count }, (_, index) => changes[index + 1] ?? `// ${name}, line ${index + 1}`).join('\n')}\n`

const OLD_FILTERS = {
  1: "import { defaultFilters, type Filters } from './defaults'",
  40: 'export function bindFilters(setFilters: (next: Filters) => void, filters: Filters) {',
  44: '}',
}
const NEW_FILTERS = {
  ...OLD_FILTERS,
  41: '  return {',
  42: '    clear: () => setFilters(defaultFilters),',
  43: '  }',
}
const FIXED_FILTERS = {
  ...NEW_FILTERS,
  42: '    clear: () => setFilters({ ...defaultFilters, workspace: filters.workspace }),',
}

export const SEARCH_PATHS = {
  load: 'packages/search/src/features/results/load-results.ts',
  audit: 'services/audit/src/write-entry.ts',
  test: 'packages/search/tests/clear-filters.test.ts',
  empty: 'packages/search/src/features/results/components/EmptyResults.tsx',
  filters: 'packages/search/src/features/results/filters.ts',
  lock: 'bun.lock',
  image: 'docs/empty-results.png',
} as const

export const SEARCH_BLOBS: Readonly<Record<string, string | Uint8Array>> = {
  'search-filters-old': lines('filters', 70, OLD_FILTERS),
  'search-filters-v2': lines('filters', 70, NEW_FILTERS),
  'search-filters-v3': lines('filters', 70, FIXED_FILTERS),
  'search-load-old': lines('load', 50, {
    20: '  show(await request(query, controller.signal))',
  }),
  'search-load-new': lines('load', 50, {
    20: '  const response = await request(query)',
    21: '  show(await response.json())',
  }),
  'search-empty-old': lines('empty', 20),
  'search-empty-new': lines('empty', 20, {
    12: '      <button onClick={clear}>Clear filters</button>',
  }),
  'search-test': lines('test', 8, { 3: "test('clearing the filters shows every result', () => {" }),
  'search-audit-old': lines('audit', 12, { 6: '  await append(entry)' }),
  'search-audit-new': lines('audit', 12, { 6: '  await append({ ...entry, reason })' }),
  'search-lock-old': '# fixture lockfile\nlockfileVersion: 1\n',
  'search-lock-new': '# fixture lockfile\nlockfileVersion: 2\n',
  'search-image': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
}

/** The files of the search change at an update: `[path, change type, blob, old blob]`. */
export function searchFiles(
  iteration: number,
  compareTo: number,
): [path: string, changeType: string, blob: string, oldBlob?: string][] {
  const filters = iteration >= 3 ? 'search-filters-v3' : 'search-filters-v2'
  if (compareTo > 0) return [[SEARCH_PATHS.filters, 'edit', filters, 'search-filters-v2']]
  return [
    [SEARCH_PATHS.filters, 'edit', filters, 'search-filters-old'],
    [SEARCH_PATHS.load, 'edit', 'search-load-new', 'search-load-old'],
    [SEARCH_PATHS.empty, 'edit', 'search-empty-new', 'search-empty-old'],
    [SEARCH_PATHS.test, 'add', 'search-test'],
    [SEARCH_PATHS.audit, 'edit', 'search-audit-new', 'search-audit-old'],
    [SEARCH_PATHS.lock, 'edit', 'search-lock-new', 'search-lock-old'],
    [SEARCH_PATHS.image, 'add', 'search-image'],
  ]
}

const LOSES_WORKSPACE = {
  step: 'clear',
  category: 'bug',
  impact: 'high',
  title: 'Clearing the filters moves Ana to another workspace',
  example: 'Ana works in Finance. The default workspace is Sales. Her search finds nothing.',
  trace: [
    { text: 'Ana presses Clear filters', value: 'workspace: Finance' },
    { text: 'Every filter gets its default value', value: 'workspace: Sales' },
    { text: 'The page searches again', value: '120 results of Sales' },
  ],
  expected: 'All results of Finance',
  actual: 'All results of Sales',
  evidence: { side: 'additions', line: 42, quote: 'clear: () => setFilters(defaultFilters),' },
  fix: 'Keep `filters.workspace` when the filters are cleared.',
  replacement: '    clear: () => setFilters({ ...defaultFilters, workspace: filters.workspace }),',
  comment:
    'Clearing the filters also resets the workspace. Can `clear` keep `filters.workspace`? See #12 and @ana.',
}

const STALE_RESULTS = {
  step: 'load',
  category: 'bug',
  impact: 'medium',
  title: 'A slow search replaces newer results',
  example: 'Ana types "inv", then "invoice". The first search takes 3 s, the second 1 s.',
  trace: [
    { text: 'The answer to "invoice" arrives', value: '4 results' },
    { text: 'The answer to "inv" arrives and is shown', value: '90 results' },
  ],
  expected: '4 results for "invoice"',
  actual: '90 results for "inv"',
  evidence: {
    side: 'deletions',
    line: 20,
    quote: 'show(await request(query, controller.signal))',
  },
  fix: 'Pass `controller.signal` to `request` again.',
  comment: 'The signal is no longer passed on. Can a slow search still replace a newer one?',
}

/** A question, and without a comment: the page words one. */
const FOCUS_IS_LOST = {
  step: 'empty',
  category: 'bug',
  impact: 'medium',
  title: 'The keyboard focus goes back to the top of the page',
  example: 'Ana uses only the keyboard and her search finds nothing.',
  trace: [
    { text: 'Ana presses Enter on Clear filters', value: 'focus: the button' },
    { text: 'The results replace the button', value: 'focus: none' },
  ],
  expected: 'The next Tab goes to the first result',
  actual: 'The next Tab goes to the page menu',
  evidence: {
    side: 'additions',
    line: 12,
    quote: '<button onClick={clear}>Clear filters</button>',
  },
  assumes: 'The page moves the focus nowhere else after a search.',
  fix: 'Move the focus to the list of results.',
}

const SEARCH_GROUP = {
  title: 'Recover from an empty search',
  question: 'When a search has no matches, can the user clear the filters and see results again?',
  cases: [
    {
      when: 'A search finds nothing',
      before: 'An empty page',
      after: 'A button clears the filters',
      change: 'better',
      evidence: { step: 'empty', ...FOCUS_IS_LOST.evidence },
    },
    {
      when: 'Another workspace is selected and the filters are cleared',
      before: 'Not possible',
      after: 'The default workspace is selected',
      change: 'worse',
      evidence: { step: 'clear', ...LOSES_WORKSPACE.evidence },
    },
    {
      when: 'A search finds something',
      before: 'Shows the results',
      after: 'Shows the results',
      change: 'same',
    },
  ],
  tryIt: 'Search for a word that does not exist, then press Clear filters.',
  steps: [
    {
      id: 'empty',
      label: 'Empty state',
      path: SEARCH_PATHS.empty,
      reason: 'Offers a button that resets the filters.',
    },
    {
      id: 'clear',
      label: 'Clear filters',
      path: SEARCH_PATHS.filters,
      reason: 'Resets the filters, which also hold the selected workspace.',
    },
    {
      id: 'load',
      label: 'Reload results',
      path: SEARCH_PATHS.load,
      reason: 'Runs the search again with the new filters.',
    },
    {
      id: 'test',
      label: 'Reset test',
      path: SEARCH_PATHS.test,
      reason: 'Describes the reset of one filter.',
    },
  ],
  links: [
    { from: 'empty', to: 'clear', relation: 'calls' },
    { from: 'clear', to: 'load', relation: 'supplies' },
    { from: 'test', to: 'clear', relation: 'tests' },
  ],
}

/** One backend file: no relation to draw, no finding. */
const AUDIT_GROUP = {
  title: 'Record why an entry was written',
  question: 'Given an entry with a reason, does the stored line contain that reason?',
  steps: [
    {
      id: 'write',
      label: 'Write the entry',
      path: SEARCH_PATHS.audit,
      reason: 'Adds the reason to every stored line.',
    },
  ],
  links: [],
  findings: [],
}

/** Two behaviors and three findings; everything in it matches the changes of update 2. */
export const SEARCH_GUIDE = {
  groups: [
    { ...SEARCH_GROUP, findings: [FOCUS_IS_LOST, STALE_RESULTS, LOSES_WORKSPACE] },
    AUDIT_GROUP,
  ],
}

/** The same change with nothing to report. */
export const CLEAN_GUIDE = { groups: [{ ...SEARCH_GROUP, findings: [] }, AUDIT_GROUP] }

/**
 * An answer with mistakes: a path that does not exist, a repeated one, a relation to
 * nowhere, a wrong quote and a quote of an unchanged line. One finding is left.
 */
export const FLAWED_GUIDE = {
  groups: [
    {
      ...SEARCH_GROUP,
      steps: [
        ...SEARCH_GROUP.steps,
        { id: 'ghost', label: 'Invented', path: 'src/nowhere.ts', reason: 'Is not there.' },
        { id: 'again', label: 'Repeated', path: SEARCH_PATHS.load, reason: 'Is there twice.' },
      ],
      links: [...SEARCH_GROUP.links, { from: 'clear', to: 'ghost', relation: 'calls' }],
      findings: [
        LOSES_WORKSPACE,
        { ...STALE_RESULTS, evidence: { side: 'additions', line: 21, quote: 'show(everything)' } },
        {
          ...STALE_RESULTS,
          evidence: { side: 'additions', line: 22, quote: '// load, line 22' },
        },
      ],
    },
  ],
}

/** Every finding quotes something else than its line. */
export const UNVERIFIED_GUIDE = {
  groups: [
    {
      ...SEARCH_GROUP,
      findings: [
        { ...LOSES_WORKSPACE, evidence: { ...LOSES_WORKSPACE.evidence, quote: 'clear: null' } },
      ],
    },
  ],
}

/** Two lines of the whitespace scenario's retry.ts: a real change and a reindented one. */
export const WHITESPACE_GUIDE = {
  groups: [
    {
      title: 'Retry failed requests',
      question: 'Does a failed request run again after a delay?',
      steps: [
        {
          id: 'retry',
          label: 'Retry settings',
          path: 'src/client/retry.ts',
          reason: 'Holds the number of attempts and the delay.',
        },
        {
          id: 'backoff',
          label: 'Wait longer each time',
          path: 'src/client/backoff.ts',
          reason: 'Computes the delay of an attempt.',
        },
      ],
      links: [{ from: 'retry', to: 'backoff', relation: 'supplies' }],
      findings: [
        {
          ...STALE_RESULTS,
          step: 'retry',
          title: 'An indented line hides an edit',
          evidence: { side: 'additions', line: 10, quote: 'export const setting10 = 10' },
        },
      ],
    },
  ],
}

// --- stories (Plan 022) ---------------------------------------------------------------

const [EMPTY_STEP, CLEAR_STEP, LOAD_STEP, TEST_STEP] = SEARCH_GROUP.steps

const beat = (from: string, to: string, message: string, explain: string, extra: object = {}) => ({
  from,
  to,
  message,
  explain,
  outcome: 'none',
  ...extra,
})

const SEARCHES = beat('ana', 'page', 'Searches', 'Ana searches for a word that no result has.')

const SEARCH_STORY = {
  example: 'Ana searches for "invoices" in the Finance workspace and finds nothing',
  actors: [
    { id: 'ana', name: 'Ana', role: 'Looks for an invoice' },
    { id: 'page', name: 'Search page', role: 'Shows the results' },
    { id: 'search', name: 'Search service', role: 'Finds the results' },
  ],
  before: [
    SEARCHES,
    beat('page', 'ana', 'No results', 'The page is empty and offers no way back.', {
      outcome: 'bad',
    }),
  ],
  after: [
    SEARCHES,
    beat('page', 'ana', 'Offers a reset', 'The empty page has a Clear filters button.', {
      outcome: 'good',
      evidence: { step: 'empty', side: 'additions', line: 12, quote: FOCUS_IS_LOST.evidence.quote },
    }),
    beat('page', 'page', 'Resets', 'Every filter goes back to its first value.', {
      evidence: { step: 'clear', side: 'additions', line: 42, quote: 'clear: everything' },
    }),
    beat('page', 'search', 'Searches again', 'The page asks for results without filters.', {
      outcome: 'good',
      evidence: { step: 'clear', ...LOSES_WORKSPACE.evidence },
    }),
  ],
}

/**
 * Three behaviors: one with a story (whose third beat quotes a wrong line), one whose story
 * names an unknown actor, one without a story. Two items are left out.
 */
export const STORY_GUIDE = {
  groups: [
    {
      ...SEARCH_GROUP,
      steps: [EMPTY_STEP, CLEAR_STEP, TEST_STEP],
      links: [
        { from: 'empty', to: 'clear', relation: 'calls' },
        { from: 'test', to: 'clear', relation: 'tests' },
      ],
      findings: [LOSES_WORKSPACE],
      story: SEARCH_STORY,
    },
    {
      title: 'Show the newest results',
      question: 'When two searches overlap, does the list show the results of the last one?',
      steps: [LOAD_STEP],
      links: [],
      findings: [],
      story: { ...SEARCH_STORY, after: [SEARCHES, beat('ghost', 'ana', 'Appears', 'Who is it?')] },
    },
    AUDIT_GROUP,
  ],
}

const long = (count: number, word: string) => word.repeat(count).slice(0, count)

/** One behavior with every text at its longest, a story of four actors included. */
export const LONGEST_STORY_GUIDE = {
  groups: [
    {
      ...SEARCH_GROUP,
      title: long(100, 'Recuperaçãodepesquisas'),
      cases: ['better', 'worse', 'same', 'different'].map((change) => ({
        when: long(80, 'Quandoapesquisanãoencontra '),
        before: long(80, 'Mostraumapáginavazia '),
        after: long(80, 'Ofereceumcaminhodevolta '),
        change,
        evidence: { step: 'clear', ...LOSES_WORKSPACE.evidence },
      })),
      tryIt: long(320, 'Abra a página e pesquise '),
      findings: [
        {
          ...LOSES_WORKSPACE,
          title: long(120, 'Limparperdeaáreadetrabalho'),
          example: long(220, 'Ana trabalha em Financeiro '),
          trace: Array.from({ length: 5 }, () => ({
            text: long(130, 'Anaapertaolimparfiltrosdapágina '),
            value: long(48, 'áreadetrabalho:Financeiro'),
          })),
          expected: long(120, 'Resultadosdofinanceiro '),
          actual: long(120, 'Resultadosdevendas '),
          assumes: long(200, 'A página não escolhe a área '),
          fix: long(280, 'Mantenha `filters.workspace` '),
        },
      ],
      story: {
        example: long(200, 'Ana pesquisa faturas '),
        actors: ['a', 'b', 'c', 'd'].map((id) => ({
          id,
          name: long(20, 'Administradores'),
          role: long(32, 'Acompanha solicitações '),
        })),
        before: [
          beat('a', 'b', long(20, 'Mensagem'), long(110, 'Explicação simples ')),
          beat('d', 'a', long(20, 'Mensagem'), long(110, 'Explicação simples ')),
        ],
        after: [
          beat('a', 'a', long(20, 'Mensagem'), long(110, 'Explicação simples ')),
          beat('b', 'b', long(20, 'Mensagem'), long(110, 'Explicação simples ')),
          beat('d', 'd', long(20, 'Mensagem'), long(110, 'Explicação simples ')),
          beat('c', 'd', long(20, 'Mensagem'), long(110, 'Explicação simples '), {
            outcome: 'good',
          }),
        ],
      },
    },
  ],
}
