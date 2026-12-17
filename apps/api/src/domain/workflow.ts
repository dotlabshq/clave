// İş akışı tablosu (ADR-0010): kim, hangi akış durumundan, hangi geçişi yapabilir. Tek bekçi; saf, I/O yok.
// Etki (hangi olaylar yazılır) state-machine.ts ve route'larda; burası yalnız izin verir ya da reddeder.
// UI ve MCP düğmeleri `allowed()`'dan çizilir: plan.json her işe `allowed: [...]` koyar.
import { Denied } from './claim'

/** Akış durumu: agent yaşam döngüsü varsa o, yoksa işin durumu. */
export type Flow = 'planned' | 'active' | 'claimed' | 'running' | 'waiting_approval' | 'waiting_input' | 'review' | 'done' | 'cancelled' | 'failed'
export type Transition =
  | 'activate' | 'plan' | 'cancel' | 'close' | 'reopen'            // insan işi: durum
  | 'claim' | 'progress' | 'request_approval' | 'ask' | 'finish'    // agent
  | 'decide' | 'answer' | 'review' | 'release'                      // insan yanıtı; release: bekleyen işi agent'tan al (#273)
  | 'comment' | 'add_evidence'                                      // günlük: yorum (herkes), yapılı kanıt (faz 4)
/** Org rolü, tür ya da işle ilişki. */
export type Who = 'owner' | 'admin' | 'member' | 'viewer' | 'agent' | 'human' | 'owner_of' | 'reviewer' | 'lead' | 'holder'

/** `name`: agent adı ya da `user:<id>`; `aliases`: aynı kişinin ad/e-posta yazımları (eski kayıtlar ad taşır). */
export interface Actor { role: string; kind: 'human' | 'agent'; name: string; aliases?: string[] }
export interface FlowItem {
  status: string; agentState: string | null; owner: string | null; reviewer: string | null; lead: string | null
  claimedBy: string | null
}

const WAITING = new Set<Flow>(['waiting_approval', 'waiting_input', 'review'])
const CLOSED = new Set<Flow>(['done', 'cancelled'])
const STATUS_OF: Record<string, Transition> = { active: 'activate', planned: 'plan', cancelled: 'cancel', done: 'close' }
const ALL: Flow[] = ['planned', 'active', 'claimed', 'running', 'waiting_approval', 'waiting_input', 'review', 'done', 'cancelled', 'failed']
const OPEN = ALL.filter((f) => !CLOSED.has(f))

// `need`: hepsi gerekli; `any`: biri yeter. İnsanın reviewer/lead eşleşmesi referans ya da ad/e-posta ile (aliases).
// Agent planı da yönetir (koordinatör: iş açar, başlatır, iptal eder; ADR-0003 agent hesaptır); kapatma insanın.
// `claim`'in ince kuralları (sahipsiz ya da kendi, süren lease, review/onay) domain/claim.ts planClaim'de.
export const TABLE: Record<Transition, { from: Flow[]; need?: Who[]; any: Who[] }> = {
  activate:         { from: ['planned'],                      any: ['owner', 'admin', 'member', 'agent', 'owner_of'] },
  plan:             { from: ['active'],                       any: ['owner', 'admin', 'member', 'agent', 'owner_of'] },
  cancel:           { from: ['planned', 'active', 'failed'],  any: ['owner', 'admin', 'agent', 'owner_of', 'lead'] },
  close:            { from: ['planned', 'active', 'failed'],  need: ['human'], any: ['owner', 'admin', 'owner_of', 'lead'] },
  reopen:           { from: ['done', 'cancelled'],            any: ['owner', 'admin'] },
  claim:            { from: ['planned', 'active', 'failed'],  need: ['agent'], any: ['agent'] },
  // İlerleme notu beklerken de yazılır (#64): waiting_* durumunda yüzde ve not güncellenir, durum ve lease değişmez (claims.ts).
  progress:         { from: ['claimed', 'running', 'waiting_approval', 'waiting_input'], need: ['holder'], any: ['holder'] },
  request_approval: { from: ['claimed', 'running'],           need: ['holder'], any: ['holder'] },
  ask:              { from: ['claimed', 'running'],           need: ['holder'], any: ['holder'] },
  finish:           { from: ['claimed', 'running'],           need: ['holder'], any: ['holder'] },
  decide:           { from: ['waiting_approval'],             need: ['human'], any: ['owner', 'admin', 'reviewer', 'lead'] },
  answer:           { from: ['waiting_input'],                need: ['human'], any: ['owner', 'admin', 'reviewer', 'lead'] },
  review:           { from: ['review'],                       need: ['human'], any: ['owner', 'admin', 'reviewer', 'lead'] },
  // Takılı kalan bekleyen iş (#273): soru kimseye düşmediyse ya da cevaplanıp iş sürmediyse owner/admin işi agent'tan alır.
  release:          { from: ['waiting_approval', 'waiting_input'], need: ['human'], any: ['owner', 'admin'] },
  // Yorum her akış durumunda (kapalı işte de konuşulur), yazabilen herkesten; kanıt açık işe, işle ilişkisi olandan.
  comment:          { from: ALL,                              any: ['owner', 'admin', 'member', 'agent'] },
  add_evidence:     { from: OPEN,                             any: ['holder', 'owner_of', 'owner', 'admin', 'lead', 'reviewer'] },
}

