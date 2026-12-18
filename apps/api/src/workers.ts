// Kim çalışıyor (ADR-0015): plan.json'un `workers[]` listesi ve işin `working` alanı. Saf türetme, I/O yok (plan.ts okur).
//
// Worker iki kaynaktan gelir: tutulan işler (işi claim eden pencere) ve açık oturumlar. Tutulan iş ve pencere org'un
// tamamına açıktır; istemci, konu, son görülme ve boştaki pencereler yalnız kişinin kendisine, sahip ve yöneticiye.
import { parseAgentId } from '@clave/schema'

export interface Held {
  item: string; agent: string; unit: string; waiting: boolean
  /** Claim'i alan adımın metadata'sı; ADR-0015'ten önceki claim'de yalnız agent'ın sahibi bilinir. */
  person: string; worker: string; project: string; client: string
}
export interface SessionRow { person: string; agent: string; worker: string; project: string; client: string; topic: string; startedAt: number; lastSeen: number | null }
export interface WorkerOut {
  id: string; agent: string; person: string; unit: string; state: 'working' | 'waiting' | 'idle'; items: string[]
  project?: string; mine?: true; client?: string; topic?: string; started?: string; seen?: string
}
export interface WorkersInput {
  held: Held[]
  /** Yalnız hâlâ açık oturumlar (`lastSeen` dolu); sıra önemsiz. */
  sessions: SessionRow[]
  mine: (person: string) => boolean
  manager: boolean
  display: (person: string) => string
  /** `teamOf`: agent'ın takımı, yoksa boş. */
  unitOf: (agent: string, person: string) => string
  ago: (t: number) => string
}

/** Doğrulanmış istemci adının görünen hali için sayı eki düşer: kişinin ikinci bağlantısı `claude-code-2` de Claude Code'dur. */
export const clientName = (c: string) => c.replace(/-\d+$/, '')

export interface Team { key: string; name: string; people: string[] }
/**
 * Agent'ın takımı. Profilindeki birim; yoksa ya da arşivliyse adı bir takımın anahtarı ya da adı olan (profil yalnız ilk
 * kayıtta eşleşir, takım sonradan açılmış ya da adı değişmiş olabilir); yoksa kişinin takımı, yalnız tek takımı varsa.
 * `teams` arşivlenmemiş birimlerdir.
 */
export function teamOf(agent: string, profile: string, names: string[], teams: Team[]): string {
  if (teams.some((t) => t.key === profile)) return profile
  const name = parseAgentId(agent).name.trim().toLowerCase()
  const named = teams.find((t) => t.key === name) ?? teams.find((t) => t.name.trim().toLowerCase() === name)
  if (named) return named.key
  const own = teams.filter((t) => t.people.some((p) => names.includes(p)))
  return own.length === 1 ? own[0]!.key : ''
}

export function workersOf(o: WorkersInput): WorkerOut[] {
  const last = new Map<string, SessionRow>()
  for (const s of o.sessions) if (s.worker && s.lastSeen != null && (last.get(s.worker)?.lastSeen ?? -1) < s.lastSeen) last.set(s.worker, s)

  const out = new Map<string, WorkerOut>()
  const add = (id: string, agent: string, person: string, project: string, client: string): WorkerOut => {
    const cur = out.get(id)
    if (cur) return cur
    const may = o.manager || o.mine(person), s = last.get(id)
    const w: WorkerOut = {
      id, agent, person: person ? o.display(person) : parseAgentId(agent).handle, unit: o.unitOf(agent, person), state: 'idle', items: [],
      ...(project ? { project } : {}), ...(o.mine(person) ? { mine: true as const } : {}),
      ...(may && client ? { client: clientName(client) } : {}),
      ...(may && s ? { ...(s.topic ? { topic: s.topic } : {}), started: o.ago(s.startedAt), seen: o.ago(s.lastSeen!) } : {}),
    }
    out.set(id, w)
    return w
  }
  for (const h of o.held) {
    // Anahtarsız claim (eski ya da session_start'sız pencere): agent başına tek satır.
    const w = add(h.worker || `agent:${h.agent}`, h.agent, h.person, h.project, h.client)
    w.items.push(h.item)
    if (!h.waiting) w.state = 'working'
    else if (w.state === 'idle') w.state = 'waiting'
  }
  for (const [id, s] of last) if (o.manager || o.mine(s.person)) add(id, s.agent, s.person, s.project, s.client)
  return [...out.values()]
}
