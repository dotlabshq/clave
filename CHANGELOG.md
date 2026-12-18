# Changelog

Versions of the clave-api and clave-web images (`ghcr.io/dotlabshq/clave-api`, `clave-web`); both
move together. The command line tool (`@dotlabshq/clave`) and the plugins have their own versions.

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
