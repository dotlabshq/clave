# Changelog

Versions of the clave-api and clave-web images (`ghcr.io/dotlabshq/clave-api`, `clave-web`); both
move together. The command line tool (`@dotlabshq/clave`) and the plugins have their own versions.

## 0.20.7

### Changed

- System view: **Projects** lists every project with agent work, each closed until you open it with +, and
  **Focus** shows every agent with work in the chosen project; both use the same agent states as Live. Projects no
  longer shows the business-line tree; the Map view gives the overview of all projects.
- Dark theme: the softer System colors now apply to the whole panel (Board, Map, Items, settings). The light theme
  and the public site are unchanged.

### Upgrading

No settings change.

## 0.20.6

### Changed

- System view, Live mode: every agent with active work in the period now shows at its desk, next to the project of
  its first item, also when nobody holds the item right now. States: Running, Claimed, Waiting (for a review,
  approval or answer) and Assigned (dimmed, no motion). Before, Live was empty whenever no agent held a lease.

### Upgrading

No settings change.

## 0.20.5

### Changed

- System view: three modes. **Live** (the default) shows only the projects where an agent holds work, each agent at
  its desk with its current item, state and progress; **Projects** is the earlier scene; **Focus** shows one project.
  Selecting an agent opens an inspector (item, state, last checkpoint, recent events). Motion can be paused and
  follows reduced-motion settings; the event stream can be folded.

### Upgrading

No settings change.

## 0.20.4

### Changed

- The sign-up mark is a one-time `?signup=1` in the panel's address, removed as soon as it is read; the
  `clave_signup` cookie from 0.20.3 is gone. clave sets no cookie for counting.
- Update `@baseworks/mcp` to 0.4.0.

### Upgrading

No settings change.

## 0.20.3

### Added

- Public pages have a place for a visit counter: `components/site/Analytics.tsx`, empty in this
  repository, so a self-hosted install loads nothing. A hosted build can replace the file.
- When a person creates their first org, the panel renders that counter once with the event `signup`
  (a one-time `clave_signup` cookie; no person, org or other property). A second org is not a sign-up.

### Upgrading

No settings change.

## 0.20.2

The panel reacts faster: decisions and live changes reload one item, not the whole plan.

### Changed

- `plan.json` carries each item's newest 3 journal and evidence rows; `journalCount` and
  `evidenceCount` give the full count when the list is cut
  ([ADR-0017](docs/adr/0017-plan-item-tail-live-patch.md)). The panel loads the rest when an item's
  detail opens. For a large org this makes `plan.json` about a third of its size.
- The panel reloads only the changed item after a decision, an answer, a save or a live change; other
  changes (setup, goals, sessions) still reload the whole plan.
- The panel's `plan.json` is sent gzip-compressed when the browser accepts it.
- Panel, **System**: projects sit in rows by business line under the org, with straight links,
  instead of rings. Quiet projects are small and faded; running and waiting work move along the
  links. The scene is a fixed-height canvas: the wheel zooms, dragging the background pans.

### Added

- `GET /items/:id`: one item or request in full (whole journal and evidence) with its recent
  event-stream rows, by id, `#number` or prefix, with the same visibility as `plan.json`. MCP
  `clave_get_item` uses it.

### Fixed

- Orgs with more than 10,000 events: `plan.json`, the live stream, summaries and renumbering read
  only the oldest 10,000 events, so the newest journal rows went missing. The event log is now read
  in pages to its end.

### Upgrading

No settings change. A client that read whole journals from `plan.json` should read them from
`GET /items/:id` (or MCP `clave_get_item`).

## 0.20.1

### Fixed

- Panel, **System**: the scene now draws up to 40 projects on rings; it used to fall back to cards
  above 16, so the Scene switch seemed to do nothing. Above 40 the cards stay, with a note.
- Panel: after accepting or sending back a review, approving, rejecting or answering, the item's
  detail closes and the result shows as a short notice.

### Upgrading

No settings change.

## 0.20.0

A new look for the panel's Board, System and Map, and goals you can measure with a number.

