#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { main } from './main.ts'

// The build copies the interface next to this file: dist/cli.js and dist/web/.
const webRoot = fileURLToPath(new URL('./web/', import.meta.url))

if (!existsSync(join(webRoot, 'index.html'))) {
  process.stderr.write(`azdiffs is missing its interface files (expected ${webRoot}).\n`)
  process.exitCode = 1
} else {
  await main({ argv: process.argv.slice(2), webRoot })
}