export function flowOf(item: Pick<FlowItem, 'status' | 'agentState'>): Flow {
  const a = item.agentState
  if (a && a !== 'done') return a as Flow
  return item.status as Flow
}

/** Aktörün bu işteki rolleri: org rolü + tür + ilişki. */
export function rolesOf(actor: Actor, item: FlowItem): Set<Who> {
  const r = new Set<Who>([actor.role as Who, actor.kind])
  const me = new Set([actor.name, ...(actor.aliases ?? [])])
  if (item.owner && me.has(item.owner)) r.add('owner_of')
  if (item.reviewer && me.has(item.reviewer)) r.add('reviewer')
  if (item.lead && me.has(item.lead)) r.add('lead')
  if (actor.kind === 'agent' && item.claimedBy === actor.name) r.add('holder')
  return r
}

export function can(actor: Actor, item: FlowItem, t: Transition): boolean {
  const rule = TABLE[t], roles = rolesOf(actor, item)
  return rule.from.includes(flowOf(item)) && (rule.need ?? []).every((w) => roles.has(w)) && rule.any.some((w) => roles.has(w))
}

export function allowed(actor: Actor, item: FlowItem): Transition[] {
  return (Object.keys(TABLE) as Transition[]).filter((t) => can(actor, item, t))
}

/** Geçişe izin yoksa nedenini söyleyen Denied: kapalı iş, insan bekleyen iş, tutmayan agent (ADR-0007 kodları), yetki. */
export function require(actor: Actor, item: FlowItem, t: Transition): void {
  if (can(actor, item, t)) return
  const flow = flowOf(item), rule = TABLE[t], holderStep = rule.need?.includes('holder')
  if (!rule.from.includes(flow)) {
    if (CLOSED.has(flow)) throw new Denied('closed', 'The item is closed')
    if (WAITING.has(flow)) throw new Denied('waiting', `The item is waiting for a person (${flow})`)
    if (holderStep) throw new Denied('not_holder', 'You don\'t hold this item: claim it first')
    throw new Denied('wrong_state', `This step is not allowed in state ${flow}`)
  }
  if (holderStep && actor.kind === 'agent') throw new Denied('not_holder', 'You don\'t hold this item: claim it first')
  throw new Denied('forbidden', rule.need?.includes('human') ? 'Only a person can do this' : holderStep ? 'Only the agent holding the item can do this' : 'Your role cannot do this')
}

/** `PUT /items` durum değişikliğinin geçişi: hedef duruma göre; aynı durum geçiş değildir. */
export function statusTransition(item: FlowItem, next: string): Transition | null {
  if (next === item.status) return null
  const flow = flowOf(item)
  if (CLOSED.has(flow)) return 'reopen'
  return STATUS_OF[next] ?? null
}
