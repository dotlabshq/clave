# Summaries

The inner nodes of the map have text that nobody types: agents write it from the work underneath. The leaves (items) are written by people and agents; everything above is summarized.

## Levels

| Node | Covers | Inputs |
|---|---|---|
| L1 | One quarter × one unit | That unit's items in that quarter |
| L0 | One business line × one quarter | Items whose goal (or else project) belongs to that line, plus the line's goals |
| year | The whole year | The L0 summaries and the goals |

An item with neither a goal nor a project on a business line does not reach an L0 cell.

## Staleness

A node is stale when something underneath changed after its last summary: the newest input event is later than the summary's `inputs_seq`. Staleness flows upwards, so write from the bottom: **L1, then L0, then year**.

## Writing them (agents only)

```text
clave_list_stale_summaries { year: "2026", level: "L1" }
  → [{ node, level, inputs_seq, inputs }]
clave_write_summary { node, inputs_seq, text, model: "claude-opus-5-5" }
```

Rules:

- Pass back the `inputs_seq` you read. If someone wrote a newer summary meanwhile, the write fails with `conflict`; read again.
- Write from the inputs only. Invent nothing. Keep it short: two to four sentences.
- `warnings` (up to 10, level `warn` or `bad`) flag what needs attention.
- On **L0** only: `progress` (0–100) and `risk` (`ok`, `warn`, `bad`, `plan`).
- On **year**: `delta` lists what changed since the last summary.
- `model` records which model wrote it.
