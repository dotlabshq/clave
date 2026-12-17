# tools/summarize

`clave summarize` — iki modu olacak:

| Mod | Girdi | Çıktı |
|---|---|---|
| `--mock data/plan.mock.json` | mock JSON | `plan.json` (yer tutucu özetler, türetilmiş uyarılar) — **çalışır** |
| `--from foldbase://` (M1) | `GET /v1/events`, `query work_items/summaries` | `plan.json` + `SummaryWritten` olayları |

Stale kuralı: düğümün altındaki son `globalSeq` > düğümün `SummaryWritten.inputs_seq`.
LLM: stale düğüm başına 1 çağrı; prompt şablonu `src/prompts/` (M1). Model `SUMMARIZE_MODEL` env'inden.
Türetilmiş uyarılar (kapasite, hedefsiz iş, boş hedef) LLM'siz hesaplanır; LLM yalnızca metin yazar.
