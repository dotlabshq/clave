// Olay tanımları — foldbase TS authoring (zod tek kaynak). Bkz. docs/DESIGN.md §3.
// Yeni olay = önce DESIGN.md, sonra burası, sonra projections.ts.
//
// foldbase kuralları (@baseworks/foldbase 0.1.1 + sunucu 0.4.0):
// - Olay adı PascalCase ve TÜM aggregate'lar arasında tekil: fold kuralı olayı adıyla eşler,
//   stream tipine bakmaz. Bu yüzden her ad aggregate'ının önekini taşır (WorkItemResumed, RunResumed).
// - Read model satırı stream id'siyle anahtarlanır. Anahtar başka bir şey olacaksa stream id o olur
//   (summary: `sum-<node>`, heartbeat: `hb-<agent>`; bkz. streamIds).
// - Fold yalnız payload'ı görür ve hesap yapmaz. Türetilmiş değerler (durum geçişleri, sayılar)
//   API'de hesaplanır ve olayın kendisi olur ya da payload'a yazılır.
// - Payload'da olmayan bir alanın yolu kolonu NULL yapar: kısmi güncelleme olmaz, bkz. WorkItemEdited.
// Payload alan adları camelCase olabilir; yalnız read model kolonları snake_case'tir.
import { z } from 'zod'
import { defineAggregate } from '@baseworks/foldbase'

export const Status = z.enum(['planned', 'active', 'done', 'cancelled'])
export const ItemType = z.enum(['milestone', 'periodic', 'approval', 'research'])
export const OwnerKind = z.enum(['human', 'agent'])
export const Cls = z.enum(['A', 'B', 'C'])
// `via` (ADR-0010 faz 4): adımın hangi yüzden geldiği (ör. "claude-code", "mcp", "web"); isteğe bağlı etiket, kural değil.
export const Via = z.string().min(1).max(60)
// Yapılı kanıt türleri: commit, PR, adres, test çıktısı, oturum kaydı.
export const EvidenceKind = z.enum(['commit', 'pr', 'url', 'test', 'session'])
export const EVIDENCE_MAX = 20
// Serbest metin notları (ilerleme notu, kanıt metni, kanıt notu/ref, karar notu, istek listeleri): tek sınır (#66; eskiden 300).
export const NOTE_MAX = 1000

