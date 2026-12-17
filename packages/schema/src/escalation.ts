// Onay sınıfları — tek yer. AGENTS.md kural 4.
import type { z } from 'zod'
import type { Cls } from './events'
export type ApprovalClass = z.infer<typeof Cls>
export const CONFIDENCE_THRESHOLD = 0.7
export const CLASS_A_ACTIONS = ['delete', 'publish_external', 'ledger_close', 'money_transfer', 'prod_config'] as const
export function classify(action: string, confidence: number): ApprovalClass {
  if ((CLASS_A_ACTIONS as readonly string[]).includes(action)) return 'A'
  if (confidence < CONFIDENCE_THRESHOLD) return 'B'
  return 'C'
}
export const LEASE_MS: Record<string, number> = { birim: 30 * 60_000, çalışan: 2 * 3_600_000, araştırma: 2 * 3_600_000, periyodik: 15 * 60_000 }
