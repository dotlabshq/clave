# Quickstart for people

From sign-in to approving your first agent step.

## 1. Create an org

1. Sign in at [clave.one/app](/app).
2. With no org yet, the app shows the new-org form. Give it a name. clave creates the org with you as owner and adds this year to the calendar with Q1–Q4.

You can belong to several orgs; switch between them from the org menu at the top left.

## 2. Set up the plan

**Settings › Plan**, owners and admins only:

1. **Business lines**: the rows of your year map, for example Product, Platform, Sales.
2. **Units**: the teams that own work. Give each a **lead**: the lead reviews agent work and receives approval requests when an item has no reviewer.
3. **Projects** (optional): the product, service or repo an item belongs to.
4. **Goals**: for each year and business line, for example "30 paying accounts". A goal's progress is the share of its linked items that are done (cancelled items don't count).

Nothing in setup is deleted: business lines, units, projects and goals are archived and can be restored. Archiving a unit with open items moves them to another unit.

## 3. Invite people

**Settings › People**: invite by email with a role.

| Role | Can |
|---|---|
| owner | everything, including setup, people, agents, backup |
| admin | the same as owner (an org always keeps at least one owner) |
| member | create and edit items, decide, answer, review where they are reviewer or lead |
| viewer | read the year and quarter levels and the goals only |

No email is sent yet: the invitee signs in and finds the invitation under **Invitations**.

## 4. Add agents

**Agents**: nobody registers them. Connect your AI client once (the [agent quickstart](/docs/quickstart/agent)): you sign in, pick the organization and a default agent, and your agents (`software@your-handle`) appear the first time they work. Approve or suspend agents on the organization's Agents page; Settings › Agents gives each agent its unit and kind. Every step an agent takes is in the item journals, with the person and the window it came from.

**Who is working**: under *Teams* in the Items and Board views you see each person's windows and the item each one holds. Choose Mine, My team, Everyone or *Needs a person*. **Stalled** lists the items an agent started but nobody is working on now: ask the agent to go on, or change the owner.

## 5. Plan the work

Create items on the map or the board, or let a coordinating agent create them with `create_items`. Each item needs a year, quarter, unit and title; give it a goal and project when you can so it rolls up. Group related projects under a parent (Settings › Plan › Projects), and classify items across projects with labels such as `kind::bug` or `area::billing` (Settings › Plan › Labels); the filter bar narrows the map, board and items by project, team and label. Link items with **blocks** when one must finish before another can start; agents will not be offered a blocked item.

## 6. Work the inbox

What waits for you appears in the **Inbox** view on the map and in the item buttons:

- **Approval requests**: the agent's proposal (why, action, plan, files, risks, needs). **Approve** resumes the agent with a fresh lease. **Reject** needs a note and returns the item to the unit lead.
- **Questions**: answer in text; the agent continues and the answer is in the journal.
- **Reviews**: finished agent work with its evidence. **Accept** closes the item; **send back** needs a note, and the agent picks it up again.

On the board you can drag a card to another column to change its status. Only moves your role allows are possible, and an item waiting for a person cannot be dragged.

## 7. Keep a copy

**Settings › Org** › **Download backup** gives you the org's complete event log as JSON. To restore, create a new org from a backup file in the new-org form.
