// Merge conflicts of the small pull request (Plan 013), shaped like a live answer (2026-11-28):
// camelCase enums, no resolution status keys while unresolved, `resolution: {}`, blob sizes 0.
// Hand-written content: no real organization or code.

const blobId = (seed: string) => seed.repeat(40 / seed.length)

export const CONFLICT_BLOB_IDS = {
  settingsBase: blobId('a1'),
  settingsSource: blobId('a2'),
  settingsTarget: blobId('a3'),
  windowsBase: blobId('b1'),
  windowsSource: blobId('b2'),
  windowsTarget: blobId('b3'),
  changelogSource: blobId('c2'),
  changelogTarget: blobId('c3'),
  legacyBase: blobId('d1'),
  legacySource: blobId('d2'),
  notesBase: blobId('e1'),
  notesTarget: blobId('e3'),
  renamed: blobId('f1'),
  lockBase: blobId('1a'),
  lockSource: blobId('1b'),
  lockTarget: blobId('1c'),
  logoBase: blobId('0a'),
  logoSource: blobId('0b'),
  logoTarget: blobId('0c'),
} as const

const SETTINGS_BASE = [
  '# App settings shared by every environment',
  'name=fixture',
  'log_level=info',
  'timeout_seconds=30',
  'api_url=https://api.example.test',
  'retries=3',
  'cache=enabled',
  'region=westeurope',
  'feature_flags=none',
]

const lines = (list: string[], eol = '\n') => `${list.join(eol)}${eol}`
const swap = (list: string[], changes: Record<string, string>) =>
  list.map((line) => changes[line.split('=')[0] ?? ''] ?? line)

export const SETTINGS = {
  base: lines(SETTINGS_BASE),
  source: lines(
    swap(SETTINGS_BASE, {
      name: 'name=fixture-app',
      api_url: 'api_url=https://api.example.test/v2',
      retries: 'retries=5',
    }),
  ),
  target: lines(
    swap(SETTINGS_BASE, {
      log_level: 'log_level=debug',
      api_url: 'api_url=https://dev-api.example.test',
      feature_flags: 'feature_flags=dev-banner',
    }),
  ),
}

/** The settings file after: combine lines 2–3, then dev's api_url with the feature's retries. */
export const SETTINGS_RESOLVED = lines(
  swap(SETTINGS_BASE, {
    name: 'name=fixture-app',
    log_level: 'log_level=debug',
    api_url: 'api_url=https://dev-api.example.test',
    retries: 'retries=5',
    feature_flags: 'feature_flags=dev-banner',
  }),
)

export const WINDOWS = {
  base: lines(['line one', 'welcome_message=Hello', 'line three'], '\r\n'),
  source: lines(['line one', 'welcome_message=Hello, new login', 'line three'], '\r\n'),
  target: lines(['line one', 'welcome_message=Hello from dev', 'line three'], '\r\n'),
}

/** A lockfile-shaped file: one entry per package with its version. */
const lockfile = (packages: number, version: (index: number) => string) => {
  const entries = Array.from({ length: packages }, (_, index) => [
    `    "node_modules/fixture-${index}": {`,
    `      "version": "${version(index)}",`,
    `      "resolved": "https://registry.example.test/fixture-${index}-${version(index)}.tgz"`,
    '    },',
  ]).flat()
  return lines(['{', '  "packages": {', ...entries, '  }', '}'])
}

/**
 * package-lock.json changed on both sides: the feature bumps every 7th package, main every 7th
 * and every 11th, so each 7th package is a conflict of its own. 600 packages: 86 conflicts,
 * more than the editor draws at first, in a file large enough for the anchored line diff.
 */
export const LOCKFILE = {
  conflicts: Math.ceil(600 / 7),
  base: lockfile(600, () => '1.0.0'),
  source: lockfile(600, (index) => (index % 7 === 0 ? '2.0.0' : '1.0.0')),
  target: lockfile(600, (index) => (index % 7 === 0 || index % 11 === 0 ? '3.0.0' : '1.0.0')),
}

/** A lockfile conflict (not in `conflicts()`: tests add it on their own). */
export function lockfileConflict(
  conflictId: number,
  path: string,
  source: string,
  target: string,
): Record<string, unknown> {
  return {
    conflictId,
    conflictPath: path,
    conflictType: 'editEdit',
    mergeBaseCommit: { commitId: 'c'.repeat(40) },
    mergeSourceCommit: { commitId: source },
    mergeTargetCommit: { commitId: target },
    mergeOrigin: {},
    resolution: {},
    baseBlob: blob(CONFLICT_BLOB_IDS.lockBase),
    sourceBlob: blob(CONFLICT_BLOB_IDS.lockSource),
    targetBlob: blob(CONFLICT_BLOB_IDS.lockTarget),
  }
}

