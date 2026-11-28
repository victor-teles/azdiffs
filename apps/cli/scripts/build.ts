// Bundles the CLI for Node and copies the built interface next to it.
// This script runs under Bun; its output (dist/cli.js) must run under plain Node.
// With --e2e it writes dist-e2e/ from the web app's e2e build (apps/web/dist-e2e), so
// end-to-end builds never mix into the published dist/.
import { chmod, cp, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

const outName = process.argv.includes('--e2e') ? 'dist-e2e' : 'dist'
const packageDir = join(import.meta.dirname, '..')
const distDir = join(packageDir, outName)
const webDist = join(packageDir, '..', 'web', outName)
const outFile = join(distDir, 'cli.js')

await rm(distDir, { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: [join(packageDir, 'src', 'cli.ts')],
  outdir: distDir,
  naming: 'cli.js',
  target: 'node',
  format: 'esm',
  minify: { syntax: true, whitespace: false, identifiers: false },
  sourcemap: 'none',
  packages: 'bundle',
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

const bundle = await readFile(outFile, 'utf8')
if (!bundle.startsWith('#!/usr/bin/env node\n')) {
  console.error(`${outName}/cli.js lost its #!/usr/bin/env node first line`)
  process.exit(1)
}
for (const forbidden of ['Bun.', 'import.meta.dir', 'bun:']) {
  if (bundle.includes(forbidden)) {
    console.error(`${outName}/cli.js references the Bun-only API "${forbidden}"`)
    process.exit(1)
  }
}
await chmod(outFile, 0o755)

const webIndex = await stat(join(webDist, 'index.html')).catch(() => null)
if (webIndex === null) {
  console.error(`Build the interface first: ${webDist}/index.html is missing`)
  process.exit(1)
}
await cp(webDist, join(distDir, 'web'), { recursive: true })

console.log(`Built ${outFile} and copied the interface to ${join(distDir, 'web')}`)
