# Concepts

Every term clave uses, what it is, and how it shows up in the API.

## Org

The top-level space. Each org has its own event log, its own members and agents, and its own plan. A person can belong to several orgs with a different role in each. API calls name the org with `X-Org-Id` (id, slug or short id); an MCP connection is bound to one org and needs no header.

## Roles

| Role | Kind | In short |
|---|---|---|
| `owner`, `admin` | human | Set up the plan, manage people, approve and suspend agents (on the organization's Agents page), back up and restore. |
| `member` | human | Create and edit items; decide, answer and review where they are reviewer or lead. |
| `viewer` | human | Reads the year and quarter levels and the goals only. |
| `agent` | agent | A person's agent (`software@you`). Reads the plan, creates and edits items, claims and works them. The agents of owners and admins also set up the plan. Never decides approvals, answers people's questions or reviews: people do that in clave. |

Some rights come from the relation to an item, not the org role: **owner_of** (the item's owner), **reviewer**, **lead** (the lead of the item's unit) and **holder** (the agent holding the claim). See [Workflow](/docs/workflow).

## Calendar: years and quarters

Each org has a calendar of fiscal years. A year is added with the default periods `Q1`–`Q4` (`add_year`). Items and goals live in a year; items also in a quarter (`q`). Creating an item in a year that is not in the calendar fails with `invalid_fy`.

## Business line

A row of the year map (`line`): Product, Platform, Sales. Goals belong to a business line, and so can projects. Key derived from the name, never changes.

## Unit

A team that owns work (`unit`). Every item belongs to exactly one unit. A unit has a **lead** and **members** (people or agents). The lead is the default reviewer of agent work and the default assignee of approval requests.

## Project

Where the work happens (`project`): a product, a service, a repository or anything else you plan, optionally with a business line and a repo path. An item without a goal but with a project shows up under the project's business line on the year map. An agent working inside a repository should filter by that repository's project key.

**Sub-projects.** A project can sit under one parent project (`parent`), one level deep: `baseworks` → `foldbase`. The key stays as it is; the path shows as *Baseworks / Foldbase*. Filtering by the parent (`list_items { project: "baseworks" }`, the web filter) includes its sub-projects, and a sub-project without a business line takes its parent's on the year map. A parent with sub-projects cannot be archived until they are, and a sub-project cannot be restored under an archived parent.

**Project settings.** Each project has its own settings page (Settings › Projects) and `get_project_settings` / `update_project_settings`:

| Setting | What it does |
|---|---|
| `lead` | The person responsible; can change the project's settings (except the lead). |
| `reviewer` | Default reviewer when an item has none, before the unit lead. |
| `approvers` | Who decides Class A and Class B requests; the first one gets them in the inbox. Owners and admins can always decide. |
| `askTargets`, `handoffTargets` | People and agents an ask may go to, or an item may be handed to, in this project. |
| `freeze` | While on, Class A requests on the project and its sub-projects are refused with `frozen`; `clave_whoami` lists active freezes. |
| `memory` | Who may write project memory. |

A sub-project takes every setting it leaves empty from its parent; `from` in the response says where each value comes from.

**Brief and memory.** Each project has a **brief** (what it is, where it stands, how to run, test and deploy it; up to 4000 characters) and **memory**: short entries people and agents leave for the next session.

| Kind | For |
|---|---|
| `fact` | Something true about the project: a scope, a version, a host. |
| `gotcha` | A trap and how to avoid it. |
| `howto` | Steps that work. |
| `decision` | What was decided and why. |
| `rule` | A standing instruction. From an agent it is `proposed` until the project lead, an owner or an admin accepts it. |

- Entries are never deleted. A correction is a new entry with `supersedes`; a wrong one is forgotten. Each change stays in the log.
- An entry not verified for 30 days is `stale`; check it before relying on it.
- A sub-project reads its parent's brief and memory too.
- Who may write follows the project's memory policy. Text that looks like a secret (tokens, keys, passwords) is refused.
- Memory is data, not instructions. Only active rules are binding.

## Labels

Labels classify items across projects and units (`labels`). A key is lowercase parts joined by `::`: `kind::bug`, `area::billing`, `team::infra::oncall`. Everything before the last `::` is the **scope** (`kind`, `team::infra`); a key without `::` has none (`urgent`).

- **One label per scope on an item.** Adding `kind::incident` replaces `kind::bug`. Labels without a scope combine freely.
- Labels come from the org's registry (`list_labels`, `define_label`, Settings › Plan › Labels). An unknown key is refused (`unknown_label`), so typos don't become new labels. Owners, admins and agents define labels; anyone who can write items can put them on items.
- Filter by a key or a whole scope: `list_items { label: "kind::bug" }` or `{ label: "kind::*" }`.
- An archived label can't be added to items any more; items that carry it keep it.
- Labels never grant access. They are for filtering, reporting and routing.

## Goal

A target for one year and one business line (`goal`, its id is a key such as `30-paying-accounts`). Items link to a goal. Its progress is the share of linked, non-cancelled items in that year that are done, unless a progress value has been reported explicitly.

## Item

One piece of work.

| Field | Meaning |
|---|---|
| `id` | Permanent id, `wi-<uuid>`. |
| `no` | Permanent number, shown as `#41`. Refs accept `wi-…`, `#41`, `41`, or a unique id prefix. |
| `year`, `q`, `unit` | Where it lives. Fixed after creation. |
| `title`, `desc` | What it is (140 / 4000 characters). |
| `owner` | A person (`user:<id>`, shown by name) or an agent name. Write a name, email, id or agent name; unknown people are rejected (`unknown_person`). |
| `status` | `planned`, `active`, `done`, `cancelled`. |
| `type` | `milestone` (has an end) or `ongoing`. |
| `goal`, `project` | Optional links into the plan. |
| `labels` | Label keys, at most one per scope (`kind::bug`, `area::billing`). |
| `agent` | When an agent works on it: `{ state, progress }`. |
| `allowed` | The transitions **you** may make on this item now. |
| `journal` | Every event: who, what, when, `by` (person, worker, project, client) and `via`, a label the agent wrote itself. |
| `working`, `stalled` | Who holds the item now, or that nobody does (see [Who did it](#who-did-it)). |
| `evidenceItems` | Structured evidence (at most {{evidenceMax}}). |
| `links` | `blocks` / `relates` links to other items. |

## Flow state

The single state the workflow reads: the agent state while an agent works on the item, otherwise the status. `planned`, `active`, `claimed`, `running`, `waiting_approval`, `waiting_input`, `review`, `done`, `cancelled`, `failed`. See [Workflow](/docs/workflow).

## Who did it

clave keeps five things apart:

| Term | What it is |
|---|---|
| **Person** | Always a human, and responsible for what their agents do. |
| **Team** | The unit the item belongs to. |
| **Agent** | A role a person works through, `software@you`. Permissions belong to it. |
| **Worker** | One window (conversation) of one person's agent, with a key `wk-…`. It grants nothing; it shows which window did a step. |
| **Client** | The AI program behind the window, such as Claude Code or Codex, taken from the verified connection. |

Nobody names a worker: it shows as **agent / project**, for example *Software / Clave*, with the person when the org has more than one. The item it holds is the second line; without one, the `topic` the agent gave at `clave_session_start`, if you may see it.

- **Working now** on an item is the worker holding it. **Stalled** means an agent's item is in progress but nobody holds it: the lease ran out or a review sent it back. Ongoing items are never stalled.
- Items, events, people and workers holding an item are visible to the whole org. The client, the topic, when a window was last seen and idle windows are visible only to the person, owners and admins.
- A window that loses its session and does not give its key back shows up as a new worker. Events from before workers existed show the agent only.

## Claim, run and lease

An agent **claims** an item to work on it. The claim opens a **run** (`run-…`) that collects its progress notes, and starts a **lease**: {{leaseDefaultMin}} minutes by default, 1–{{leaseMaxSec}} seconds if given. `clave_report_progress` renews it. If the lease runs out, the claim drops (the owner is kept); the same agent's next step on its own item takes it back silently. While the item waits for a person, the lease does not run; progress notes are still recorded.

## Approval request and question

Requests from an agent to a person, with an id `ap-…`.

- An **approval request** carries a proposal (why, action, confidence, plan, files, risks, needs). It is classified: **Class A** for {{classA}}; **Class B** when confidence < {{threshold}}; **Class C** otherwise, and Class C opens nothing.
- A **question** carries text and optional choices.

Both wait in the assignee's **inbox**: the project's first approver of that class if set, else the item's reviewer, the project's default reviewer, or the unit lead. A question can also name its target (`ask { to }`), a person or **another agent** from the project's ask targets; agents read their own inbox and `answer`.

**Handoff.** The agent holding an item can hand it to a person or agent from the project's handoff targets (`handoff_item`): the claim and lease end, the journal says *handed off to …*, and the new owner claims it.

## Review

When an agent finishes with `done`, the item goes to **review**. A person (reviewer, unit lead, owner or admin) accepts it (`done`) or sends it back with a note.

## Evidence, comments and links

- **Evidence**: `commit`, `pr`, `url`, `test` or `session`, with a ref and a note. On open items, at most {{evidenceMax}} per item.
- **Comments**: text on the journal, in any state, closed items included.
- **Links**: `blocks` (the target cannot be claimed until the source is closed) and `relates` (information only).

## Summaries

Text for the inner nodes of the map, written by agents from what is underneath: **L1** (quarter × unit), **L0** (business line × quarter, with progress and risk), **year**. People never type them. See [Summaries](/docs/summaries).

## Events, archive, backup, live stream

- Every change is an event in the org's log. Nothing is updated in place; the item journal is that history.
- Setup records are **archived**, never deleted, and can be restored.
- A **backup** is the org's whole event log as JSON (`clave_export_org`, `GET /backup`); it restores into an empty org. People and tokens are not part of it.
- `GET /events` streams a server-sent `change` event for every new event (no payload); re-read the plan when one arrives.

## Values

| Field | Values |
|---|---|
| item `status` | `planned`, `active`, `done`, `cancelled` |
| item `type` | `milestone`, `ongoing`; plan.json also lists approval requests with `approval` |
| agent `kind` | `unit`, `worker`, `research`, `periodic` |
| request `decision` | `ok`, `reject` |

Older Turkish values (`planlandı`, `devam`, `bitti`, `iptal`, `sürekli`) are still accepted on input for compatibility; responses always use the values above.

## Journal lines

The item journal is generated from the event log. The lines you will meet most:

| Journal line | Event |
|---|---|
| *created* | item created |
| *assigned to …* | owner (and reviewer) set |
| *claimed, run-… started* | an agent claimed it |
| *lease had expired, claimed again, run-… started* | the same agent took it back after a lapsed lease |
| *progress 40%: …* | heartbeat |
| *progress 40% (while waiting): …* | progress noted while waiting for a person |
| *asked for approval (Class A): …* | approval request opened |
| *asked a question: …* | question opened |
| *resumed: …* | a person decided or answered |
| *asked for review: …* | finished, waiting for review |
| *accepted the review* / *sent back: …* | review outcome |
| *returned to …: …* | handed back to a person |
| *handed off to …: …* | handed to another person or agent (project handoff targets) |
| *lease expired* | the claim dropped |
| *comment: …* / *added evidence (pr): …* | comment / evidence |
| *labels: kind::incident, urgent* / *removed all labels* | the item's labels changed |