export const CONFLICT_BLOBS: Readonly<Record<string, string | Uint8Array>> = {
  [CONFLICT_BLOB_IDS.lockBase]: LOCKFILE.base,
  [CONFLICT_BLOB_IDS.lockSource]: LOCKFILE.source,
  [CONFLICT_BLOB_IDS.lockTarget]: LOCKFILE.target,
  [CONFLICT_BLOB_IDS.settingsBase]: SETTINGS.base,
  [CONFLICT_BLOB_IDS.settingsSource]: SETTINGS.source,
  [CONFLICT_BLOB_IDS.settingsTarget]: SETTINGS.target,
  [CONFLICT_BLOB_IDS.windowsBase]: WINDOWS.base,
  [CONFLICT_BLOB_IDS.windowsSource]: WINDOWS.source,
  [CONFLICT_BLOB_IDS.windowsTarget]: WINDOWS.target,
  [CONFLICT_BLOB_IDS.changelogSource]: '# Changelog\n\n- feature: new login flow\n',
  [CONFLICT_BLOB_IDS.changelogTarget]: '# Changelog\n\n- dev: deployed banner flag\n',
  [CONFLICT_BLOB_IDS.legacyBase]: 'Legacy integration notes.\nendpoint=/v1/legacy\n',
  [CONFLICT_BLOB_IDS.legacySource]: 'Legacy integration notes.\nendpoint=/v2/legacy\n',
  [CONFLICT_BLOB_IDS.notesBase]: 'Old notes kept for reference.\nowner=team-a\n',
  [CONFLICT_BLOB_IDS.notesTarget]: 'Old notes kept for reference.\nowner=team-dev\n',
  [CONFLICT_BLOB_IDS.renamed]: 'Shared notes.\n',
  [CONFLICT_BLOB_IDS.logoBase]: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]),
  [CONFLICT_BLOB_IDS.logoSource]: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 2]),
  [CONFLICT_BLOB_IDS.logoTarget]: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 3]),
}

const blob = (objectId: string) => ({ objectId, size: 0 })

/** The conflicts of a merge of `source` into `target` (commit ids). */
export function conflicts(source: string, target: string): Record<string, unknown>[] {
  const commits = {
    mergeBaseCommit: { commitId: 'c'.repeat(40) },
    mergeSourceCommit: { commitId: source },
    mergeTargetCommit: { commitId: target },
    mergeOrigin: {},
    resolution: {},
  }
  const ids = CONFLICT_BLOB_IDS
  return [
    {
      conflictId: 1,
      conflictPath: '/notes/a.txt',
      conflictType: 'rename1to2',
      ...commits,
      baseBlob: blob(ids.renamed),
      sourceBlob: blob(ids.renamed),
      targetBlob: blob(ids.renamed),
      sourceNewPath: '/notes/feature-notes.txt',
      targetNewPath: '/notes/main-notes.txt',
    },
    {
      conflictId: 2,
      conflictPath: '/config/settings.conf',
      conflictType: 'editEdit',
      ...commits,
      baseBlob: blob(ids.settingsBase),
      sourceBlob: blob(ids.settingsSource),
      targetBlob: blob(ids.settingsTarget),
    },
    {
      conflictId: 3,
      conflictPath: '/windows.txt',
      conflictType: 'editEdit',
      ...commits,
      baseBlob: blob(ids.windowsBase),
      sourceBlob: blob(ids.windowsSource),
      targetBlob: blob(ids.windowsTarget),
    },
    {
      conflictId: 4,
      conflictPath: '/legacy.txt',
      conflictType: 'editDelete',
      ...commits,
      baseBlob: blob(ids.legacyBase),
      sourceBlob: blob(ids.legacySource),
    },
    {
      conflictId: 5,
      conflictPath: '/old-notes.txt',
      conflictType: 'deleteEdit',
      ...commits,
      baseBlob: blob(ids.notesBase),
      targetBlob: blob(ids.notesTarget),
    },
    {
      conflictId: 6,
      conflictPath: '/CHANGELOG.md',
      conflictType: 'addAdd',
      ...commits,
      sourceBlob: blob(ids.changelogSource),
      targetBlob: blob(ids.changelogTarget),
    },
    {
      conflictId: 7,
      conflictPath: '/assets/logo.png',
      conflictType: 'editEdit',
      ...commits,
      baseBlob: blob(ids.logoBase),
      sourceBlob: blob(ids.logoSource),
      targetBlob: blob(ids.logoTarget),
    },
    {
      // Renamed differently AND edited differently: left to Azure DevOps.
      conflictId: 8,
      conflictPath: '/docs/guide.md',
      conflictType: 'rename1to2',
      ...commits,
      baseBlob: blob(ids.renamed),
      sourceBlob: blob(ids.changelogSource),
      targetBlob: blob(ids.changelogTarget),
      sourceNewPath: '/docs/feature-guide.md',
      targetNewPath: '/docs/main-guide.md',
    },
  ]
}
