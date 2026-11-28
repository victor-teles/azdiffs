// Builds the extension for each browser into dist/<browser>/, ready for "Load unpacked"
// (Chrome) or "Load Temporary Add-on" (Firefox). With --zip, also packs dist/azdiffs-<browser>-<version>.zip
// for the stores.

import { mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createManifest, ICON_SIZES, TARGETS } from '../src/manifest.ts'
import { iconPng } from './icon.ts'

const root = resolve(import.meta.dir, '..')
const dist = join(root, 'dist')
const zip = process.argv.includes('--zip')
const { version } = (await Bun.file(join(root, 'package.json')).json()) as { version: string }

await rm(dist, { recursive: true, force: true })

for (const target of TARGETS) {
  const outdir = join(dist, target)
  const result = await Bun.build({
    entrypoints: [join(root, 'src/background.ts'), join(root, 'src/options.ts')],
    outdir,
    target: 'browser',
    // Classic scripts: a Chrome service worker and a Firefox event page both load them.
    format: 'iife',
    // Readable output: store reviewers read the submitted code.
    minify: false,
  })
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }

  await Bun.write(join(outdir, 'options.html'), Bun.file(join(root, 'src/options.html')))
  await Bun.write(join(outdir, 'options.css'), Bun.file(join(root, 'src/options.css')))
  await mkdir(join(outdir, 'icons'), { recursive: true })
  for (const size of ICON_SIZES) {
    await Bun.write(join(outdir, 'icons', `icon-${size}.png`), iconPng(size))
  }
  await Bun.write(
    join(outdir, 'manifest.json'),
    `${JSON.stringify(createManifest(target, version), null, 2)}\n`,
  )

  if (zip) {
    const archive = join(dist, `azdiffs-${target}-${version}.zip`)
    const packed = Bun.spawnSync(['zip', '-qrX', archive, '.'], { cwd: outdir })
    if (packed.exitCode !== 0) {
      console.error(packed.stderr.toString())
      process.exit(1)
    }
    console.log(`Packed ${archive}`)
  } else {
    console.log(`Built ${outdir}`)
  }
}
