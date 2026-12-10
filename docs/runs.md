# Runs, slots and the exclusive lock

Read this when `run-state.sh` refuses you, when a slot holds something you did
not expect, or when the precheck says a run died. The script is the one writer
of this state; this page says what it does, so you can tell what it told you.

## Runs side by side

Each tick starts a fresh session whenever the precheck finds work and a free
slot, so up to `slots` runs (default 3) work at once, one item each. Nothing
queues them: the platform runs fresh sessions concurrently. What keeps them
apart is three kinds of lock, taken atomically in `work/locks`:

| Lock | Taken by | Held for |
| --- | --- | --- |
| item `<KEY>` | `start <KEY>` | until its pull request merges, parked between turns — no two runs on one ticket |
| slot `<k>` | `start <n>`, unless all its pull requests are merged or closed | the turn's work — one worktree, one run; `park` or `finish` gives it back |
| exclusive | `lock` | the steps on what `exclusive` names; `unlock`, `park` or `finish` gives it back |

An item is held until its pull request is merged, not until it is opened or
approved: the session that opens it babysits it ([babysit.md](babysit.md)). While
it works it holds a slot; while a person moves it is **parked** — `park` gives
the slot and the exclusive lock back and keeps the item lock alone, so no other
run takes it and every slot stays free for other work.

**A lock never outlives its holder, nor dies before it.** A holder is the turn
that took the lock, dead when the runtime says its session is not running a
turn. A parked item lock's holder is what wakes its session: the precheck,
which watches it (`watched`); without a tick, its waiter, a process on this
boot, or a wake-up booked on the platform not yet past half an hour overdue.
Once the precheck messages the session for what landed, the item is held
fifteen minutes for it ([babysit.md](babysit.md) → **Held, then parked**); then
it is dead like any other, and the next tick takes the item over. A restart is
no proof: the locks live on the home volume and survive it, and the platform
resumes the interrupted turn, which still holds them. The direct session is the
one exception: it ends its turns between the operator's messages and to wait
for a background task, so its locks are stale only two hours after it took
them — `finish` gives them back sooner. The precheck sweeps dead
holders before every tick. A runtime that does not answer
frees nothing: a guess could hand a live run's slot to another.

## Slots

