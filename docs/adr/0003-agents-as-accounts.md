# 0003 — Agent'lar hesap; onay sınıfları

**Bağlam.** Birim agent'ları, ortak çalışan/araştırma agent'ları ve periyodik finans agent'ı işleri
yürütecek; insan onayı gerekince durup, onay gelince devam edecek.

**Karar.** Agent = Zitadel service account + `agents` projeksiyonunda kayıt; olaylarda `actor: agent:<id>`.
Her agent işinin bir insan reviewer'ı var, varsayılan birim lideri. Escalation sınıfları:
A (geri alınamaz) ve B (güven < 0,7) onay ister; C otomatik kapanır. Onay ayrı `approval` stream'i,
üst işi bloklar; red → iş reviewer'a döner. Claim `expectedVersion` ile, lease API zamanlayıcısıyla.

**Reddedilenler.** Agent'ın insan kimliğiyle yazması (izlenebilirlik biter). Onayın üst işin içinde
alan olarak tutulması (Inbox ve policy ayrımı zorlaşır). Temporal (checkpoint olayları yeterli).

**Sonuçlar.** Runner sözleşmesi: `claim → progress → checkpoint → escalate|review → finish`.
Her çıkarım maliyeti run'a yazılır (M4 raporları).
