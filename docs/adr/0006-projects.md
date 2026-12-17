# 0006 — Proje, plan kurulumunda bir kayıttır; iş isteğe bağlı `project` taşır

**Bağlam.** Bir işin hangi projeye ait olduğu yalnız hedef → iş kolu üzerinden çıkıyor. Hedefi olmayan
iş projesiz kalıyor; bir iş kolu birden çok projeyi kapsıyor ("Yeni ürünler": ReadWake, TunnelKit, FlowDesk;
"Platform": baseworks, foldbase, dotlabs-infra). Şirketin 20'yi aşkın deposu var ve her depoda açılan agent
oturumu "bu depoda bana düşen işler" sorusunu soruyor. Birim (ekip) ve iş kolu (plan satırı, hedeflerin yeri)
bu soruya cevap değil.

**Karar.**
- Proje `project` aggregate'ında olaydır: `ProjectDefined {key, name, sub, line, repo}`, stream `proj-<key>`.
  `line` isteğe bağlı iş kolu anahtarı, `repo` isteğe bağlı depo yolu (şirket köküne göre, ör.
  `projects/emailfs`; bilgi amaçlı, makineye göre değişebileceği için eşleştirmede kullanılmaz). Düzenleme
  aynı olayın yenisidir; anahtar addan türetilir ve değişmez (iş kolu ve birimle aynı).
- Proje iş kolu ve birim gibi kurulumun parçasıdır: sahip/yönetici tanımlar (`/setup/projects`), herkes okur.
- İş isteğe bağlı `project` taşır: `WorkItemCreated` ve `WorkItemEdited` payload'ında `project` (null
  varsayılan; eski olaylar geçerli kalır). API yazarken projenin tanımlı olduğunu doğrular. Hedef "neden",
  proje "nerede".
- L0 hücresi: hedefi o iş koluna bağlı işler; **hedefi yoksa projesinin iş koluna** bağlı işler. Hedefsiz ama
  projeli iş artık haritanın üst seviyesinde görünür.
- Depo bağlantısı depo tarafında: her deponun `AGENTS.md`'si clave proje anahtarını söyler; agent oturum
  başında `list_items {project, status}` ile kendi işlerini çeker.
- `plan.json` sözleşmesine eklemeli alanlar: üstte `projects: [{id, name, sub, line, repo}]`, işte
  `project`. Mevcut alanlar değişmez; prototip ve web kırılmaz.

**Reddedilenler.**
- Proje = iş kolu: iş kolu planın satırı ve hedeflerin yeri; her proje için satır haritayı şişirir, birden çok
  projeyi taşıyan bir iş kolu (yeni ürünler) ifade edilemez.
- Etiket listesi (çoka çok): bir işin sahibi olan proje belirsizleşir, filtre ve sayımlar çift sayar.
- Proje = birim: birim ekiptir; bir ekip birçok projeye, bir proje birden çok ekibe iş verir.
- Her proje ayrı org: şirket planı, hedefler ve özetler bölünür.
- Depo yolundan otomatik eşleştirme: yol makineye göre değişir; açık anahtar daha az sürpriz.

**Sonuçlar.**
- Yeni projeksiyon `clave_projects`; `clave_work_items`'a `project` sütunu. Projeksiyonlar rebuild'le gelir.
- REST: `/setup/projects` (ekle, düzenle), `/items` `project` alanı. MCP: `list_projects`, `add_project`,
  `update_project`; `list_items`, `create_item`, `update_item` `project` alır.
- Özet girdileri (`summaries.ts`): L0'ın işleri yukarıdaki kuralla; L1 değişmez.
- Mevcut işler projelere elle (MCP ile) bağlanır; hedefi olan işler de proje alır, hedefleri kalır.
- Haritada proje filtresi ve L3'te proje alanı web'in ayrı adımıdır.
