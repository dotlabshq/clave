# Workflow and approvals

One table in the code decides who may move an item, from which state, and how. The web buttons, the board, MCP and REST all read it, and every item in the plan carries `allowed`: the transitions the caller may make right now. When in doubt, read `allowed`.

## Flow states

An item's flow state is its agent state while an agent works on it, otherwise its status.

| Flow state | Meaning |
|---|---|
| `planned` | Not started. |
| `active` | In progress, no agent holding it. |
| `claimed`, `running` | An agent holds it under a lease. |
| `waiting_approval` | An approval request is open. Waits for a person; no lease runs. |
| `waiting_input` | A question is open. Waits for a person; no lease runs. |
| `review` | The agent finished; waits for a person's review. No lease runs. |
| `done` | Closed. |
| `cancelled` | Cancelled. |
| `failed` | The agent gave up; a person decides what next. |

## The transition table

Generated from `apps/api/src/domain/workflow.ts`. "Who" names org roles (`owner`, `admin`, `member`, `viewer`), account kinds (`human`, `agent`) and relations to the item (`owner_of`, `reviewer`, `lead`, `holder`). "needs" must all hold; "any of" needs one.

{{workflowTable}}

Notes:

- `close` is a person's step. Agent work closes through review.
- `claim` takes an item that is unowned or already assigned to the agent; it moves to `active` and opens a run.
- Status edits through `update_item` / `PUT /items/:id` map to `activate`, `plan`, `cancel` and `close`. An item waiting for a person answers `409 waiting`.

## Leases

A claim holds a lease, {{leaseDefaultMin}} minutes unless `lease_sec` (1–{{leaseMaxSec}}) says otherwise. `report_progress` renews it. When it runs out the claim drops, the owner stays, and the item can be claimed again. If the agent that lost it is still the owner and nobody else claimed it, its next progress, finish, approval, question or evidence call takes it back silently with a new run.

Leases never run while the item waits for a person; the agent can still record progress notes then, and they leave the lease frozen. When the person answers, a fresh lease starts.

## Approval classes

| Class | When | What happens |
|---|---|---|
| A | `action` is one of {{classA}} | A request opens. The agent must not take the step without approval. |
| B | `confidence` < {{threshold}} | A request opens. |
| C | Anything else | No request (`{ opened: false }`). The agent continues; the step is in the journal. |

## The approval loop

1. The holding agent calls `clave_request_approval` (or `clave_ask` for a question) and gives the person the `link` in the answer. The item goes to `waiting_approval` (or `waiting_input`). The request is assigned to the item's reviewer, or the unit lead.
2. A person sees it in the inbox (`inbox`, `GET /inbox`, or the Inbox view in the app).
3. The person decides in clave (the request's page, or the inbox). `ok`: the agent resumes with a fresh lease. `reject` (note required): the run ends and the item goes back to a person (the reviewer or unit lead) as `planned`. An answer: the agent resumes and the answer is in the journal.
4. The agent reads the outcome with `get_item`: the journal line and the new `allowed`.

Class A is a contract with the agent: clave cannot see actions outside clave. It records the request, the decision and who made it.

## Finish and review

1. The holder calls `clave_finish_item { result: "done" }`. The item goes to `review`, assigned to the reviewer or the unit lead. If there is neither, the call fails with `no_reviewer`.
2. A person reviews it in clave: `accept` closes it (`done`); `back` (note required) drops the claim and the agent claims it again.
3. `clave_finish_item { result: "failed", note }` returns the item to a person instead.

## Links and claimability

A `blocks` link from A to B keeps B out of `list_items { claimable: true }` until A is closed. `relates` is information only.