### Added

- Goals can carry a numeric measure: a unit, a start value and a target value
  ([ADR-0016](docs/adr/0016-goal-measure-capacity-events.md)). `clave_measure_goal` and
  `POST /goals/:fy/:key/measurements` record a measurement; owners, admins, the lead of the goal's
  unit and that unit's agents may record. A goal with a measurement takes its progress from the last
  one; without one, progress comes from reported progress or closed items, as before.
- Capacity: how many items a project or an agent can carry at once (project settings,
  `clave_update_agent`). The panel shows the load against it. It is a guide and limits nothing.
- Settings: the measure and a form to record a measurement on a goal, capacity on a project and on an
  agent.
- Panel, **System**: projects around the organization with their load, the agents working in each
  project, open agent windows and the events of the last 7 days. The scene zooms and pans, and
  projects can be dragged; their places are remembered in the browser.
- Panel, **Map**: an island for each business line shows progress by the selected quarter, from the
  line's measured goals or else the quarter's summary. The year grid is the other view. More than 6
  business lines, or a narrow screen, keep the grid.
- Panel, **Board**: five lanes (Planned, In progress, Running, Waiting, Done), a Start action on
  cards and an optional harbor scene.
- `plan.json`: `measure` on goals, `load` on projects and agents, `at` (ISO time) on journal and
  evidence rows, and `events[]`, the events of the last 7 days.

### Changed

- The Map opens on the islands when the organization has 1 to 6 business lines; **Year grid** switches
  back, and the choice is remembered in the browser.
- On the Board an item an agent holds sits in **Running** and cannot be dragged.

### Upgrading

No settings change. The read models get new columns when clave-api starts; existing goals have no
measure and existing projects and agents have no capacity until you set them.

## 0.19.2

### Fixed

- Extensions: `caller()` returns the person's email again. The sign-in token carries none, so it was
  always missing; it now comes from the org's member list, or from iam-service when it is not there.
  Without an extension nothing changes.

### Upgrading

No settings or data change.

## 0.19.1

### Fixed

- Panel: an agent's windows showed under **No team** when its profile named no team, or one that no
  longer exists. The team now comes from the agent's profile, then from a team with the agent's name,
  then from the person's own team. A person in several teams is not put under one of them by chance:
  such a window stays under No team.
- Panel: on screens up to 900 px wide, opening an item scrolls to its details, which are below the
  list. Closing them goes back to the item's row.

### Upgrading

No settings or data change.

## 0.19.0

Shows who did the work: which person, through which agent, from which window.

### Added

- Every step an agent writes records the person, the window (worker), the project and the verified
  client ([ADR-0015](docs/adr/0015-who-did-it.md)). The server fills this in.
- `clave_session_start` takes `topic` (what the conversation is about) and returns `worker`, the
  window's key. After a lost session, `clave_session_start { worker }` brings back the role, project
  and topic.
- Panel: an item shows its team, who is responsible and who is working on it now. An agent's item in
  progress that nobody holds shows as **Stalled**.
- Panel: the sidebar lists people and their windows under each team, with the filters Mine, My team,
  Everyone and Needs a person. It replaces the Teams and Agents lists.
- `plan.json`: `by` on journal and evidence rows, `working` and `stalled` on items, `workers[]`.

### Changed

- The client, the topic, when a window was last seen and idle windows are visible only to the person,
  owners and admins. The `via` label of an agent's step follows the same rule.
- Repeated progress reports fold into one line, and every count in the sidebar is the number of items
  it opens.

### Fixed

- `held_by_other_session` on an item you claimed yourself, after your client reconnected:
  `clave_report_progress` and `clave_finish_item` take `run`, the `runId` from the claim.
- A backup with agent sessions in it could not be restored.

### Upgrading

No settings change. Events written before 0.19.0 show the agent only. Agent items that nobody holds
show as Stalled right after the upgrade; that is their real state. A backup made with 0.19.0 can't be
restored into an older version.

## 0.18.1

First release of the public images.
