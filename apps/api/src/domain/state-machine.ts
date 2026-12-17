// Durum makinesi — docs/DESIGN.md §5. Saf fonksiyonlar; I/O yok, test edilebilir.
export type AgentState = 'claimed' | 'running' | 'waiting_approval' | 'review' | 'done' | 'failed' | null
export type Status = 'planned' | 'active' | 'done' | 'cancelled'
export interface ItemState { status: Status; agentState: AgentState; owner: string | null; reviewer: string | null; ownerKind: 'human' | 'agent' | null }

export type Command =
  | { kind: 'assign'; owner: string; ownerKind: 'human' | 'agent'; reviewer?: string; lead: string }
  | { kind: 'claim'; agent: string }
  | { kind: 'escalate'; cls: 'A' | 'B' }
  | { kind: 'decide'; decision: 'ok' | 'reject' }
  | { kind: 'requestReview' }
  | { kind: 'review'; result: 'accept' | 'back' }
  | { kind: 'leaseExpired' }
  | { kind: 'finishClassC' }

export class Invalid extends Error {}

/** Komutu uygular, yeni durumu ve yazılacak olay adlarını döner (sıra önemli). */
export function apply(s: ItemState, c: Command): { next: ItemState; events: string[] } {
  switch (c.kind) {
    case 'assign':
      return { next: { ...s, owner: c.owner, ownerKind: c.ownerKind, reviewer: c.ownerKind === 'agent' ? (c.reviewer ?? c.lead) : s.reviewer, status: 'active', agentState: c.ownerKind === 'agent' ? 'claimed' : null }, events: ['Assigned'] }
    case 'claim':
      if (s.ownerKind !== 'agent' || s.owner !== c.agent) throw new Invalid('not assigned to this agent')
      if (s.agentState === 'running') throw new Invalid('already claimed')   // foldbase 409 bunu zaten yakalar
      return { next: { ...s, agentState: 'running' }, events: ['Claimed', 'run:Started'] }
    case 'escalate':
      if (s.agentState !== 'running') throw new Invalid('escalate only while running')
      return { next: { ...s, agentState: 'waiting_approval' }, events: ['approval:Opened', 'ApprovalRequested', 'run:Escalated'] }
    case 'decide':
      if (s.agentState !== 'waiting_approval') throw new Invalid('nothing to decide')
      return c.decision === 'ok'
        ? { next: { ...s, agentState: 'running' }, events: ['approval:Decided', 'Resumed', 'run:Resumed'] }
        : { next: { ...s, agentState: 'failed', status: 'planned', owner: s.reviewer, ownerKind: 'human' }, events: ['approval:Decided', 'ReturnedToHuman', 'run:Finished'] }
    case 'requestReview':
      if (s.agentState !== 'running') throw new Invalid('review only from running')
      return { next: { ...s, agentState: 'review' }, events: ['ReviewRequested'] }
    case 'review':
      if (s.agentState !== 'review') throw new Invalid('not in review')
      return c.result === 'accept'
        ? { next: { ...s, agentState: 'done', status: 'done' }, events: ['Reviewed', 'StatusChanged', 'run:Finished'] }
        : { next: { ...s, agentState: 'running' }, events: ['Reviewed', 'Resumed'] }
    case 'leaseExpired':
      if (s.agentState !== 'running') return { next: s, events: [] }
      return { next: { ...s, agentState: null }, events: ['LeaseExpired', 'run:Finished'] }
    case 'finishClassC':
      return { next: { ...s, agentState: 'done', status: 'done' }, events: ['StatusChanged', 'run:Finished'] }
  }
}