// Dönemler org takviminden gelir (ADR-0005): enum yok, API takvime karşı doğrular.
// period = "<fy>/<key>" (ör. "2026/Q3"); fiscalYear ayrıca taşınır çünkü fold string ayıramaz.
export const PeriodKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/)
export const FiscalYear = z.string().regex(/^[0-9]{4}$/)
export const PeriodRef = z.string().regex(/^[0-9]{4}\/[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/)
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

// Org takvimi: mali yıl başına bir stream (`cal-<fy>`). Tanımsız yıl = takvim yılı, Q1–Q4
// (bkz. calendar.ts). `remap`: yılı işli bir takvimi değiştirirken eski key → yeni key.
export const Calendar = defineAggregate('calendar', {
  FiscalYearDefined: z.object({
    fy: FiscalYear,
    periods: z.array(z.object({ key: PeriodKey, label: z.string().min(1), start: IsoDate, end: IsoDate })).min(1),
    remap: z.record(PeriodKey, PeriodKey).default({}),
  }),
})

// ── Org yapısı: birimler, iş kolları, hedefler, agent'lar. L0/L1 ızgarası bunlardan kurulur.
export const Risk = z.enum(['ok', 'warn', 'bad', 'plan'])
export const AgentKind = z.enum(['unit', 'worker', 'research', 'periodic'])

// Kurulum kayıtları silinmez, arşivlenir (ADR-0008). Arşiv ayrı olay: "düzenle" *Defined'ı formdan yeniden
// yazar, bayrak orada olsaydı eski bir form arşivi geri açardı.
const Archived = z.object({ reason: z.string().default('') })
const Restored = z.object({})

// `unit-<key>`
export const Unit = defineAggregate('unit', {
  UnitDefined: z.object({ key: z.string(), name: z.string(), lead: z.string(), members: z.array(z.string()) }),
  UnitArchived: Archived,
  UnitRestored: Restored,
})
// `line-<key>`: L0 satırları; `order` sırayı verir.
export const Line = defineAggregate('line', {
  LineDefined: z.object({ key: z.string(), name: z.string(), sub: z.string().default(''), order: z.number().int() }),
  LineArchived: Archived,
  LineRestored: Restored,
})
// `lbl-<key>` (ADR-0012), key'deki `::` stream id'de `.`: scoped label registry. Key parçaları `[a-z0-9-]`, `::` ile;
// scope son `::`'dan öncesi. Scope başına tek label kuralı API'de (labels.ts).
export const LabelKey = z.string().max(60).regex(/^[a-z0-9][a-z0-9-]*(::[a-z0-9][a-z0-9-]*)*$/)
export const Label = defineAggregate('label', {
  LabelDefined: z.object({ key: LabelKey, color: z.string().default(''), description: z.string().default('') }),
  LabelArchived: Archived,
  LabelRestored: Restored,
})

// `proj-<key>` (ADR-0006): işin "nerede"si. line isteğe bağlı iş kolu, repo bilgi amaçlı depo yolu.
// parent (ADR-0012): sub-project'in üst project'i; derinlik 2, kuralları API'de (setup.ts). Eski olaylarda yok: null.
export const Project = defineAggregate('project', {
  ProjectDefined: z.object({
    key: z.string(), name: z.string(), sub: z.string().default(''),
    line: z.string().nullable().default(null), repo: z.string().nullable().default(null),
    parent: z.string().nullable().default(null),
  }),
  // Project settings (ADR-0013): ayarların TAM hali. null = "parent'tan al" (sub-project) ya da varsayılan.
  // Kişi alanları ref (`user:<id>`) ya da agent adı; doğrulama ve miras API'de (project-settings.ts).
  ProjectSettingsChanged: z.object({
    lead: z.string().nullable(), reviewer: z.string().nullable(),
    askTargets: z.array(z.string()).nullable(), handoffTargets: z.array(z.string()).nullable(),
    approvers: z.object({ classA: z.array(z.string()).nullable(), classB: z.array(z.string()).nullable() }),
    freeze: z.object({ on: z.boolean(), reason: z.string(), until: z.number().int().nullable() }).nullable(),
    memory: z.object({ write: z.enum(['members', 'agents', 'leads']), rulesNeedApproval: z.boolean() }).nullable(),
    // ADR-0016: aynı anda yürüyen iş sayısı; null = belirtilmemiş. Miras alınmaz, sınır değildir.
    capacity: z.number().int().min(1).max(999).nullable().default(null),
  }),
  // Brief (ADR-0013 faz 3): project'in kısa, yaşayan açıklaması; her yazım bir sürüm.
  ProjectBriefWritten: z.object({ text: z.string().max(4000), by: z.string(), at: z.number().int() }),
  ProjectArchived: Archived,
  ProjectRestored: Restored,
})

// `mem-<id>` (ADR-0013 faz 3): project memory. Silinmez; eskitilir (Superseded) ya da unutulur (Forgotten). `rule` agent davranışını
// değiştirir: agent yazınca `proposed` açılır, insan kabul edince (Accepted) bağlayıcı olur. `by` ve `at` API'den (fold aktörü okumaz).
export const MemoryKind = z.enum(['fact', 'gotcha', 'howto', 'decision', 'rule'])
export const Memory = defineAggregate('memory', {
  MemoryRecorded: z.object({
    project: z.string(), kind: MemoryKind, text: z.string().min(1).max(NOTE_MAX), refs: z.array(z.string().max(200)).max(10).default([]),
    status: z.enum(['active', 'proposed']), supersedes: z.string().nullable().default(null), by: z.string(), at: z.number().int(),
  }),
  MemorySuperseded: z.object({ by: z.string() }),
  MemoryForgotten: z.object({ reason: z.string().max(200).default('') }),
  MemoryVerified: z.object({ at: z.number().int() }),
  MemoryAccepted: z.object({ at: z.number().int() }),
})
// `goal-<fy>-<key>`: hedef bir mali yıla ve iş koluna aittir; ilerlemeyi summarize ya da insan raporlar.
// ADR-0014: isteğe bağlı sahip birim (unit), açıklama ve ölçü (target); eski olaylarda yok → ''.
// ADR-0016: sayısal ölçü (`measure`; target < start azalan hedef) ve ölçümler (`GoalMeasured`; düzeltme yeni ölçümdür).
export const GoalMeasure = z.object({ unit: z.string().max(16).default(''), start: z.number().default(0), target: z.number() })
  .refine((m) => m.target !== m.start, 'target must differ from start')
export const Goal = defineAggregate('goal', {
  GoalDefined: z.object({
    key: z.string(), fiscalYear: FiscalYear, line: z.string(), title: z.string(),
    unit: z.string().default(''), description: z.string().default(''), target: z.string().default(''),
    measure: GoalMeasure.nullable().default(null),
  }),
  GoalProgressReported: z.object({ progress: z.number().min(0).max(100) }),
  GoalMeasured: z.object({ value: z.number(), at: z.number().int(), note: z.string().max(200).default('') }),
  GoalArchived: Archived,
  GoalRestored: Restored,
})
// `ag-<name>` ya da `ag-<name>.<handle>`: agent kaydı. Agent bir hesap değil, bir kişinin elidir: `owner` kişinin
// referansı (`user:<id>`), `handle` o kişinin kısa adı; kimliği `<name>@<handle>` (agentId). Ad kişi başına tekildir,
// kişiler arasında yinelenebilir (software@ada, software@ben). Eski kayıtlarda owner yok: kimlik yalnız ad.
// Durum (#131): sahip/yöneticinin kaydı doğrudan `active`; üyenin kaydı ya da session_start { as } ile açılan `pending`,
// bir sahip/yönetici onaylar. `suspended` agent çalışamaz (act-as ve X-Act-As reddedilir); Resume geri açar.
export const AgentState = z.enum(['pending', 'active', 'suspended'])
export const Agent = defineAggregate('agent', {
  AgentRegistered: z.object({
    name: z.string(), unit: z.string(), kind: AgentKind, tools: z.array(z.string()).default([]),
    description: z.string().default(''),
    owner: z.string().nullable().default(null), handle: z.string().default(''),
    state: AgentState.default('active'),
  }),
  AgentApproved: z.object({ by: z.string(), at: z.number().int() }),
  AgentSuspended: z.object({ by: z.string(), at: z.number().int(), reason: z.string().max(200).default('') }),
  AgentResumed: z.object({ by: z.string(), at: z.number().int() }),
  // Kaldırma: kayıt listelerden düşer, token'ları iptal edilir, adı yeniden açılabilir; günlüklerdeki eski referans kalır.
  AgentRemoved: z.object({ by: z.string(), at: z.number().int() }),
  // ADR-0016: agent'ın aynı anda kaldırabileceği iş sayısı; null = belirtilmemiş. Sınır değildir, yük gösterimi içindir.
  AgentCapacitySet: z.object({ capacity: z.number().int().min(1).max(999).nullable(), by: z.string(), at: z.number().int() }),
})
/** Agent'ın kimliği: olaylarda `agent:<kimlik>`, token metadata'sında, claim'lerde. */
export const agentId = (a: { name: string; handle?: string | null }) => (a.handle ? `${a.name}@${a.handle}` : a.name)
/** Satır anahtarından (stream id `ag-<ad>` ya da `ag-<ad>.<handle>`) kimlik; projeksiyon sütunu gerektirmez. */
export const agentIdOfStream = (streamId: string) => streamId.replace(/^ag-/, '').replace('.', '@')
/** `<name>@<handle>` → parçaları; sahipsiz eski kimlikte handle boş. */
export const parseAgentId = (id: string) => { const i = id.indexOf('@'); return i < 0 ? { name: id, handle: '' } : { name: id.slice(0, i), handle: id.slice(i + 1) } }

// `ses-<mcp session id>` (#131 D): kişinin bir agent olarak açtığı MCP oturumu; panel canlı oturumları gösterir, kapatır.
export const Session = defineAggregate('session', {
  // #174: oturum @baseworks/mcp'nin (MCP-Session-Id); `credential` OAuth bağlantısının id'si (iam grant), `agent` rol agent'ı.
  SessionStarted: z.object({ person: z.string(), agent: z.string(), project: z.string().nullable().default(null), client: z.string().default(''), credential: z.string().default(''), topic: z.string().default(''), worker: z.string().default(''), at: z.number().int() }),
  // ADR-0015: aynı oturumda yeniden session_start (rol, project, konu ya da worker değişti).
  SessionUpdated: z.object({ agent: z.string(), project: z.string().nullable().default(null), topic: z.string().default(''), worker: z.string().default(''), at: z.number().int() }),
  SessionEnded: z.object({ at: z.number().int(), reason: z.enum(['client', 'idle', 'ended', 'suspended', 'expired', 'revoked']).default('client') }),
})

export const WorkItem = defineAggregate('work_item', {
  WorkItemCreated: z.object({
    // Kalıcı numara (ADR-0010 faz 5): `ctr-items` sayaç stream'inden; eski olaylarda yok (null), numarasız kalır.
    no: z.number().int().positive().nullable().optional(),
    title: z.string().min(1), unit: z.string(), period: PeriodRef, fiscalYear: FiscalYear,
    dueAt: z.number().int().nullable().default(null),
    type: ItemType, goal: z.string().nullable().default(null), description: z.string().default(''),
    evidence: z.string().default(''), pri: z.number().int().min(0).max(3).default(1),
    project: z.string().nullable().default(null),
    labels: z.array(LabelKey).default([]),   // ADR-0012; eski olaylarda yok
  }),
  // Atama durumu değiştirmez; durum yalnız WorkItemStatusChanged ile değişir.
  WorkItemAssigned: z.object({ owner: z.string(), ownerKind: OwnerKind, reviewer: z.string().nullable().default(null) }),
  // expectedVersion ile yazılır: aynı sürüme ikinci claim 409 alır (claim yarışı).
  // Claim işi sıraya alır (agent_state `claimed`); ilk ilerleme `running` yapar.
  // `auto` (#64): lease'i dolan işi aynı agent'ın bir sonraki adımı kendiliğinden yeniden aldı (claim_item çağrısı değil).
  // #174: `session` MCP oturumu (aynı agent olarak çalışan iki pencere birbirinin lease'ini yenilemesin).
  WorkItemClaimed: z.object({ agent: z.string(), runId: z.string(), leaseUntil: z.number().int(), via: Via.optional(), auto: z.boolean().optional(), session: z.string().nullable().default(null) }),
  // Heartbeat (ADR-0007): ilerleme ve lease'in yeni bitişi aynı olayda; eski olaylarda leaseUntil yok (null).
  WorkItemProgressed: z.object({ pct: z.number().min(0).max(100), note: z.string().optional(), leaseUntil: z.number().int().nullable().default(null), via: Via.optional(), session: z.string().nullable().default(null) }),
  // İnsan beklenirken (waiting_approval / waiting_input) ilerleme notu (#64): yüzdeyi ve günlüğü günceller, agent_state ve
  // lease'e dokunmaz (fold payload'a göre dallanamaz; WorkItemProgressed `running` yazar).
  WorkItemProgressNoted: z.object({ pct: z.number().min(0).max(100), note: z.string().optional(), via: Via.optional() }),
  WorkItemStatusChanged: z.object({ status: Status, reason: z.string().optional() }),
  WorkItemApprovalRequested: z.object({ approvalStream: z.string(), cls: Cls, why: z.string(), assignee: z.string() }),
  // Soru (ADR-0010): agent insana sorar, iş `waiting_input`'ta bekler; ayrı olay, fold payload'a göre dallanamaz.
  WorkItemInputRequested: z.object({ approvalStream: z.string(), question: z.string(), assignee: z.string() }),
  // İnsan yanıtı agent'ı sürdürür; lease yanıt anından yeniden başlar (eski olaylarda yok: null).
  WorkItemResumed: z.object({ from: z.enum(['approval', 'review', 'input']), note: z.string().optional(), leaseUntil: z.number().int().nullable().optional() }),
  WorkItemReviewRequested: z.object({ reviewer: z.string(), artifacts: z.array(z.string()).default([]), via: Via.optional() }),
  // Review sonucu iki ayrı olay: fold `result === 'accept' ? …` hesaplayamaz.
  WorkItemReviewAccepted: z.object({ note: z.string().default('') }),
  WorkItemReviewSentBack: z.object({ note: z.string() }),
  WorkItemReturnedToHuman: z.object({ to: z.string(), reason: z.string(), via: Via.optional() }),
  // Devir (ADR-0013 faz 2): iş project'in handoffTargets'ındaki birine geçer; claim ve lease düşer, yeni sahip çeker.
  WorkItemHandedOff: z.object({ from: z.string(), to: z.string(), toKind: OwnerKind, note: z.string().default(''), via: Via.optional() }),
  // Serbest bırakma (#273): onay ya da cevap bekleyen işi owner/admin agent'tan alır; açık istek geri çekilir, claim, lease ve
  // run düşer, iş açık kalır (insan iptal eder, kapatır ya da agent yeniden claim eder).
  WorkItemReleased: z.object({ from: z.enum(['waiting_approval', 'waiting_input']), by: z.string(), reason: z.string().default(''), via: Via.optional() }),
  // Düzenlenebilir alanların TAM hali: API mevcut satırı okur, değişeni uygular, hepsini yazar.
  // (Eksik alan NULL'a düşerdi.)
  WorkItemEdited: z.object({
    title: z.string().min(1), description: z.string(), goal: z.string().nullable(),
    pri: z.number().int().min(0).max(3), evidence: z.string(), dueAt: z.number().int().nullable(),
    project: z.string().nullable().default(null),
  }),
  // Label'lar (ADR-0012): işin TAM kümesi; add/remove ve scope kuralını API uygular (fold küme farkı hesaplayamaz).
  WorkItemLabelsSet: z.object({ labels: z.array(LabelKey) }),
  // Dönem değişikliği ayrı olay: taşıma ("moved") ya da takvim yeniden tanımı ("calendar_remap").
  WorkItemPeriodChanged: z.object({ period: PeriodRef, fiscalYear: FiscalYear, reason: z.enum(['moved', 'calendar_remap']) }),
  WorkItemLeaseExpired: z.object({ agent: z.string(), runId: z.string() }),
  // Birim değişikliği yalnız birim arşivlenirken açık işler taşınırken (ADR-0008).
  WorkItemUnitChanged: z.object({ unit: z.string(), from: z.string(), reason: z.enum(['unit_archived']) }),
  // ADR-0010 faz 4: yorum (insan ve agent, her akış durumunda) ve yapılı kanıt (iş başına en çok EVIDENCE_MAX; API sayar).
  // İkisi de günlük olayıdır: read model yalnız sayar, içerik olay geçmişinden okunur (plan.json journal / evidenceItems).
  WorkItemCommented: z.object({ text: z.string().min(1).max(4000), via: Via.optional() }),
  // Faz 5 göçü: sayaçtan önce açılmış işe sonradan numara (tek seferlik `POST /items/renumber`, idempotent).
  WorkItemNumbered: z.object({ no: z.number().int().positive() }),
  WorkItemEvidenceAdded: z.object({ kind: EvidenceKind, ref: z.string().min(1).max(NOTE_MAX), note: z.string().max(NOTE_MAX).default(''), via: Via.optional() }),
})

// İstek (ADR-0010): onay ya da soru, tek aggregate. Teklif agent'ın sohbete yazacağı özettir; Inbox onu gösterir.
export const RequestKind = z.enum(['approval', 'question'])
export const Proposal = z.object({
  action: z.string().default(''), plan: z.array(z.string()).default([]), files: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]), needs: z.array(z.string()).default([]), options: z.array(z.string()).default([]),
})
export const Approval = defineAggregate('approval', {
  // title/description: onaylanacak şey, Inbox'ta onay başlığı ve açıklaması olarak görünür.
  ApprovalOpened: z.object({
    parent: z.string(), cls: Cls, why: z.string(), assignee: z.string(), summary: z.string(),
    title: z.string(), description: z.string().default(''), pri: z.number().int().min(0).max(3).default(3),
    kind: RequestKind.optional(), proposal: Proposal.optional(),   // eski olaylarda yok: fold 'approval' ve boş teklif yazar
  }),
  // `by` her zaman bir insan (`user:<id>`); agent kendi onayını veremez. Soruda `answer` metin, decision `ok`.
  ApprovalDecided: z.object({ decision: z.enum(['ok', 'reject']), note: z.string().default(''), by: z.string(), answer: z.string().optional() }),
})

