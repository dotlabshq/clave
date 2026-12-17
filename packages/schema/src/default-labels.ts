// Başlangıç label seti (#144): yeni bir org kurulumda ya da Ayarlar'daki "Load default labels" ile yükler.
// Tek kaynak burası; dotlabs'ın elle kurduğu setten şirkete özgü olmayanlar. area::* şirkete özgüdür: örnek grup,
// varsayılan yüklenmez. Anahtarlar LabelKey'e uyar, metinler İngilizce (ADR-0011).
export type DefaultLabel = { key: string; color: string; description: string }

export const DEFAULT_LABELS: readonly DefaultLabel[] = [
  { key: 'kind::bug', color: '#c0392b', description: 'Something is broken' },
  { key: 'kind::feature', color: '#27ae60', description: 'New capability' },
  { key: 'kind::chore', color: '#7f8c8d', description: 'Upkeep: upgrades, cleanup, migrations' },
  { key: 'kind::docs', color: '#8e44ad', description: 'Documentation' },
  { key: 'kind::research', color: '#16a085', description: 'Investigation or analysis; ends in a decision or doc' },
  { key: 'kind::incident', color: '#e67e22', description: 'Production outage or degradation' },
  { key: 'env::local', color: '#95a5a6', description: 'Local or dev only' },
  { key: 'env::staging', color: '#d4ac0d', description: 'Touches staging' },
  { key: 'env::prod', color: '#c0392b', description: 'Touches production' },
  { key: 'waiting::external', color: '#b7950b', description: 'On hold: waiting on another team, a vendor or a customer. Remove when unblocked.' },
  { key: 'urgent', color: '#e74c3c', description: 'Needs attention today' },
  { key: 'customer', color: '#f39c12', description: 'A customer is waiting on it or reported it' },
]

/** İsteğe bağlı örnek alan label'ları: şirket kendi alanlarına göre değiştirir. */
export const EXAMPLE_AREA_LABELS: readonly DefaultLabel[] = [
  { key: 'area::api', color: '#2f6fdb', description: 'API and domain rules' },
  { key: 'area::web', color: '#3b82c4', description: 'Web UI' },
  { key: 'area::infra', color: '#34495e', description: 'Hosting, deploys, networking' },
]
