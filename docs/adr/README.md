# ADR'ler

| # | Karar | Durum |
|---|---|---|
| [0001](0001-foldbase-as-log.md) | Doğruluk kaynağı foldbase olay günlüğü; Redmine, Postgres-doğrudan ve DuckDB-çekirdek reddedildi | kabul |
| [0002](0002-semantic-zoom-ui.md) | UI semantik zoom; iç düğümleri yalnızca AI yazar | kabul |
| [0003](0003-agents-as-accounts.md) | Agent'lar hesap; onay sınıfları A/B/C; reviewer = birim lideri | kabul |
| [0004](0004-hono-bff-domain.md) | Domain mantığı Hono BFF'de; fold kuralları saf | kabul |
| [0005](0005-org-period-calendar.md) | Dönemler org takviminden (özel liste, varsayılan Q1–Q4); iş `period` + isteğe bağlı `dueAt` | kabul |
| [0006](0006-projects.md) | Proje kurulumda bir kayıt (`ProjectDefined`, iş kolu ve depo bilgisiyle); iş isteğe bağlı `project`; hedefsiz iş L0'a projesinden düşer | kabul |
| [0007](0007-claim-lease.md) | Agent işi çekerek alır (sahipsiz ya da kendi); lease heartbeat'le uzar, zamanlayıcı yokken okumada düşer; finish → review | kabul |
| [0008](0008-archive-setup-records.md) | Kurulum kayıtları silinmez, arşivlenir (`*Archived`/`*Restored`); açık işi olan birim `moveTo` ile arşivlenir, işler `WorkItemUnitChanged` ile taşınır | kabul |
| [0009](0009-org-backup.md) | Org yedeği tenant olay günlüğüdür; geri yükleme yalnız boş org'a, aynı sırayla ve yeni olay id'leriyle | kabul |
| [0010](0010-human-agent-workflow.md) | İnsan ve agent aynı akışta: tek geçiş tablosu (`workflow.ts`, `allowed`), insana geçen durumlar lease'siz, istek = onay + soru (yapılı teklif), yorum ve yapılı kanıt, kalıcı numara, bağlar, kimlik referansları | öneri |
| [0011](0011-english-contract-values.md) | Sözleşme değerleri İngilizce (`planned`, `active`, `done`, `cancelled`; `milestone`, `ongoing`, `approval`; …); eski Türkçe değerler girişte takma ad; prototip motoru planı alırken çevirir | kabul |
| [0012](0012-sub-projects-scoped-labels.md) | Sub-project: project `parent`, derinlik 2, filtre ve özette rollup; scoped label: registry (`lbl-<key>`), `scope::value` scope başına tek, işte tam küme (`WorkItemLabelsSet`); label yetki taşımaz | öneri |
| [0013](0013-project-settings-memory-updates.md) | Project settings (`ProjectSettingsChanged`, tam küme, sub-project miras alır) ve kendi sayfası; freeze Class A'yı durdurur; ask/handoff agent'a da gider (`askTargets`, `handoffTargets`, agent inbox); project memory (`mem-<id>`, brief, `rule` insan onayıyla) ve `session_start` / `my_updates { since }` | öneri |
| [0014](0014-goal-owner-description-target.md) | Hedefe isteğe bağlı sahip birim (`unit`), açıklama ve ölçü (`target`); plan.json goals bunları taşır; hedefe çeyrek ve project eklenmez | kabul |
| [0015](0015-who-did-it.md) | İşi kim yaptı: kişi, takım, agent, worker (pencere, `wk-…`), istemci; her agent olayının `metadata`'sında sunucu yazar; ad = agent / project, `session_start` yalnız `topic` ve `worker` alır; plan.json `by`; istemci ve konu yalnız kişiye, sahip ve yöneticiye | kabul |
| [0016](0016-goal-measure-capacity-events.md) | Sayısal hedef (`measure`, `GoalMeasured`; ilerleme önce ölçümden), kapasite = aynı anda iş sayısı (project ayarı, `AgentCapacitySet`; yük API'de, sınır değil), olay akışı (`events[]`, satırlarda `at`) | kabul |
| [0017](0017-plan-item-tail-live-patch.md) | plan.json işin son 3 günlük ve kanıt satırını taşır (`journalCount`, `evidenceCount`); tam iş `GET /items/:id` (aynı süzgeç, MCP `get_item`); canlı akışta değişen iş tek başına çekilir; tenant günlüğü sayfalanarak okunur | kabul |

Şablon: Bağlam · Karar · Reddedilenler (neden) · Sonuçlar. Kısa tut; 1 sayfa.