// Sayaç (faz 5): org başına tek stream `ctr-items`; olayın sürümü = numara. expectedVersion ile yazılır, yarış 409 → yeniden dene.
export const Counter = defineAggregate('counter', {
  ItemNumberTaken: z.object({ item: z.string(), no: z.number().int().positive() }),
})
// Toplu açma (faz 5): `batch-<key>` stream'i idempotency anahtarıdır; aynı anahtar ikinci kez aynı id'leri döner.
export const Batch = defineAggregate('batch', {
  ItemsBatchCreated: z.object({ key: z.string().min(1).max(120), items: z.array(z.string()).min(1) }),
})
// Bağ (faz 5): `lnk-<id>`; `blocks`: `from` bitmeden `to` çekilemez (claimable sayar); `relates`: bilgi.
export const LinkKind = z.enum(['blocks', 'relates'])
export const Link = defineAggregate('link', {
  LinkMade: z.object({ from: z.string(), to: z.string(), kind: LinkKind }),
  LinkRemoved: z.object({ reason: z.string().default('') }),
})

// Kişi birleştirme (ADR-0010 faz 3 devamı): eski bir `user:<id>` (ör. kimlik sıfırlaması öncesi) artık `to`'dur. Olaylar
// değişmez; okurken eşlenir (görünen ad, sahiplik, aktör). Stream `person-<eski id>`.
export const Person = defineAggregate('person', {
  PersonMerged: z.object({ from: z.string().min(1), to: z.string().min(1) }),
})

