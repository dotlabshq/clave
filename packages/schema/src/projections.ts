// Read model tanımları — docs/DESIGN.md §4. Fold'lar saf: upsert / delete (+ sabit inc).
//
// - Adlar `clave_` önekli: foldbase'de projeksiyon tanımları tenant'tan bağımsız, tek ad alanıdır
//   ve aynı foldbase'i paylaşan servisler (iam: `users`, `api_tokens`) ile çakışmamalıdır.
// - Kolonlar snake_case ve SQL anahtar kelimesi değil (`desc` → `description`).
// - Tip çıkarımı çakışan kolonlar `columns` ile açıkça verilir (ör. pct: literal 0 integer,
//   olayda real; lease_until: null literal text, olayda integer).
// - Diziler/nesneler sunucuda JSON metin olarak yazılır; kolonları `text` diye açıkça verilir.
import { defineProjection } from '@baseworks/foldbase'
import { Agent, Approval, Calendar, Goal, Heartbeat, Label, Line, Link, Loop, Memory, Person, Project, Run, Session, Summary, Unit, WorkItem } from './events'

// Dizi/nesne alanı: kural yalnız payload yolunu taşır, sunucu değeri JSON metin olarak yazar.
// Tipli oluşturucu skaler bekler; kolon `text` diye açıkça verilir.
const asJson = <T>(path: T) => path as unknown as string

// Anahtar stream id: `cal-<fy>`.
export const calendar = defineProjection('clave_calendar', Calendar, (on) => ({
  FiscalYearDefined: on.FiscalYearDefined.upsert((e) => ({ fy: e.fy, periods: asJson(e.periods) })),
}), { columns: { periods: 'text' } })

// Org yapısı. Anahtarlar stream id: `unit-<key>`, `line-<key>`, `goal-<fy>-<key>`, `ag-<name>`.
export const units = defineProjection('clave_units', Unit, (on) => ({
  UnitDefined: on.UnitDefined.upsert((e) => ({ slug: e.key, name: e.name, lead: e.lead, members: asJson(e.members) })),
  UnitArchived: on.UnitArchived.upsert(() => ({ archived: 1 })),
  UnitRestored: on.UnitRestored.upsert(() => ({ archived: 0 })),
}), { columns: { members: 'text', archived: 'integer' } })

export const lines = defineProjection('clave_lines', Line, (on) => ({
  LineDefined: on.LineDefined.upsert((e) => ({ slug: e.key, name: e.name, sub: e.sub, sort_order: e.order })),
  LineArchived: on.LineArchived.upsert(() => ({ archived: 1 })),
  LineRestored: on.LineRestored.upsert(() => ({ archived: 0 })),
}), { columns: { archived: 'integer' } })

export const projects = defineProjection('clave_projects', Project, (on) => ({
  ProjectDefined: on.ProjectDefined.upsert((e) => ({ slug: e.key, name: e.name, sub: e.sub, line: e.line, repo: e.repo, parent: e.parent })),
  // ADR-0013: ayarlar; dizi/nesne alanları JSON metin. Miras ve doğrulama API'de (project-settings.ts).
  ProjectSettingsChanged: on.ProjectSettingsChanged.upsert((e) => ({
    lead: e.lead, reviewer: e.reviewer, ask_targets: asJson(e.askTargets), handoff_targets: asJson(e.handoffTargets),
    approvers: asJson(e.approvers), freeze: asJson(e.freeze), memory_policy: asJson(e.memory), capacity: e.capacity, has_settings: 1,
  })),
  ProjectBriefWritten: on.ProjectBriefWritten.upsert((e) => ({ brief: e.text, brief_by: e.by, brief_at: e.at })),
  ProjectArchived: on.ProjectArchived.upsert(() => ({ archived: 1 })),
  ProjectRestored: on.ProjectRestored.upsert(() => ({ archived: 0 })),
}), {
  columns: {
    line: 'text', repo: 'text', parent: 'text', archived: 'integer', lead: 'text', reviewer: 'text', ask_targets: 'text',
    handoff_targets: 'text', approvers: 'text', freeze: 'text', memory_policy: 'text', has_settings: 'integer', capacity: 'integer',
    brief: 'text', brief_by: 'text', brief_at: 'integer',
  },
})