`work/slots/<k>` are worktrees of the checkout (and `work/also/<name>/<k>` of
another repository's, **Other repositories** below), created on first use and never
removed: what they keep is the build output, so the next item does not rebuild
from nothing. `start` puts its slot on the item's branch — the remote's tip
when there is one, else new from the default branch — and `git clean -fd`
removes untracked files there, never ignored ones. It prefers the slot the item
last used. `finish` detaches a saved slot, so the branch is free for any slot
next time.

That build output fills the disk. With `prune` set and less than
`prune_below_gb` GiB free, `start` runs `prune` in the checkout and in every
other slot no run holds, taking each slot's lock while it runs; a held slot is
its run's, and is left alone. `prune` deletes only what a build makes again.

**A closed slot**, one `slots_closed` names, finishes what it holds and takes
no new item: `start` passes it by, and the precheck counts only the open ones
as free. It keeps its worktree and its build output, so opening it again is
one key away. Raise `slots` with the new ones closed, then open them one by one
as the sandbox shows it can carry them. The control room draws a closed
slot's control rod in, and a click on a rod asks the agent to open or close it
— a change to `work/CONFIG.md`, so the direct session's.

## Other repositories

The work always comes from a ticket of `jira_project`, but may need changes in the
repositories `repos_also` names too — a library, a starter kit. For each one,
`run-state.sh also <owner/name>` clones it once to `work/<name>` and puts
`work/also/<name>/<k>` — a worktree of it for your slot — on the slot's
branch, refusing a repository `repos_also` does not allow. Work there as in the
slot, with **its** checks — its `AGENTS.md`, `CLAUDE.md` and task runner say
which; `verify` is `repo`'s — and open a pull request in it carrying
`label_mine`, which you create there when it is missing (`gh label create`).
Exactly one of the ticket's pull requests closes it — the one in `repo` when
there is one: `Fixes <KEY>` there, `Fixes <repo>#<n>` for an issue of another repository, and `Part of
<repo>#<n>` on every other. That line is how the precheck pairs each of them
with the ticket. `finish pr-opened <pr>...` takes them all, as `#<n>` and
`<owner/name>#<n>`, and refuses while a worktree is unpushed; `wait <pr>...`
babysits them together. A claim's labels stay on the ticket.

**`start` takes only what is ours.** Before any lock or slot, it reads the
item on GitHub and exits `1` when another agent has it: a claim without
`label_mine` (when set), or an open pull request naming the ticket that is not
ours — another author's, or without `label_mine`. A `pr<n>` item must be ours
the same way. GitHub unreadable, it refuses too. Leave such an
item untouched — no comment — and take the next.

**`start` never throws work away.** It exits `3`, and keeps the locks, when:

- the slot holds uncommitted changes or commits no remote has — a run that died
  before pushing. In that slot, commit and push them to their branch; when that
  branch is not the item you came for, push to `wip/<KEY>` and say so on that
  ticket. Then `start` again.
- your branch has local commits not on origin, or is checked out in a slot
  that is in use or unsaved: save or push them the same way.

A build that passes on a warm slot can fail from nothing. CI builds from
nothing, so that shows on the pull request; when it does, `git clean -fdx` in
your slot and build again before believing either result.

## Items

`work/items/<KEY>.md` is a cache the script keeps per ticket: its branch, last
slot, pull request, state, when a run last started on it (`seen_at`), and how
often a run died on it (`abandoned`). It is local to this sandbox and never
pushed — not to `repo`, not to the backup. What is true lives in the labels,
branches and pull requests on GitHub; a missing or deleted file costs nothing
but a warm slot. The precheck uses it to

- wake a pull request only for a review or failed check newer than `seen_at`,
  whichever run looked at it last;
- list an item `waiting-lock` once the lock is free, and `waiting-env` once an
  Environment is ([environments.md](environments.md) → **At the limit**);
- say how often a run died on a claimed ticket — the second time, release it.

## The exclusive lock

What `exclusive` names serves every slot, and anything that touches it —
setting it up, trying a change out, a suite run against it — changes what
every other branch would see. So: `verify` first, in your slot, without the
lock; then `run-state.sh lock`.

- **Granted:** do what needs it at once — `verify_exclusive`, and whatever
  trying the change out takes — then `run-state.sh unlock`. Told the last
  holder died mid-use: bring it back to a known state first
  ([exclusive.md](exclusive.md)).
- **In the direct session** too: a command on it run by hand, outside the
  lock, lands under some run's suite.
- **Refused:** another item holds it. Commit and push what you have, and
  finish `waiting-lock`. Do not wait in the turn: a later run picks the item
  up as soon as the lock is free.

## Reports

Nobody reads a scheduled run's turn, so every run ends with its outcome on
GitHub, and `finish` checks that it is there before it gives the item back —
`park` too, as for `pr-updated`, before it gives the slot back. It reads, never
writes:

- **Every outcome:** nothing unpushed in the slot. Commits on no remote whose
  content the default branch already has — a pull request merged by squash or
  rebase, its branch deleted — are pushed; the slot is left on the default
  branch's tip.
- **`pr-opened`:** the pull request is open, opened by `author`, says
  `Fixes <KEY>`, carries this run's session link, and `label_mine` when set.
- **Every other outcome:** a comment by `author` on the ticket or its pull
  request, written or edited since this run started, carrying this run's
  session id — the link from `session-link.sh` does; without `app_url`, write
  `Session <id>`.
- **`needs-info`, `blocked`, `released`:** the claim is off the ticket — the
  claimed label, and `label_mine` when set;
  `needs-info` carries `label_needs_info`, `blocked` the failed label.

Refused, it says what is missing: post it, then `finish` again. GitHub that
cannot be read does not keep the run open: it closes, and its `TICK.log` line
says `report=unverified`.

**A report says what a person needs, in a few lines:** what this run did, where
the item stands, what happens next and who acts — the agent on its next run, a
reviewer, the ticket's reporter. A pull request's own round comment
([babysit.md](babysit.md)) is that report. For outcomes that have nothing else
to post — `waiting-lock`, `waiting-env`, `nothing`, a resumed run's progress — keep one
status comment per ticket and edit it in place rather than adding a new one:
its first line `<!-- software-developer:status -->`, then the state and this
run's link.

## A dead run

The precheck names the item a dead run left, and lists it again. Its slot keeps
whatever it wrote; its branch has whatever it pushed. Resume from there: that
is why every run pushes before it finishes, and why `start` refuses to switch
a slot holding unsaved work.

Every slot held and none of the holders showing a sign of life — no phase
stamp, no transcript write — for `stuck_after_min` lets a diagnostic run
through ([diagnostic-run.md](diagnostic-run.md)).