export const Run = defineAggregate('run', {
  RunStarted: z.object({ item: z.string(), agent: z.string(), tools: z.array(z.string()) }),
  RunCheckpoint: z.object({ step: z.string(), state: z.record(z.unknown()), cost: z.number().default(0) }),
  RunEscalated: z.object({ cls: Cls, why: z.string(), approvalStream: z.string() }),
  RunResumed: z.object({ fromCheckpoint: z.string() }),
  // cost: çalışmanın toplamı (API toplar; fold toplama yapmaz).
  RunFinished: z.object({ result: z.enum(['done', 'failed']), artifacts: z.array(z.string()).default([]), cost: z.number().default(0) }),
})

// Stream id `hb-<agent>`: satır anahtarı agent'tır.
export const Heartbeat = defineAggregate('heartbeat', {
  AgentHeartbeat: z.object({ agent: z.string(), at: z.number().int() }),
})

export const Loop = defineAggregate('loop', {
  LoopDefined: z.object({
    name: z.string(),
    trigger: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('schedule'), cron: z.string() }),
      z.object({ kind: z.literal('event'), streamType: z.string(), type: z.string(), where: z.record(z.unknown()).optional() }),
      z.object({ kind: z.literal('webhook'), source: z.string() }),
    ]),
    // triggerLabel: tetiğin insan için yazılmış hali ("Zamanlama · Cuma 17:00").
    triggerLabel: z.string(), agent: z.string(), scope: z.string(), instructions: z.string(),
  }),
  LoopStatusChanged: z.object({ status: z.enum(['active', 'paused', 'waiting_approval']) }),
  LoopRan: z.object({ at: z.number().int(), result: z.enum(['ok', 'warn', 'fail']), note: z.string(), itemsTouched: z.array(z.string()).default([]) }),
})