// Project memory (ADR-0013 faz 3). Anahtar stream id `mem-<id>`; durum: active | proposed | superseded | forgotten.
export const memories = defineProjection('clave_memories', Memory, (on) => ({
  MemoryRecorded: on.MemoryRecorded.upsert((e) => ({
    project: e.project, kind: e.kind, text: e.text, refs: asJson(e.refs), status: e.status, supersedes: e.supersedes,
    author: e.by, recorded_at: e.at, verified_at: e.at,
  })),
  MemorySuperseded: on.MemorySuperseded.upsert((e) => ({ status: 'superseded', superseded_by: e.by })),
  MemoryForgotten: on.MemoryForgotten.upsert((e) => ({ status: 'forgotten', forgot_reason: e.reason })),
  MemoryVerified: on.MemoryVerified.upsert((e) => ({ verified_at: e.at })),
  MemoryAccepted: on.MemoryAccepted.upsert((e) => ({ status: 'active', verified_at: e.at })),
}), { columns: { refs: 'text', supersedes: 'text', superseded_by: 'text', forgot_reason: 'text', recorded_at: 'integer', verified_at: 'integer' } })

// Anahtar stream id `lbl-<key>` (ADR-0012); `slug` gerçek key (`kind::bug`).
export const labels = defineProjection('clave_labels', Label, (on) => ({
  LabelDefined: on.LabelDefined.upsert((e) => ({ slug: e.key, color: e.color, description: e.description })),
  LabelArchived: on.LabelArchived.upsert(() => ({ archived: 1 })),
  LabelRestored: on.LabelRestored.upsert(() => ({ archived: 0 })),
}), { columns: { archived: 'integer' } })

export const goals = defineProjection('clave_goals', Goal, (on) => ({
  GoalDefined: on.GoalDefined.upsert((e) => ({ slug: e.key, fiscal_year: e.fiscalYear, line: e.line, title: e.title, unit: e.unit, description: e.description, target: e.target, measure: asJson(e.measure) })),
  GoalProgressReported: on.GoalProgressReported.upsert((e) => ({ progress: e.progress })),
  // ADR-0016: satır son ölçümü taşır; dönem serisi olay akışından okunur (plan.ts).
  GoalMeasured: on.GoalMeasured.upsert((e) => ({ measured_value: e.value, measured_at: e.at })),
  GoalArchived: on.GoalArchived.upsert(() => ({ archived: 1 })),
  GoalRestored: on.GoalRestored.upsert(() => ({ archived: 0 })),
}), { columns: { progress: 'real', archived: 'integer', unit: 'text', description: 'text', target: 'text', measure: 'text', measured_value: 'real', measured_at: 'integer' } })

export const agents = defineProjection('clave_agents', Agent, (on) => ({
  AgentRegistered: on.AgentRegistered.upsert((e) => ({
    name: e.name, unit: e.unit, kind: e.kind, tools: asJson(e.tools), description: e.description,
    owner: e.owner, handle: e.handle, state: e.state, removed_at: null,
  })),
  AgentApproved: on.AgentApproved.upsert(() => ({ state: 'active' })),
  AgentSuspended: on.AgentSuspended.upsert((e) => ({ state: 'suspended', suspended_reason: e.reason })),
  AgentResumed: on.AgentResumed.upsert(() => ({ state: 'active' })),
  AgentRemoved: on.AgentRemoved.upsert((e) => ({ state: 'removed', removed_at: e.at })),
  AgentCapacitySet: on.AgentCapacitySet.upsert((e) => ({ capacity: e.capacity })),
  // Yeniden kayıt (kaldırılmış ad): satır yeni kayıt gibi dolar.
}), { columns: { tools: 'text', removed_at: 'integer', capacity: 'integer' } })

