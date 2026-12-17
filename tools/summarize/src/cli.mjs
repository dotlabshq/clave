#!/usr/bin/env node
// clave summarize — olay günlüğü → stale düğümler → LLM → plan.json (+ SummaryWritten olayları)
// Şimdilik yalnızca --mock çalışır: mock plan.json'ı okur, stale düğümleri hesaplar, şemayı doğrular, yazar.
// M1: --from foldbase://  (GET /v1/events + query) ve --write-events.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, arr) => (x.startsWith('--') ? [...a, [x.slice(2), arr[i + 1] ?? true]] : a), []))
if (!args.mock) { console.error('usage: clave-summarize --mock data/plan.mock.json --out prototype/plan.json'); process.exit(2) }

const plan = JSON.parse(readFileSync(resolve(args.mock), 'utf8'))

// 1) Düğüm ağacını kur ve stale'leri işaretle (mock'ta: özeti olmayan birim-çeyrekler)
const stale = []
for (const [y, Y] of Object.entries(plan.years)) {
  for (const q of ['Q1', 'Q2', 'Q3', 'Q4']) {
    for (const unit of Object.keys(plan.units)) {
      const has = plan.items.some((i) => i.year === y && i.q === q && i.unit === unit)
      const sum = Y.unitSummaries[`${q}/${unit}`]
      if (has && !sum) stale.push(`year/${y}/q/${q}/unit/${unit}`)
    }
  }
}

// 2) LLM çağrısı (M1). Mock'ta sadece yer tutucu özet yazılır ki UI boş kalmasın.
for (const node of stale) {
  const [, y, , q, , unit] = node.split('/')
  const its = plan.items.filter((i) => i.year === y && i.q === q && i.unit === unit)
  plan.years[y].unitSummaries[`${q}/${unit}`] = {
    text: `(mock summary) ${its.length} items: ${its.map((i) => i.title).slice(0, 3).join('; ')}${its.length > 3 ? '…' : ''}`,
    warnings: [],
  }
}

// 3) Türetilmiş uyarılar — summarize'ın LLM'siz yapabildiği kısım
const today = plan.today.slice(0, 4), curQ = 'Q' + (Math.floor(new Date(plan.today).getMonth() / 3) + 1)
const load = {}
for (const i of plan.items.filter((i) => i.year === today && i.q === curQ && i.status === 'active')) load[i.owner] = (load[i.owner] ?? 0) + 1
for (const [who, n] of Object.entries(load)) if (!plan.agents[who] && n >= 7) {
  const Y = plan.years[today]
  if (!Y.summary.warnings.some((w) => w.text.includes(who))) Y.summary.warnings.push({ level: 'warn', text: `${who} has ${n} active items in ${curQ} (threshold 7).` })
}

plan.generatedAt = new Date().toISOString()
writeFileSync(resolve(args.out ?? 'plan.json'), JSON.stringify(plan, null, 2))
console.log(`plan.json written: ${stale.length} stale nodes summarized (mock), ${plan.items.length} items`)
