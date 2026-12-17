#!/usr/bin/env node
// Ortak plugin içeriğini (shared/SKILL.md ve shared/assets/) her platform klasörüne kopyalar.
// Kullanım: node plugins/build.mjs [--check]
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const SHARED = join(ROOT, 'shared')
const PLATFORMS = ['claude', 'codex', 'antigravity']
const CHECK = process.argv.includes('--check')

/** Verilen dizin altındaki tüm dosyaları göreli yollarıyla listeler. */
function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base))
    else out.push(relative(base, full))
  }
  return out
}

const pairs = []
const skillSrc = join(SHARED, 'SKILL.md')
for (const p of PLATFORMS) {
  pairs.push([skillSrc, join(ROOT, p, 'skills', 'clave', 'SKILL.md')])
}

const assetsDir = join(SHARED, 'assets')
for (const rel of listFiles(assetsDir)) {
  const src = join(assetsDir, rel)
  for (const p of PLATFORMS) {
    pairs.push([src, join(ROOT, p, 'assets', rel)])
  }
}

const drift = []
let written = 0

for (const [src, dst] of pairs) {
  const expected = readFileSync(src)
  const actual = existsSync(dst) ? readFileSync(dst) : null
  const same = actual !== null && expected.equals(actual)
  if (CHECK) {
    if (!same) drift.push(`${relative(ROOT, dst)} (${actual === null ? 'missing' : 'out of sync'})`)
  } else if (!same) {
    mkdirSync(dirname(dst), { recursive: true })
    writeFileSync(dst, expected)
    written++
  }
}

if (CHECK) {
  if (drift.length > 0) {
    console.error('plugins: out of sync (run `node plugins/build.mjs`):')
    for (const d of drift) console.error(`  - ${d}`)
    process.exit(1)
  }
  console.log(`plugins: up to date (${pairs.length} files across ${PLATFORMS.join(', ')})`)
} else {
  console.log(`plugins: synced ${pairs.length} files (${written} updated) across ${PLATFORMS.join(', ')}`)
}