export const sessions = defineProjection('clave_sessions', Session, (on) => ({
  SessionStarted: on.SessionStarted.upsert((e) => ({ person: e.person, agent: e.agent, project: e.project, client: e.client, credential: e.credential, topic: e.topic, worker: e.worker, started_at: e.at, ended_at: null, end_reason: null })),
  SessionUpdated: on.SessionUpdated.upsert((e) => ({ agent: e.agent, project: e.project, topic: e.topic, worker: e.worker, ended_at: null, end_reason: null })),
  SessionEnded: on.SessionEnded.upsert((e) => ({ ended_at: e.at, end_reason: e.reason })),
}), { columns: { started_at: 'integer', ended_at: 'integer', end_reason: 'text', project: 'text', credential: 'text', topic: 'text', worker: 'text' } })

export const workItems = defineProjection('clave_work_items', WorkItem, (on) => ({
  WorkItemCreated: on.WorkItemCreated.upsert((e) => ({
    item_no: e.no ?? null, title: e.title, unit: e.unit, period: e.period, fiscal_year: e.fiscalYear, due_at: e.dueAt, type: e.type, goal: e.goal,
    description: e.description, evidence: e.evidence, pri: e.pri, project: e.project, labels: asJson(e.labels), status: 'planned', pct: 0, agent_state: null,
  })),
  WorkItemAssigned: on.WorkItemAssigned.upsert((e) => ({ owner: e.owner, owner_kind: e.ownerKind, reviewer: e.reviewer })),
  WorkItemClaimed: on.WorkItemClaimed.upsert((e) => ({ run_id: e.runId, claimed_by: e.agent, agent_state: 'claimed', lease_until: e.leaseUntil, claim_session: e.session })),
  WorkItemProgressed: on.WorkItemProgressed.upsert((e) => ({ pct: e.pct, agent_state: 'running', lease_until: e.leaseUntil, claim_session: e.session })),
  WorkItemProgressNoted: on.WorkItemProgressNoted.upsert((e) => ({ pct: e.pct })),
  WorkItemStatusChanged: on.WorkItemStatusChanged.upsert((e) => ({ status: e.status })),
  WorkItemApprovalRequested: on.WorkItemApprovalRequested.upsert((e) => ({ agent_state: 'waiting_approval', approval_stream: e.approvalStream })),
  WorkItemInputRequested: on.WorkItemInputRequested.upsert((e) => ({ agent_state: 'waiting_input', approval_stream: e.approvalStream })),
  WorkItemResumed: on.WorkItemResumed.upsert((e) => ({ agent_state: 'running', approval_stream: null, lease_until: e.leaseUntil ?? null })),
  WorkItemReviewRequested: on.WorkItemReviewRequested.upsert((e) => ({ agent_state: 'review', reviewer: e.reviewer })),
  WorkItemReviewAccepted: on.WorkItemReviewAccepted.upsert(() => ({ agent_state: 'done' })),
  // ADR-0007: geri gönderilen işin lease'i eskidir; claim düşer, sahip agent kalır, agent yeniden claim eder.
  WorkItemReviewSentBack: on.WorkItemReviewSentBack.upsert(() => ({ agent_state: null, lease_until: null, claimed_by: null })),
  WorkItemHandedOff: on.WorkItemHandedOff.upsert((e) => ({ owner: e.to, owner_kind: e.toKind, agent_state: null, claimed_by: null, lease_until: null, run_id: null })),
  WorkItemReleased: on.WorkItemReleased.upsert(() => ({ agent_state: null, approval_stream: null, claimed_by: null, lease_until: null, run_id: null })),
  WorkItemReturnedToHuman: on.WorkItemReturnedToHuman.upsert((e) => ({ owner: e.to, owner_kind: 'human', agent_state: 'failed', status: 'planned', claimed_by: null, lease_until: null })),
  WorkItemEdited: on.WorkItemEdited.upsert((e) => ({
    title: e.title, description: e.description, goal: e.goal, pri: e.pri, evidence: e.evidence, due_at: e.dueAt, project: e.project,
  })),
  WorkItemLabelsSet: on.WorkItemLabelsSet.upsert((e) => ({ labels: asJson(e.labels) })),
  WorkItemPeriodChanged: on.WorkItemPeriodChanged.upsert((e) => ({ period: e.period, fiscal_year: e.fiscalYear })),
  WorkItemLeaseExpired: on.WorkItemLeaseExpired.upsert(() => ({ agent_state: null, run_id: null, lease_until: null, claimed_by: null })),
  WorkItemUnitChanged: on.WorkItemUnitChanged.upsert((e) => ({ unit: e.unit })),
  // Faz 4: yorum ve kanıt satırı değiştirmez, yalnız sayar (fold toplamı tutar; içerik olay geçmişinde).
  WorkItemCommented: on.WorkItemCommented.inc({ comment_count: 1 }),
  WorkItemNumbered: on.WorkItemNumbered.upsert((e) => ({ item_no: e.no })),
  WorkItemEvidenceAdded: on.WorkItemEvidenceAdded.inc({ evidence_count: 1 }),
}), {
  columns: {
    pct: 'real', lease_until: 'integer', due_at: 'integer', goal: 'text', reviewer: 'text', agent_state: 'text',
    approval_stream: 'text', run_id: 'text', evidence: 'text', project: 'text', labels: 'text', claimed_by: 'text',
    comment_count: 'integer', evidence_count: 'integer', item_no: 'integer',   // `no` SQL anahtar kelimesi
    claim_session: 'text',
  },
})

