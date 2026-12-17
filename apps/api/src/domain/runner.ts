// Agent runner sözleşmesi — ADR-0003. Agent prosesleri (Hermes, OpenClaw...) bu arayüzü uygular;
// API /events SSE'sini dinler, claim/progress/checkpoint/escalate/finish çağrılarını yapar.
export interface RunnerContract {
  claim(itemId: string, agent: string): Promise<{ runId: string; leaseUntil: number } | { conflict: true }>
  progress(runId: string, pct: number, note?: string): Promise<void>
  checkpoint(runId: string, step: string, state: Record<string, unknown>, cost?: number): Promise<void>
  escalate(runId: string, action: string, confidence: number, why: string): Promise<{ approvalId: string }>
  /** onay gelince API bunu çağırır: son checkpoint + insan notu */
  onResume?(runId: string, checkpoint: Record<string, unknown>, note: string): Promise<void>
  requestReview(runId: string, artifacts: string[]): Promise<void>
  finish(runId: string, result: 'done' | 'failed', artifacts?: string[], cost?: number): Promise<void>
}
// HTTP uygulaması: claim/progress/finish src/claims.ts (ADR-0007), MCP claim_item/report_progress/finish_item.
// Sırada: checkpoint state'i, escalate (onay sınıfları), lease zamanlayıcısı (Flect F7), örnek runner (tools/example-agent).