// Stream id `sum-<node>`: satır anahtarı düğümdür.
export const Summary = defineAggregate('summary', {
  SummaryWritten: z.object({
    node: z.string(), text: z.string(), delta: z.array(z.string()).default([]),
    warnings: z.array(z.object({ level: z.enum(['warn', 'bad']), text: z.string() })).default([]),
    // L0 hücreleri: dönemin ilerlemesi ve riski (summarize ölçer, insan yazmaz).
    progress: z.number().min(0).max(100).nullable().default(null), risk: Risk.nullable().default(null),
    inputs_seq: z.number().int(), model: z.string(),
  }),
  SnapshotTaken: z.object({ node: z.string(), inputs_seq: z.number().int(), label: z.string() }),
})

/** Stream id'leri. Read model satırının anahtarı stream id olduğundan anlamlı ve kararlıdır. */
export const streamIds = {
  calendar: (fy: string) => `cal-${fy}`,
  unit: (key: string) => `unit-${key}`,
  line: (key: string) => `line-${key}`,
  project: (key: string) => `proj-${key}`,
  goal: (fy: string, key: string) => `goal-${fy}-${key}`,
  agent: (name: string, handle = '') => `ag-${name}${handle ? `.${handle}` : ''}`,
  workItem: () => `wi-${WorkItem.newId()}`,
  counter: () => 'ctr-items',
  batch: (key: string) => `batch-${key}`,
  link: () => `lnk-${Link.newId()}`,
  label: (key: string) => `lbl-${key.replaceAll('::', '.')}`,
  memory: () => `mem-${Memory.newId()}`,
  person: (oldId: string) => `person-${oldId}`,
  approval: () => `ap-${Approval.newId()}`,
  run: () => `run-${Run.newId()}`,
  heartbeat: (agent: string) => `hb-${agent}`,
  session: (mcpSessionId: string) => `ses-${mcpSessionId}`,
  worker: () => `wk-${Session.newId()}`,   // stream değil: pencerenin anahtarı (ADR-0015)
  loop: () => `loop-${Loop.newId()}`,
  summary: (node: string) => `sum-${node}`,
}