// Bağlar (faz 5). Anahtar stream id `lnk-<id>`; kaldırılan bağ satırı kalır (`removed` 1), geçmiş okunur.
export const links = defineProjection('clave_links', Link, (on) => ({
  LinkMade: on.LinkMade.upsert((e) => ({ from_item: e.from, to_item: e.to, kind: e.kind, removed: 0 })),
  LinkRemoved: on.LinkRemoved.upsert(() => ({ removed: 1 })),
}), { columns: { removed: 'integer' } })

export const approvals = defineProjection('clave_approvals', Approval, (on) => ({
  ApprovalOpened: on.ApprovalOpened.upsert((e) => ({
    parent: e.parent, cls: e.cls, why: e.why, assignee: e.assignee, summary: e.summary,
    title: e.title, description: e.description, pri: e.pri, decision: null, kind: e.kind ?? 'approval', proposal: asJson(e.proposal ?? {}),
  })),
  ApprovalDecided: on.ApprovalDecided.upsert((e) => ({ decision: e.decision, note: e.note, decided_by: e.by, answer: e.answer ?? '' })),
}), { columns: { decision: 'text', proposal: 'text', answer: 'text' } })

export const runs = defineProjection('clave_runs', Run, (on) => ({
  RunStarted: on.RunStarted.upsert((e) => ({ item: e.item, agent: e.agent, state: 'running', cost: 0 })),
  RunCheckpoint: on.RunCheckpoint.upsert((e) => ({ last_step: e.step })),
  RunEscalated: on.RunEscalated.upsert(() => ({ state: 'waiting_approval' })),
  RunResumed: on.RunResumed.upsert(() => ({ state: 'running' })),
  RunFinished: on.RunFinished.upsert((e) => ({ state: e.result, cost: e.cost })),
}), { columns: { cost: 'real' } })

