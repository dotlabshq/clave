# 0004 — Domain mantığı Hono BFF'de

**Bağlam.** foldbase fold kuralları bilerek saf (`upsert/inc/delete`); durum makinesi, lease,
escalation ve loop'lar bir yerde yaşamalı. Tarayıcı foldbase'e doğrudan bağlanamaz (ADR).

**Karar.** Hono (TS) BFF: olay yazma zinciri (approval → item → run sırası), SSE relay, claim/lease,
loop runner, OIDC. foldbase'e tek istemci bu.

**Reddedilenler.** Python FastAPI (Mart Clave'i): foldbase authoring dili TS/zod, web de TS;
tek dil. Domain mantığını fold'a sızdırmak: manifesto ihlali, test edilemez.

**Sonuçlar.** API testleri gerçek foldbase binary'sine karşı. Agent runner'lar API'nin HTTP/SSE
sözleşmesini kullanır, foldbase'i görmez.
