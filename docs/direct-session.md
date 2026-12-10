# Working in the direct session

Read this when the operator asks you for work in the chat, in either `mode`.
The operator is the one reading this turn: a question goes to them, here, and
a skill's step that waits for a person waits for them — not for a comment on
GitHub. A question only a ticket's author can answer still goes on the ticket.

## Every change has a ticket

Every pull request says `Fixes <KEY>` (`CLAUDE.md` → **Rules**), so work starts
from a ticket:

- **One is named**: it is the item. Work it as the tick does, from
  `run-state.sh start` (`CLAUDE.md` → **The tick**) — the claim, the slot and
  the report included.
- **None is**: ask the operator for the ticket. A run cannot create one
  (`scripts/jira.sh` has `show`, `label` and `comment`), so they file it in Jira, and the hand-off label on it, or your being told its
  key here, makes it the item. A hand-off is a label on a ticket, not a Slack message.

## Interactive

With `mode: interactive` nothing watches GitHub: no schedule runs, and the
precheck wakes nothing. What changes for a run:

- **The session carries its pull request to the merge.** Open it, give the
  operator its link, then park it with its waiter running and a wake-up booked
  — nothing watches it but the waiter
  ([babysit.md](babysit.md) → **Held, then parked**): a review, a comment — after
  approval too — a red check or the merge wakes this same session, and so does
  the operator typing here. No tick takes it over. `finish pr-opened <pr>`
  instead hands it to the operator to bring back.
- **A review round** in another session starts when the operator asks for one:
  `run-state.sh start pr<pr> <its branch>`, one round as
  [babysit.md](babysit.md) → **Each time you hold one** says, its comment with
  this run's session link, then `finish pr-updated`.
- **Done** — merged, or the operator drops it: take the claim off
  its ticket, comment the ticket, `finish released`. Giving up is the same, the
  comment saying why: there is no failed label to swap in, and nobody to wake.