// Anahtar stream id: `sum-<node>`.
export const summaries = defineProjection('clave_summaries', Summary, (on) => ({
  SummaryWritten: on.SummaryWritten.upsert((e) => ({
    node: e.node, text: e.text, delta: asJson(e.delta), warnings: asJson(e.warnings),
    progress: e.progress, risk: e.risk, inputs_seq: e.inputs_seq, model: e.model,
  })),
}), { columns: { delta: 'text', warnings: 'text', progress: 'real', risk: 'text' } })

export const loops = defineProjection('clave_loops', Loop, (on) => ({
  LoopDefined: on.LoopDefined.upsert((e) => ({
    name: e.name, agent: e.agent, scope: e.scope, trigger_spec: asJson(e.trigger), trigger_label: e.triggerLabel, status: 'active',
  })),
  LoopStatusChanged: on.LoopStatusChanged.upsert((e) => ({ status: e.status })),
  LoopRan: on.LoopRan.upsert((e) => ({ last_run: e.at, last_result: e.result, last_note: e.note })),
}), { columns: { trigger_spec: 'text' } })

// Anahtar stream id: `hb-<agent>`.
export const agentHeartbeats = defineProjection('clave_agent_heartbeats', Heartbeat, (on) => ({
  AgentHeartbeat: on.AgentHeartbeat.upsert((e) => ({ agent: e.agent, last_heartbeat: e.at })),
}))

// L1 sayıları (eski `unit_q_counts`) projeksiyon değil: fold önceki durumu bilmediği için
// planned/active/done sayısını bildirimsel tutamaz. API `clave_work_items`'ı unit+period ile
// sorgulayıp sayar (plan ölçeğinde yüzlerce satır).
// Kişi birleştirme: `from_ref` → `to_ref` (ikisi de `user:<id>`); anahtar `person-<eski id>`.
export const personMerges = defineProjection('clave_person_merges', Person, (on) => ({
  PersonMerged: on.PersonMerged.upsert((e) => ({ from_ref: e.from, to_ref: e.to })),
}))

export const ALL = [calendar, units, lines, projects, labels, memories, goals, agents, workItems, approvals, runs, summaries, loops, agentHeartbeats, links, personMerges, sessions]

// Policy'ler: foldbase'e yalnız clave-api konuşur; kullanıcıyı X-Auth-UID / X-Auth-Role ile iletir.
// Roller API'nin verdiği adlardır (org PDP'den: owner/admin/member/viewer; clave: lead, service).
// Rol önce birebir, sonra `*` ile eşlenir. `IN (:auth_units)` liste bağlama foldbase'de yok:
// birim bazlı görünürlük o gelene kadar API filtresidir.
export const policies = [
  { name: 'clave_work_items', role: '*', action: 'select', using: 'owner = :auth_uid OR reviewer = :auth_uid' },
  { name: 'clave_work_items', role: 'lead', action: 'select', using: '1 = 1' },
  { name: 'clave_work_items', role: 'service', action: 'select', using: '1 = 1' },
  { name: 'clave_summaries', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_calendar', role: '*', action: 'select', using: '1 = 1' },
  // Org yapısı herkese açık (L0/L1 ızgarası, yatırımcı dahil).
  { name: 'clave_units', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_lines', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_projects', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_labels', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_memories', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_goals', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_agents', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_sessions', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_links', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_person_merges', role: '*', action: 'select', using: '1 = 1' },
  { name: 'clave_approvals', role: '*', action: 'select', using: 'assignee = :auth_uid' },
  { name: 'clave_approvals', role: 'service', action: 'select', using: '1 = 1' },
  { name: 'clave_runs', role: 'service', action: 'select', using: '1 = 1' },
  { name: 'clave_loops', role: 'lead', action: 'select', using: '1 = 1' },
  { name: 'clave_loops', role: 'service', action: 'select', using: '1 = 1' },
  { name: 'clave_agent_heartbeats', role: 'service', action: 'select', using: '1 = 1' },
] as const
