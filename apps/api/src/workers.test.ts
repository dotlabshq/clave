// Worker listesi (ADR-0015): görünürlük, aynı adlı pencereler ve kalabalık org (15 kişi, 150 pencere).
import { describe, expect, it } from 'vitest'
import { clientName, teamOf, workersOf, type Held, type SessionRow, type WorkersInput } from './workers'

const ses = (person: string, n: number, o: Partial<SessionRow> = {}): SessionRow => ({ person, agent: `claude@${person}`, worker: `wk-${person}-${n}`, project: 'clave', client: 'claude-code', topic: `konu ${n}`, startedAt: 1, lastSeen: 2, ...o })
const held = (person: string, n: number, item: string, o: Partial<Held> = {}): Held => ({ item, agent: `claude@${person}`, unit: 'x', waiting: false, person, worker: `wk-${person}-${n}`, project: 'clave', client: 'claude-code', ...o })
const run = (o: Partial<WorkersInput>, me = 'basri', manager = false) => workersOf({
  held: [], sessions: [], mine: (p) => p === me, manager, display: (p) => p.toUpperCase(), unitOf: (_a, p) => `takim-${p}`, ago: (t) => `${t}s`, ...o,
})

describe('workersOf', () => {
  it('başkasının penceresi: tuttuğu iş görünür; istemci, konu, son görülme ve boştaki penceresi görünmez', () => {
    const input = { held: [held('mehmet', 1, 'wi-1')], sessions: [ses('mehmet', 1), ses('mehmet', 2), ses('basri', 1)] }
    expect(run(input)).toEqual([
      { id: 'wk-mehmet-1', agent: 'claude@mehmet', person: 'MEHMET', unit: 'takim-mehmet', state: 'working', items: ['wi-1'], project: 'clave' },
      { id: 'wk-basri-1', agent: 'claude@basri', person: 'BASRI', unit: 'takim-basri', state: 'idle', items: [], project: 'clave', mine: true, client: 'claude-code', topic: 'konu 1', started: '1s', seen: '2s' },
    ])
    expect(run(input, 'ayse', true)).toHaveLength(3)   // yönetici hepsini
  })

  it('iki kişinin aynı adlı penceresi ve bir kişinin iki penceresi karışmaz', () => {
    const w = run({ held: [held('mehmet', 1, 'wi-1'), held('basri', 1, 'wi-2'), held('basri', 2, 'wi-3'), held('basri', 2, 'wi-4', { waiting: true })] })
    expect(w.map((x) => [x.id, x.person, x.state, x.items])).toEqual([
      ['wk-mehmet-1', 'MEHMET', 'working', ['wi-1']], ['wk-basri-1', 'BASRI', 'working', ['wi-2']], ['wk-basri-2', 'BASRI', 'working', ['wi-3', 'wi-4']],
    ])
    expect(run({ held: [held('basri', 1, 'wi-1', { waiting: true })] })[0]!.state).toBe('waiting')
  })

  it('anahtarsız (eski) claim agent başına tek satır; düşmüş oturum ve aynı worker\'ın eski oturumu sayılmaz', () => {
    expect(run({ held: [held('basri', 0, 'wi-1', { worker: '', person: '' })] })).toEqual([expect.objectContaining({ id: 'agent:claude@basri', person: 'basri', items: ['wi-1'] })])
    expect(run({ sessions: [ses('basri', 1, { lastSeen: null }), ses('basri', 2, { topic: 'eski', lastSeen: 5 }), ses('basri', 2, { topic: 'yeni', lastSeen: 9 })] }).map((w) => w.topic)).toEqual(['yeni'])
  })

  it('15 kişi, 150 pencere: üye başkalarından yalnız iş tutanları, yönetici hepsini görür', () => {
    const people = Array.from({ length: 15 }, (_, i) => `kisi${i}`)
    const sessions = people.flatMap((p) => Array.from({ length: 10 }, (_, n) => ses(p, n)))
    const h = people.flatMap((p, i) => [held(p, 0, `wi-${i}a`), held(p, 1, `wi-${i}b`)])
    expect(run({ held: h, sessions }, 'kisi3')).toHaveLength(14 * 2 + 10)
    expect(run({ held: h, sessions }, 'kisi3', true)).toHaveLength(150)
    expect(run({ held: h, sessions }, 'kisi3').filter((w) => !w.mine && (w.topic || w.client || w.seen))).toEqual([])
  })

  it('istemcinin bağlantı numarası düşer', () => { expect([clientName('claude-code-2'), clientName('codex')]).toEqual(['claude-code', 'codex']) })
})

describe('teamOf', () => {
  const teams = [
    { key: 'finance', name: 'finance', people: ['user:1', 'Ada'] },
    { key: 'software-development', name: 'Software', people: ['user:1'] },
    { key: 'platform', name: 'platform', people: ['user:2'] },
  ]
  it('profildeki takım önce gelir', () => expect(teamOf('software@ada', 'platform', ['user:1'], teams)).toBe('platform'))
  it('profil boş ya da takımı artık yoksa ad eşleşir: anahtar ya da takımın adı', () => {
    expect(teamOf('software@ada', '', ['user:1'], teams)).toBe('software-development')
    expect(teamOf('software@ada', 'software', ['user:1'], teams)).toBe('software-development')
    expect(teamOf('software', '', [], teams)).toBe('software-development')
  })
  it('ad da eşleşmezse kişinin takımı, yalnız tek takımı varsa', () => {
    expect(teamOf('codex@mehmet', '', ['user:2'], teams)).toBe('platform')
    expect(teamOf('codex@ada', '', ['user:1'], teams)).toBe('')
    expect(teamOf('codex@kim', '', [], teams)).toBe('')
  })
})
