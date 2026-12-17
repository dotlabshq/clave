// plan.json / REST / MCP sözleşmesinin değerleri (ADR-0011): İngilizce. Olaylar zaten İngilizce; sözleşme yalnız
// tipte farklı ad kullanır (olayda `periodic`, sözleşmede `ongoing`). Eski Türkçe değerler girişte takma ad olarak
// kabul edilir (mevcut agent'lar ve prototip formu kırılmasın); çıkış her zaman İngilizce.

export const ITEM_STATUS = ['planned', 'active', 'done', 'cancelled'] as const
export const ITEM_TYPE = ['milestone', 'ongoing'] as const
export type ContractStatus = (typeof ITEM_STATUS)[number]
export type ContractType = (typeof ITEM_TYPE)[number]

/** Girişte kabul edilen eski (Türkçe) değerler → sözleşme değeri. */
export const STATUS_ALIASES: Record<string, ContractStatus> = { planlandı: 'planned', devam: 'active', bitti: 'done', iptal: 'cancelled' }
export const TYPE_ALIASES: Record<string, ContractType> = { sürekli: 'ongoing', periodic: 'ongoing' }
export const AGENT_KIND_ALIASES: Record<string, string> = { birim: 'unit', çalışan: 'worker', araştırma: 'research', periyodik: 'periodic' }
export const LOOP_STATUS_ALIASES: Record<string, string> = { aktif: 'active', 'onay bekliyor': 'waiting_approval', durduruldu: 'paused' }

/** Sözleşme ya da takma ad → sözleşme durumu; tanınmazsa null. */
export function itemStatus(v: string): ContractStatus | null {
  if ((ITEM_STATUS as readonly string[]).includes(v)) return v as ContractStatus
  return STATUS_ALIASES[v] ?? null
}
/** Sözleşme ya da takma ad → sözleşme tipi; tanınmazsa null. */
export function itemType(v: string): ContractType | null {
  if ((ITEM_TYPE as readonly string[]).includes(v)) return v as ContractType
  return TYPE_ALIASES[v] ?? null
}

/** Sözleşme tipi ↔ olaydaki tip. Onay kayıtları planda `approval`; `research` sözleşmede milestone görünür. */
export const TYPE_TO_EVENT: Record<ContractType, 'milestone' | 'periodic'> = { milestone: 'milestone', ongoing: 'periodic' }
export const TYPE_FROM_EVENT: Record<string, ContractType | 'approval'> = { milestone: 'milestone', periodic: 'ongoing', research: 'milestone', approval: 'approval' }
