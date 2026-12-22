// Kabul (ROADMAP M1): mock → seed → foldbase → /plan.json, mock'la aynı plan.
// Gerçek foldbase'e karşı (just infra); FOLDBASE_* yoksa atlanır. Her koşu kendi tenant'ında.
// Bilerek farklı olanlar: iş id'leri (wi-/ap- öneki), journal (olaylardan türetilir),
// zamana bağlı alanlar (generatedAt, today, commit, agent hb) ve kimin çalıştığı (ADR-0015: seed'de kişi ve pencere yok).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { foldbaseFromEnv } from './foldbase'
import { buildPlan } from './plan'
import { seed } from './seed'

const ready = !!(process.env.FOLDBASE_SERVICE_URL && process.env.CLAVE_API_AUTH_SECRET)
const stamp = Date.now()
const mock = JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/plan.mock.json', import.meta.url)), 'utf8'))

describe.skipIf(!ready)('plan.json read model\'den (gerçek foldbase)', () => {
  const source = foldbaseFromEnv()
  const fb = () => source(`api-test-${stamp}`)
  let plan: Awaited<ReturnType<typeof buildPlan>>
  // Yük (ADR-0016) içinde bulunulan döneme göre hesaplanır: mock'un çeyreği geçince `used` karşılaştırılmaz, kapasite kalır.
  const quarter = (d: string) => `${d.slice(0, 4)}/${Math.floor((Number(d.slice(5, 7)) - 1) / 3)}`
  const sameQuarter = <T extends { load?: { used: number; capacity: number } }>(x: T): T =>
    x.load && quarter(plan.today) !== quarter(mock.today) ? { ...x, load: { capacity: x.load.capacity } as never } : x

  beforeAll(async () => {
    const r = await seed(mock, fb())
    expect(r.skipped).toBe(false)
    plan = await buildPlan(fb())
  }, 60_000)

  it('ikinci seed hiçbir şey yazmaz (olay günlüğü yalnız eklemeli)', async () => {
    expect(await seed(mock, fb())).toEqual({ skipped: true, events: 0 })
  })

  it('org yapısı aynı', () => {
    expect(plan.units).toEqual(mock.units)
    expect(plan.leads).toEqual(mock.leads)
    expect(plan.lines).toEqual(mock.lines)
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'tr')
    expect(plan.projects.map(sameQuarter)).toEqual([...mock.projects].sort(byName).map(sameQuarter))
    expect(plan.people).toEqual(mock.people)
  })

  it('yıllar aynı: hedefler, özetler, çeyrek hücreleri, birim özetleri', () => {
    expect(plan.years).toEqual(mock.years)
  })

  it('agent\'lar aynı (heartbeat seed anına göre)', () => {
    const strip = (a: Record<string, { hb?: string; person?: string }>) =>
      Object.fromEntries(Object.entries(a).map(([k, { hb, person, ...v }]) => [k, sameQuarter(v)]))
    expect(strip(plan.agents as never)).toEqual(strip(mock.agents))
    for (const a of Object.values(plan.agents)) expect(a.hb).toMatch(/ ago$/)
  })

  it('işler aynı ve aynı sırada; onaylar üst işlerine bağlı', () => {
    const idOf = (i: { id: string; type: string }) => (i.type === 'approval' ? `ap-${i.id}` : `wi-${i.id}`)
    const expected = mock.items.map(({ journal, working, ...i }: Record<string, unknown> & { id: string; type: string; approvalOf?: string }) => ({
      ...i,
      id: idOf(i),
      ...(i.approvalOf ? { approvalOf: `wi-${i.approvalOf}` } : {}),
      ...(i.agent ? { agent: { ...(i.agent as object), run: `run-${String((i.agent as { run: string }).run).replace(/^run[_-]/, '')}` } } : {}),
    }))
    const actual = plan.items.map(({ journal, ...i }) => i)
    expect(actual).toEqual(expected.map((i: Record<string, unknown>) => expect.objectContaining(i)))
    expect(actual).toHaveLength(mock.items.length)
  })

  it('iş günlüğü stream geçmişinden; plan.json son satırları, ayrıntı tamamını (ADR-0017)', async () => {
    const all = ['created', 'assigned to UI-Agent, reviewer: Elena R.', 'set status to "in progress"', 'claimed, run-9f3a started', 'progress 62%']
    const b406 = plan.items.find((i) => i.id === 'wi-b-406')! as { journal: Array<{ what: string }>; journalCount?: number }
    expect(b406.journal.map((j) => j.what)).toEqual(all.slice(-3))
    expect(b406.journalCount).toBe(all.length)
    const one = await buildPlan(fb(), Date.now(), undefined, undefined, { only: 'wi-b-406' })
    expect(one.items).toHaveLength(1)
    expect((one.items[0]!.journal as Array<{ what: string }>).map((j) => j.what)).toEqual(all)
  })

  it('döngüler aynı, çalışma zamanları dahil', () => {
    expect(plan.loops).toEqual(mock.loops)
  })
})
