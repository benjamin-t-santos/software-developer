# Changelog

**Migration instructions, not a change log.** Per version, the idempotent
**Upgrade** steps a deployed instance applies when it crosses that version —
what to run, update or change: schedules, config keys, state formats. Most
versions need nothing. What changed and why lives in the pull requests.

Applying the kit never touches an agent already created from it, so an instance
crosses a version only when its operator walks it through these steps, in the
direct session.

## 7.0.0 — 2026-12-10

**The tickets come from Jira; the code still goes to GitHub.** A ticket
carrying the hand-off label in `jira_project` is the work order, its labels are
the claim, and its comments carry the run's reports; the pull request closes it
with `Fixes <KEY>`. An item is a ticket key now — `ABC-123` — so a branch, an
item file, an Environment (`issue-abc-123`) and a pull request all name the
same thing, and `Fixes #<n>` no longer pairs anything. GitHub is unchanged as
the code side: clone, branch, push, pull request, review.

The tracker is read and written over Jira's REST API by the app itself —
tickets, labels, comments, who put the hand-off label on — so no run builds a
REST call. The precheck says when Jira could not be read rather than counting
it as no work, and `verify --live` runs the precheck's detection.

The Slack flows that filed and grilled GitHub issues are gone, with their keys
(`skill_grill`, `skill_file_issue`, `slack_handoff`): the tracker client has
no create yet, so a run can no longer create a ticket — `gh issue create` had
no Jira equivalent; adding one restores it, and nothing needs it now. Slack's notifications, auto-merge and UI-review
posts are unchanged.

**Upgrade (operator only):**

1. Create a header connection to the Jira site — host `<site>`, header
   `Authorization`, the token's value format — and grant it to the agent:
   `dam connection connect custom-header --host <site> --header-name
   Authorization --value-format "<as the token is sent>"`, then
   `dam connection grant <agent> --connection <name>`.
2. Add `- jira_site: <host>`, `- jira_project: <KEY>` and, if the tickets live
   in one, `- jira_component: <component>` to `work/CONFIG.md`.
3. Put the hand-off label on the tickets: `label_handoff` defaults to
   `agent/implement`; the claim, `agent/in-progress`, and the rest are read and
   written on the ticket now, so the GitHub labels of the same name are no
   longer read.
4. Remove `skill_grill`, `skill_file_issue` and `slack_handoff` from
   `work/CONFIG.md` if set — the verifier fails on a retired key.
5. Every item in progress at the upgrade is orphaned: its file is named for a
   GitHub issue number, and its pull request says `Fixes #<n>`. Let its pull
   request land, then delete `work/items/<n>.md`, or re-open the work on a
   ticket.
6. `bash "$HOME/scripts/verify-onboarding.sh" --live` — `live.precheck`, which reads
   the tracker, must pass before the first tick.

## 6.19.0 — 2026-11-27

**Every pull request says who asked for it, where, and whose agent built it.**
Its body opens with `Requested by <who> <where> — implemented by <agent>,
<operator>'s agent`: the person who asked in Slack, with a link to the thread,
or the account that put the hand-off label on the issue
([`implement-issue`](.agents/skills/implement-issue/SKILL.md) → **6**).
`public-check.sh` lets the Slack thread's link through on that line alone. The
new key `operator` is the name of the person whose agent this is.

**Upgrade (operator only):** add `- operator: <your name>` to
`work/CONFIG.md`. Without it, the line names the agent alone.

## 6.18.0 — 2026-11-13

**Who hands an issue off on GitHub can hear of it in a Slack direct message.**
With the new key `slack_people` — `login=<Slack user id>` pairs — `park` and
`finish` also print a `notify:` line for a direct message to the person who
last put the hand-off label on the issue, when it is ready to merge, needs
info or is blocked ([`docs/notify.md`](docs/notify.md) → **A direct message**).
A hand-off from Slack is left out: its thread reaches who asked. Off by
default.

**Upgrade (operator only):** to turn it on, add `slack_people` to
`work/CONFIG.md`, a pair for each person, their Slack user id from
`describe_channel_users`, e.g. `- slack_people: alice=U0123ABCD`. Without it,
nothing changes.

## 6.17.1 — 2026-11-12

**The kit declares no compute size and no disk.** `kit.yaml` no longer carries
`backend`, or a `resources` block. The platform has neither: the sandbox is a
VM, and a machine draws CPU and memory from its owner's pools, so a kit cannot
size one; its disk is sparse and a new machine is created at the owner's
storage pool, so a `storage` a kit declared reserved nothing. The platform's
schema had already dropped the fields, and read them only to discard them.

**Upgrade:** nothing. An agent created from an earlier version keeps the spec
it was created with, and nothing reads the kit's fields again.

## 6.17.0 — 2026-11-10

**The precheck watches a parked item; nothing waits in the sandbox.** `park`
ends the turn with nothing running: the tick's precheck, which reads the pull
requests anyway, messages the parked session when a review, a person's comment,
a failed check, a conflict or the merge lands after its last round — and
nothing else wakes it. The two-hour waiter, and its wake every two hours to
start it again, is left only where no tick runs: a person's session, or
`schedules` without `tick`. A session not back within fifteen minutes is handed
to a fresh run, as before.

**Upgrade:** nothing. An item parked before this version moves over by itself:
its running waiter hands it to the precheck when it next ends, and one lost to a
restart is watched instead of messaged.

## 6.16.2 — 2026-11-10

**An item with work pushed past its merged pull requests is not done.** `start`
releases an item whose recorded pull requests are all merged or closed only
when the branch it starts on holds nothing the default branch lacks. An issue
planned as several pull requests keeps its next one's work on a branch of its
own, and `start` now takes a slot for it there instead of releasing the item.

**Upgrade:** nothing.

## 6.16.1 — 2026-11-10

**A run asks for review with the reviewer's own label, and never creates one.**
A review bot that names its labels in its review — a full review, and a delta
review of the new commits — is asked with those; `label_review` is the fallback
when it names none. A run no longer creates a label to request review: a label
the repository does not have is the wrong name, and nothing reads it.

**Upgrade:** in the direct session, check that `label_review` in
`work/CONFIG.md` is a label the review bot reads — its documented trigger, not
a lookalike — and fix it there when it is not. Labels a run created by mistake
are deleted by a person with triage rights, after `label_review` no longer
names them.

## 6.16.0 — 2026-11-10

**Prune the free slots' build output when the disk runs low.** Two optional
keys: `prune`, the command that deletes a checkout's rebuildable build output,
and `prune_below_gb`, default 20. With less free than that, `start` runs
`prune` in the checkout and in every slot no run holds, each slot locked while
it runs; a held slot and the run's own are left alone. Without `prune`,
nothing changes.

**Upgrade:** optional, in the direct session — add `- prune: <command>` to
`work/CONFIG.md`.
## 6.15.2 — 2026-11-05

**A demo shows the change for real, or there is none.** A demo Environment
holds a working example of what the change is about, made through the app, and
its steps work for a person who opens the link cold. A change the install
cannot show without faking its data in the page gets no demo: its Environment
is not made, or is deleted, and the body says why in one line.

**Upgrade:** nothing.

## 6.15.1 — 2026-11-04

**Releasing a merged item takes no slot.** `start` on an item whose pull
requests are all merged or closed takes the item alone, so its release no longer
waits for a free slot.

**Upgrade:** nothing.

## 6.15.0 — 2026-11-03

**An issue's Environment can be a demo, not a check.** A new key,
`demo_environment`, names the install of the branch into `{environment}`. A
change a person can see, or labelled `label_ui_review`, gets it once its pull
request is ready for review: screenshots taken there and a `## Demo` section in
the body. It never holds a pull request back — no room or a failed install is
one line in the body. With `verify_environment` set too, both use the one
Environment and its one install (`docs/environments.md`).

**Upgrade:**

1. Operator only: offer `demo_environment`. On a yes, write
   `- demo_environment: <the install into {environment}>` to `work/CONFIG.md`;
   to make the demo the only use of Environments, drop `verify_environment`
   and, with no `verify_exclusive`, `verify_required_paths` too.
2. Run `bash "$HOME/scripts/verify-onboarding.sh" --config`.

## 6.14.0 — 2026-11-03

**Slack may ask for auto-merge on a pull request of yours.** A new key,
`slack_automerge` — `off` (missing), `people`, or Slack user ids — names who
may. Asked by one of them, a Slack turn turns auto-merge on for that pull
request (`docs/slack.md` → **Auto-merge**); the repository's required reviews
and checks still decide when it merges. Never a plain merge, an approval, or a
pull request not yours. The Hard invariant on merging names this as its one
opening.

**Upgrade:**

1. Operator only: offer `slack_automerge`. On a yes, write
   `- slack_automerge: <people or the user ids>` to `work/CONFIG.md`, and
   reword the merge line of its `## Bounds` to match — Bounds is read too, and a
   sentence there forbidding every merge keeps forbidding this one.
2. Run `bash "$HOME/scripts/verify-onboarding.sh" --config`.

## 6.13.0 — 2026-11-02

**The backup can go through a connection of its own.** `work_account` names the
GitHub account (`gh auth status`) that reaches `work_repo`, when it is not the
active one: `work-backup.sh`, `verify-onboarding.sh --live` and the audit's
`backup.config` act as it, and `live.scope` no longer counts `work_repo`
against `repo`'s connection. Missing, everything acts as the active account,
as before.

**Upgrade:** with `work_repo` set and more than one account in `gh auth
status`, check which one reaches it (`ONBOARDING.md` → **2. Ask** →
**Backup**); when it is not the active one, add `- work_account: <account>`
to `work/CONFIG.md` (direct session), then run
`bash "$HOME/scripts/verify-onboarding.sh" --live` and
`bash "$HOME/scripts/work-backup.sh" persist`.

## 6.12.0 — 2026-11-02

**The plant draws the Environments as cooling towers.** One tower per
Environment the agent may hold (`environments_max`): steam while awake, hot
steam and the reactor's tag while a run checks in it, still while asleep,
dashed when free; a click opens it. The status strip counts them — held of
`environments_max`, awake and asleep — and the fan turns while any check runs,
under the exclusive lock or in an Environment. Labels no longer overlap or
overflow their stations, the plant's type is a little smaller, and every scroll
box fills its panel.

**Upgrade:** restart the control room — `rc-service --user control-room
restart` — and republish its page.

## 6.11.0 — 2026-11-02

**A pull request a person reviews in its Environment is announced in Slack.**
With `slack_ui_review` naming a chat, `park` says to post 🎨 there, once per
set of pull requests, for each one labelled `label_ui_review` and out of draft:
its link, title and Environment (`docs/notify.md` → **A review in the
Environment**). New key: `slack_ui_review` (missing: no such post). And a Slack
request to change what or where you post is a definition pull request, never a
refusal (`docs/slack.md` → **Routing**).

**Upgrade:** with `label_ui_review` and Slack set, offer `slack_ui_review` — the
chat whoever reviews in the Environment reads — and, on a yes, add
`- slack_ui_review: <chat id>` to `work/CONFIG.md`; operator only, in the direct
session. Then `bash scripts/verify-onboarding.sh --live`.

## 6.10.0 — 2026-11-02

**At the Environment limit, an issue takes one back or waits, and says who can
free one.** Before an issue's first `verify_environment`, `run-state.sh room`
says to reuse its Environment, make it, or delete one first, cheapest first:
unlinked, a draft no run holds, approved and not labelled `label_ui_review`,
approved and reviewed. None to take back: the item finishes `waiting-env`, the
precheck wakes it once one is free, and with `slack_channel` set a 🧱 post
names each pull request holding one, to review or merge, once a day per set
(`docs/environments.md` → **At the limit**). New keys: `environments_max`
(default 5, the install's limit) and `label_ui_review` (missing: every pull
request is reviewed in its Environment).

**Upgrade:** with `verify_environment` set, offer `label_ui_review` — the label
that marks a pull request a person reviews in its Environment — and, on a
yes, add `- label_ui_review: <label>` to `work/CONFIG.md`; operator only, in
the direct session. With an install limit other than 5, add
`- environments_max: <n>`. Then `bash scripts/verify-onboarding.sh --live`.

## 6.9.1 — 2026-10-30

**A long check is watched, not just awaited.** Its log is read every few
minutes, a failed setup stops it at once and is fixed before any rerun, and in
an issue's Environment a failure is hunted on the warm Environment with only
the failing test, through whatever the repository's tooling offers to install
or run less; the whole check runs once more, last. Nothing to do.

## 6.9.0 — 2026-10-27

**The control room shows the required check and every issue's Environment.**
A check `run-state.sh checked` recorded as failed or skipped is an alarm
(`CHECK`, its own annunciator tile), heads **Needs you** with 🚨 and its
cause, and has a **Check** column in **Items in flight**; the log colors
`checked` lines by result. The control rods list every `issue-<n>`
Environment with its pull request and expiry, slot or not, and one with no
open pull request left is an `ENV-LEFT` alarm. The guards line names
`verify_required_paths`, and "per slot" now reads "per issue".

**A slot can be closed.** `slots_closed` names slots that finish what they hold
and take no new item: `start` passes them by, and the precheck counts only the
open ones. Raise `slots` with the new ones closed and open them one by one. In
the plant each reactor has its own control rod, in when closed, out when open; a
click asks the agent to open or close it. The plant also draws the gate as a
**Held back** station, each token's check result (a green tick, or a blinking red
ring), its issue's Environment as a small vessel, and a **Spent fuel** pool for
Environments left behind; the Verifying pipe flows without the lock when
`verify_environment` is set. Reactors stand in rows of three, so a fourth slot starts a second row at full size and the plant grows to fit.

**Upgrade:** restart the control room — `rc-service --user control-room restart`.
Optional, operator only: to add slots slowly, raise `slots` and name the new
ones in `slots_closed` in `work/CONFIG.md`.

## 6.8.0 — 2026-10-27

**An Environment belongs to the issue, not the slot, and lives until its pull
request is done.** `verify_environment` runs in `issue-<n>`, made on the issue's
first check and reused by a run in any slot; a freed slot leaves it running for
the reviewer. Its pull request links it, `Environment: <address>` and
`<!-- environment: issue-<n> -->` on lines of their own, which
`public-check.sh` reads past; each round moves its expiry on, and it is deleted
before `finish released`. At the agent's limit, the Environment of the oldest
approved pull request goes first. The control room shows each slot the
Environment of its issue, and the weekly audit names one no open pull request
links (`environments.left`) (`docs/environments.md`).

**Upgrade:** with `verify_environment` set, operator only: the old `slot-<n>`
Environments no run uses any more — `list_environments`, then
`delete_environment` each, in the direct session. Without it: none.

## 6.7.0 — 2026-10-27

**A required check that did not pass is never silent, and holds the pull
request back.** `run-state.sh checked <check> pass|fail|skipped [cause]`
records each `verify_exclusive` or `verify_environment` result on the item and
in `TICK.log`, and says to post 🚨 to `slack_channel` when it did not pass —
once a week per cause. With `verify_required_paths` set, `park` and `finish
pr-opened|pr-updated` refuse a change on those paths until the check passed on
its head: the pull request goes back to draft and the run finishes `blocked`
(`docs/babysit.md` → **The required check**). The weekly audit reads it all:
`checks.required` red for every check that did not pass, `checks.repeated` for
a cause in two or more runs, `checks.skipped` for every pull request of the
week whose body says a check did not run, `main.scheduled` and `main.gates`
for a default branch every slot inherits broken, and the audit runs the
check on the default branch itself (`run-state.sh lock --main`). A red line
opens its Slack post with 🚨.

**Upgrade:** operator only, in the direct session: where some changes must
pass `verify_exclusive` or `verify_environment` before review, add
`- verify_required_paths: <paths>` to `work/CONFIG.md` (`dir/`, `*`, `**`),
then `bash scripts/verify-onboarding.sh`. Without it nothing is held back, but
every check that did not pass is still recorded, posted and audited.

## 6.6.0 — 2026-10-26

**A check that needs its own cluster runs in an Environment of the slot's own,
with no lock.** `verify_environment` names a check a pull request must pass,
with `{environment}` for the Environment's name; each slot makes `slot-<n>` on
first use and reuses it, so every slot runs its check at once instead of taking
turns under the exclusive lock (`docs/environments.md`). It needs a vm agent
with the platform's Environments on, and the repository's instructions for how
a check runs in one.

**Upgrade:** none. Optional, operator only: where `verify_exclusive` checks
something every slot installs in one place, such as a local cluster, and the
repository can run that check in an Environment, replace `exclusive` and
`verify_exclusive` in `work/CONFIG.md` with `- verify_environment: <command>`.

## 6.4.0 — 2026-10-22

**A Slack turn keeps the conversation off GitHub, and checks a body before it
is posted.** 6.2.4 made the rule; `docs/slack.md` → **What leaves Slack** now
says what a Slack turn may write on GitHub — the work, never the conversation —
and `scripts/public-check.sh` reads each body for e-mails, credentials, device
codes, Slack ids and permalinks, connection and agent ids, UUIDs, private
addresses and the platform's own host before it is posted.

**Upgrade:** none — the script comes with the update.

## 6.3.0 — 2026-10-22

**A restart no longer hands a parked pull request to a fresh session.** A
restart kills every waiter, and a scheduled run may not book a wake-up, so the
next sweep found its parked items dead and a fresh run babysat them without the
context that wrote them. The sweep now messages the parked session first, over
the platform's MCP server (`send_session_message`, at `$PLATFORM_MCP_URL`), and
holds the item fifteen minutes for it. The message starts a turn there, which
starts its waiter again; the waiter looks from the last round on, so what
landed meanwhile wakes the session at once. `TICK.log` gains a `messaged` line,
which the audit and the control room count. A message the platform does not
queue, a session that starts no waiter in time, or a person's session hands
the item on as before.

**Upgrade:** none. A lock without the new `messaged_at` key reads as never
messaged.

## 6.2.5 — 2026-10-22

**The control room's inlet no longer shows a started item as queued.** A run
holds its item lock a moment before it swaps the hand-off label for the claim.
In that window the API listed the issue in the queue too, and the page then
drew the queue's overflow chip for it, a `+1` with nothing behind it. The queue
now leaves out every item a lock holds, as the precheck does, and the chip
counts only issues past the 50 the query reads.

**Upgrade:** none. A running control room picks up the fix once restarted.

## 6.2.4 — 2026-10-22

**What reaches GitHub is written as if it were public.** Issues filed from
Slack carried what the chat held: e-mail addresses, internal hosts, one-time
codes, connection ids, quoted messages. A new rule in `CLAUDE.md` → **Rules**
keeps them out, in every run; a hand-off comment paraphrases the message
instead of quoting it.

**Upgrade:** none.

## 6.2.2 — 2026-10-21

**A merged pull request is done, however it was merged.** A squash or rebase
merge puts new commits on the default branch, and deleting the branch leaves
the slot's own commits on no remote. `finish released` and `park` called them
unpushed and refused. A slot was then stuck until someone reset it by hand,
and `start` refused it to the next run too. Commits whose content the default
branch already holds now count as saved: merging them into it would change
nothing (`git merge-tree`, local, no GitHub call). `finish`, `park` and
`start` then leave the slot on the default branch's tip, so those commits are
not compared again later, after the default branch has moved on.

**Upgrade:** none. A slot stuck this way frees itself at the next `finish` once
the instance is updated.

## 6.2.1 — 2026-10-20

**Fixes from the review of 6.1.0 and 6.2.0.** `start` on a parked item while
every slot is busy now leaves it parked; before, it dropped the item lock, and
the next run could take the item from its session. The control room's page
build no longer expands `$'` or `$&` in an issue or pull request title, which
could close the snapshot's `<script>` early and inject markup. Its API answers
400 to a request target that cannot parse, instead of exiting.

**Upgrade:** none. A running `bin/sd control-room` picks up the fix once
restarted.

## 6.2.0 — 2026-10-20

**The control room** ([`app/README.md`](app/README.md) → **The control room**):
a page for the operator that shows the instance's state at a glance. It reads
through a local read-only API, `bin/sd control-room`, and is published as a
private interactive artifact. It shows parked items and what watches each one,
and how this week's resumes went. Optional: nothing runs it unless the operator
starts it.

**Upgrade:** none. To use it, in the direct session: start
`nohup bin/sd control-room …` as a helper daemon, build the page with
`bin/sd control-room-page <file>`, and publish it with
`create_artifact(interactive: true)`. It needs Node 22.5+ for `node:sqlite`; the
app already needs 22.18.

## 6.1.0 — 2026-10-20

**A run carries its pull request to the merge, parked while a person moves**
([`docs/babysit.md`](docs/babysit.md) → **Held, then parked**). Approved is no
longer done: the item is released once its pull request is merged or closed,
and a review, a person's comment — after approval, a maintainer's — a red
check or a conflict is a round until then. Waiting on a person, a run parks:
`run-state.sh park <pr>` frees its slot and the exclusive lock and keeps the
item; `run-state.sh wait --park`, a background task, wakes the same session
when something lands, and the Stop hook lets a parked turn end. `wait` refuses
while the exclusive lock is held. The Stop hook asks `run-state.sh may-stop`,
which any harness's hook can ask. `start` logs `resumed … cause=…` when it
takes an item back, and the weekly audit counts continued against fresh. The
"ready to merge" Slack post moves from `finish released` to `park`.

**Upgrade:**

1. In the direct session, while `bash "$HOME/scripts/run-state.sh" live`
   prints `0`, update. A run in flight across the update finishes under the
   old rules.
2. Items released on approval before this version stay released: their pull
   requests, still open, are not watched. To bring one back, `run-state.sh
   start <issue>` in the direct session and park it.
3. No key, no schedule: `babysit_max_hours` now bounds an in-turn `wait` only.

## 6.0.0 — 2026-10-20

**The scripts become one app.** Everything `scripts/` did is now a TypeScript
CLI, `bin/sd <command>`, in [`app/`](app/README.md), which Node runs as it is —
no build, and nothing to install at runtime. Every script stays where it was,
as a two-line shim onto its command, so the schedules' precheck, the Stop hook
and every `bash "$HOME/scripts/…"` in the docs keep working unchanged. The
state formats — the locks, `items/`, `GATE.md`, `TICK.log` — are the same, byte
for byte. The shell libraries (`scripts/lib/`) and the shell test suite
(`scripts/tests/`) are gone: the tests are `node:test` suites in `app/test/`,
case for case, and CI typechecks, lints and runs them on Node 22.18 and 26.
`app/src/factory/` holds what any kit shares, for the next kit to port onto.

Major, because what runs changes under every command, and an instance needs
Node 22.18 or newer on the path its schedules and hook run with.

**Upgrade:**

1. In the direct session, before the update: `node --version` prints 22.18 or
   newer. Older or missing: operator-only — the image must carry Node; stop and
   report it, and do not update.
2. Update ([`docs/persistence.md`](docs/persistence.md) → **Definition version
   & upgrade**), then run `bash "$HOME/scripts/verify-onboarding.sh" --live`:
   it now runs through the app, and a PASS proves the precheck, GitHub and the
   runtime work through it end to end.
3. Nothing in `work/` changes: no key, no state format. A run in flight while
   you update is unaffected — the locks it holds read the same.

## 5.4.1 — 2026-10-16

**A Slack session counts as attended**, like the direct chat: a person is
present there. The Stop hook lets its turns end, and the sweep keeps an idle
one's locks for two hours. Scheduled runs are held and reaped as before.

**Upgrade:** none — the hook and `run-state.sh` take effect at **Update**.

## 5.4.0 — 2026-10-14

**Every scheduled session carries a title that says what it does**, as
`<Verb> <object>`: a tick renames its session with `rename_session` once
`start` gives it its item (`Implement #123`, `Resume #123`, `Babysit PR #456`),
the audit to `Audit agent health <UTC date>`, a diagnostic run to
`Diagnose stuck runs <UTC date> <HH:MM>`. Best-effort: on a platform without
`rename_session` the title stays as it was.

**Upgrade:** none — docs are re-read per run.

## 5.3.1 — 2026-10-13

**The Stop hook holds unattended runs only.** A session the runtime reports as
the direct chat (`regular`) ends its turn freely while it holds an item — to
wait for the operator, or for a background task's notification. Scheduled and
Slack runs, and any session when the runtime does not answer, are held as
before.

Its locks wait for it meanwhile: the sweep frees an idle direct session's
locks only two hours after it took them, so a tick cannot take its item while
it waits; `finish` frees them sooner.

**Upgrade:** none — the hook and `run-state.sh` take
effect at **Update**.

## 5.3.0 — 2026-10-13

**Slack posts thread per issue** ([`docs/notify.md`](docs/notify.md) → **One
thread per issue**). A hand-off, filing or grill records its Slack thread on
the issue as `<!-- slack-thread: <chat> <ts> -->`, and so does an issue's
first top-level post. `run-state.sh finish` finds it, and the issue's next posts
reply there instead of opening a new top-level message. No new key.

**Upgrade:** nothing. Issues handed off before this version have no recorded
thread: their next post goes top-level and records its own.

## 5.2.1 — 2026-10-13

**Locks survive a restart.** They move from tmpfs to `work/locks`, and a lock
taken before a restart is freed only when the runtime says its session is not
running a turn. The platform resumes an interrupted turn, so the run it resumes
keeps its item and slot instead of finding them handed to another run.

**Upgrade:**

1. In the direct session, while `bash "$HOME/scripts/run-state.sh" live`
   prints `0`, update. Locks still on `/dev/shm/software-developer` are not
   read any more. Remove that directory. A run started before the update
   keeps its claim on GitHub only, and the precheck lists it as claimed with
   no run.

## 5.2.0 — 2026-10-13

**Filing from Slack.** Asked in `slack_channel` to file an issue of `repo`, or
to fix something no open issue covers, the agent files it in the same turn —
with `label_handoff` when the work was asked for — rather than declining
([`docs/slack.md`](docs/slack.md) → **Filing**). Who may is `slack_handoff`,
as for a hand-off; no new key.

**Self-improvement as a pull request** ([`docs/self-modification.md`](docs/self-modification.md)). Asked in Slack, or by the operator, to
change how it works, the agent opens a pull request on the definition's own
repository directly — no issue, no hand-off label — from a clone of its own,
never `$HOME` ([`docs/persistence.md`](docs/persistence.md) → **Evolving the
definition**). It still never merges, and the Hard invariants, `work/CONFIG.md`
and the schedules still change only with the operator.

**One Slack page.** `docs/grill.md` is now [`docs/slack.md`](docs/slack.md):
a **Routing** table at the top says what each message may order and who may
ask, then one section each for the grill, the hand-off and filing.

**Long commands in the background.** `CLAUDE.md` → **Rules**: checks, builds,
test suites and `run-state.sh wait` run as the harness's own background task
while the run does other work, never in the foreground and never detached.

**Upgrade:**

1. With `slack_channel` set, tell the operator that whoever `slack_handoff`
   allows can now have issues filed, and definition pull requests opened, from
   Slack. Nothing to write.

## 5.1.0 — 2026-10-12

**Hand-off from Slack.** Asked in `slack_channel` to implement an issue of
`repo`, the agent puts `label_handoff` on it itself, comments who asked, and
the tick picks it up ([`docs/slack.md`](docs/slack.md) → **Hand-off**). A new
key, `slack_handoff`, says who may: `anyone` in the channel, bots and other
agents included — **the default when it is missing** — `people`, or `off`.
Nothing changes for an instance without `slack_channel`.

**Upgrade:**

1. With `slack_channel` set, tell the operator that anyone in the channel can
   now hand off an issue, and ask whether to keep that. Only on an answer of
   `people` or `off`, write `- slack_handoff: <it>` to `work/CONFIG.md`, then
   `bash "$HOME/scripts/work-backup.sh" persist`.
2. `bash "$HOME/scripts/verify-onboarding.sh" --live`.

## 5.0.0 — 2026-10-07

**An issue's work may span repositories.** A new, optional key, `repos_also`:
`owner/name` or `owner/*` entries, the other repositories an issue of `repo`
may need changed, in every run ([`docs/runs.md`](docs/runs.md) → **Other
repositories**). The issues still come from `repo` alone. `run-state.sh also
<owner/name>` gives the slot a worktree of one, `work/also/<name>/<k>`, cloned
once to `work/<name>`; `scripts/repo-allowed.sh` says what is allowed. **How a
pull request names its issue changes**: outside `repo` it says `Fixes
<repo>#<n>` or `Part of <repo>#<n>`, and exactly one of an issue's pull
requests closes it. The precheck's one search covers every `repos_also`
scope; `wait` and `finish pr-opened` take several pull requests, as `#<n>` and
`<owner/name>#<n>`. Off while `repos_also` is missing: nothing changes for an
instance that does not set it.

**Upgrade:**

1. Offer `repos_also` to the operator: which other repositories, or which
   owners' (`owner/*`), the issues of `repo` may need changed. Only on a yes,
   write `- repos_also: <entries>` to `work/CONFIG.md`, then
   `bash "$HOME/scripts/work-backup.sh" persist`. The connection must reach
   them: `gh api repos/<owner/name> --jq .permissions.push` is `true` for each
   named one (operator-only to grant).
2. `bash "$HOME/scripts/verify-onboarding.sh" --live`.

## 4.0.1 — 2026-10-08

**`label_mine` is this instance's own.** 4.0.0 suggests `agent/$PLATFORM_AGENT_ID`
at onboarding, but its upgrade kept an existing `label_mine` — and instances
that shared one read each other's claims and pull requests as their own: a
scheduled instance took over an interactive one's work. Onboarding now writes
`agent/$PLATFORM_AGENT_ID` as `label_mine` without asking.

**Upgrade:**

1. When `label_mine` is not `agent/$PLATFORM_AGENT_ID`: switch it, without
   asking. Create the label on `repo`, write it to `work/CONFIG.md`, and move it
   onto every open claim and pull request of this instance's (3.2.0 → Upgrade
   1), taking the old label off those only.
2. `bash "$HOME/scripts/verify-onboarding.sh" --live`.

## 4.0.0 — 2026-10-07

**Autonomous or interactive.** A new, required key, `mode`: `autonomous` —
everything until now — or `interactive`, a developer to work with in chat,
which watches nothing. **Missing reads as interactive**, so an instance watches
GitHub only once someone chose it. Interactive, the precheck wakes nothing,
both schedules are off, only the claim is labelled (`label_claimed`,
`label_mine`), and a run ends once it opens its pull request: the operator
brings it back for review rounds. Onboarding asks the mode right after the
repository. In either mode, a request with no issue is drafted as one and
filed once the operator approves it
([`docs/direct-session.md`](docs/direct-session.md)), and onboarding suggests
`agent/$PLATFORM_AGENT_ID` as `label_mine` for every instance, so agents from
this kit never share it.

**Upgrade** — from the moment the checkout moves until step 1 is done, an
instance without `mode` watches nothing; do step 1 first.

1. Ask the operator which mode this instance runs in, and write it to
   `work/CONFIG.md`: `- mode: autonomous` keeps it as it was. `- mode:
   interactive`: drop `tick` and `audit` from `schedules`, and switch off
   `software-developer-tick-10m` and `software-developer-audit-weekly` with
   `toggle_schedule` (operator-only: the schedules change in the direct
   session alone).
2. Without `label_mine`: offer `agent/$PLATFORM_AGENT_ID`, create the label on
   `repo` on a yes, and put it on every open claim and pull request of this
   instance's (3.2.0 → Upgrade 1). An existing `label_mine` stays.
3. `bash "$HOME/scripts/verify-onboarding.sh" --live` — it fails a missing
   `mode`.

## 3.2.0 — 2026-10-07

**Another agent's work is never yours.** Agents sharing a login share the
claimed label, so a claim of yours now carries `label_mine` beside it, and the
two are dropped together. The precheck lists a claimed issue as unfinished
work only when it carries `label_mine` too, and `run-state.sh start` refuses
an item another agent has — its claim, or an open pull request naming the
issue that is not yours — before it takes a lock or a slot. `finish` with
`released`, `blocked` or `needs-info` checks `label_mine` is off the issue
as well.

**Upgrade:**

1. With `label_mine` set: for every open issue carrying `label_claimed` that is
   this instance's — its item in `work/items/` and its branch, or a pull
   request of yours naming it — add `label_mine` to the issue. One that is not
   yours is left alone. Ask the operator about any you cannot tell.
2. `bash "$HOME/scripts/verify-onboarding.sh" --live`.

## 3.1.1 — 2026-10-05

**Approved ends the review.** A review on an approved pull request — the
suggestions in the approving review, or one that comes after it — no longer
starts another round: `run-state.sh wait` says done once it is approved, green
and mergeable, and only a failed check or a conflict brings a run back to it
(`docs/babysit.md`). The precheck never wakes a run for an approved pull
request, whatever lands on it after: it waits for the person who merges.

**Upgrade:** nothing.

## 3.1.0 — 2026-10-05

**Grilling in Slack.** With `slack_channel` set, `let's grill <n>` in that
channel starts a grill of issue #`<n>`: one question per reply in the thread,
each with a recommended answer, until the decisions are made. Then a breakdown
into sub-issues, and once the thread plainly approves it, they are filed under
#`<n>` with the hand-off label, and the decisions go on #`<n>`. Anyone in the
channel may grill. A grill thread is the one work order besides the hand-off
label (`CLAUDE.md` → **Trust boundary**). It may only read, ask, and file what
it approved: no code, no other label, no other repository (`docs/slack.md`).

The questions and drafts follow the repository's own skills when
`skill_grill` and `skill_file_issue` name them. Otherwise they follow the
definition's defaults in `.agents/defaults/`, which are kept out of
`.agents/skills` so that they never shadow the repository's skills.

**Upgrade:**

1. With `slack_channel` set, grilling is on from now on. Tell the operator,
   and check that only trusted people are in the channel.
2. Optional, with the operator: look in `work/.claude/skills` for the
   repository's own grill and issue-filing skills, and name them
   (`- skill_grill: <dir>`, `- skill_file_issue: <dir>`).
3. `bash "$HOME/scripts/verify-onboarding.sh" --live`.

## 3.0.0 — 2026-10-05

The definition serves any repository, and assumes no cluster, platform or
tool. The cluster became **the exclusive lock**: `exclusive` names, in plain
words, whatever every slot shares and one uses at a time — a cluster, a
database, a device — and every use of it takes the lock, trying a change out
as much as testing it. `verify_exclusive` is the check on it a pull request
must pass. How to set it up, try it and recover it is the repository's to
document; the definition no longer knows. `run-state.sh cluster` and
`cluster-done` are `lock` and `unlock`, the outcome `waiting-cluster` is
`waiting-lock`, and `docs/cluster.md` is `docs/exclusive.md`. `label_review`
is optional. Both schedules are optional: `schedules` lists the ones the
operator wants, onboarding asks, and the audit checks them against it.

**Upgrade:**

1. Wait until no run is in flight (`list_schedules` shows the tick idle, or
   pause it): a run still on 2.x calls `run-state.sh cluster`, which is gone.
2. In `work/CONFIG.md`, with the operator: with `cluster: required`, write
   `- exclusive: <what is shared, in plain words>`, and `verify_cluster` as
   `verify_exclusive`, preceded by the setup from `cluster_install` when it
   does not set itself up. Then delete `cluster`, `cluster_install`,
   `cluster_uninstall`, `cluster_delete` and `verify_cluster` — and rewrite
   any `## Bounds` sentence that names one of them with the command itself.
   What those commands knew and the repository does not document — how to
   recover it — is a change to suggest for the repository's own
   instructions; **operator only**, unless they hand it over as an issue.
3. Ask the operator which schedules to keep. Write
   `- schedules: <tick audit | tick | audit | none>`, and with
   `toggle_schedule` switch each one to match (`list_schedules` first).
4. `bash "$HOME/scripts/work-backup.sh" persist`, then re-run
   `bash "$HOME/scripts/verify-onboarding.sh" --live`: it fails a retired key
   and checks `exclusive`, `verify_exclusive` and `schedules`. Item files
   still saying `waiting-cluster` are read as `waiting-lock`; leave them.

## 2.4.0 — 2026-10-05

Slack posts, off by default: with the new, optional `slack_channel` set, a run
posts the moments a person acts on — a pull request ready to merge, an issue
that needs info, a blocked one — and the weekly audit its summary
(`docs/notify.md`). `finish` says when to post; the post comes after it and
never holds a run open. Missing, nothing changes.

**Upgrade:**

1. Offer Slack posts to the operator. Only for a yes, and only when
   `describe_channel` for `slack` lists chats: add `- slack_channel: <chat id>`
   to `work/CONFIG.md`, then `bash "$HOME/scripts/work-backup.sh" persist`.
   No Slack connected: **operator only** — bind a channel in the agent's
   settings first.
2. Re-run `bash "$HOME/scripts/verify-onboarding.sh" --live`: it now checks
   `config.slack_channel`.

## 2.3.0 — 2026-10-02

GitHub reads spend less of the API budget, and survive GraphQL's running out:
an app installation's hourly GraphQL budget is shared by every agent on it, and
once spent, the precheck failed every tick. The precheck now reads its whole
list in one GraphQL request, and over REST, a budget of its own, when GraphQL
refuses — saying so in the list it hands the run. `run-state.sh wait` reads the
pull request with conditional REST requests, free while nothing changed, and
spends a GraphQL read only on a change; with GraphQL refused it decides from
REST alone, but never that a pull request is done. The shared reads live in the
new `scripts/lib/github.sh`.

**Upgrade:** none.

## 2.2.0 — 2026-10-02

An `author` other agents share — a GitHub App's bot — no longer makes their
pull requests read as yours: with the new, optional `label_mine` set, every pull
request this agent opens carries that label, and the precheck, the audit and
`finish pr-opened` count only those. Missing, nothing changes. Logins now
compare in any of GitHub's spellings (`name[bot]`, `app/name`, any case), and
`verify-onboarding.sh --live` reports an app identity's login and permissions
as not measured instead of failing them.

**Upgrade:**

1. Only if `author` is an identity other agents act as too: agree a label with
   the operator, create it on `repo` (operator-only if the connection cannot),
   add `- label_mine: <label>` to `work/CONFIG.md`, and put the label on every
   open pull request of `author` that is this agent's (its body carries
   `Written by this agent`). Then
   `bash "$HOME/scripts/work-backup.sh" persist`.
2. Re-run `bash "$HOME/scripts/verify-onboarding.sh" --live`: it now checks
   `live.label_mine`, and `live.mine` for an app.

## 2.1.0 — 2026-10-02

The repository's own skills load in every run: onboarding links
`work/.claude/skills` to the checkout's skills, because a run works from
`work/` and Claude Code loads project skills from there alone. The checkout
itself is kept on its default branch, fast-forwarded by `run-state.sh start`,
so the linked skills stay current. A step of theirs that waits for a person
goes through GitHub instead.

The run that opens a pull request now babysits it in its own turn until it is
approved, green and mergeable, or cannot be: `run-state.sh wait <pr>` blocks up
to nine minutes at a time for the next thing to do, and `finish` refuses
`pr-opened`, `pr-updated` and `nothing` until then. The item stays held, so no
new tick takes it. A run gives it up after `babysit_max_hours` (default 4);
the precheck's new-run babysitting remains for that, and for runs that died.

**Upgrade:**

1. Add `- babysit_max_hours: 4` to `work/CONFIG.md` (or leave it out for the
   default), and run `bash "$HOME/scripts/harness/claude-code/install.sh"`;
   show the operator the skills it linked.
2. Re-run `bash "$HOME/scripts/verify-onboarding.sh" --live`: it now checks
   `harness.skills` and `harness.repo_skills`.

## 2.0.0 — 2026-10-02

Up to `slots` runs (default 3) now work at once, one issue each, each in a
worktree of its own under `work/slots/` that stays warm between runs. Only the
cluster is one at a time, under a lock of its own, so a pull request waiting
on review holds nothing. The locks live on tmpfs, and a holder is freed only
when the runtime says its session is not running a turn, or the sandbox
restarted. `work/RUN.md` is gone; `work/items/<n>.md` caches each issue's
branch, slot and state (`docs/runs.md`). New issues are implemented through
the bundled `implement-issue` skill; an issue too unclear to implement goes to
`agent/needs-info`. No run ends unreported: `finish` refuses until the work is
pushed and reported on the issue or its pull request, and a `Stop` hook keeps
the turn from ending before that. `work/` can be backed up to a private `work_repo`
(`docs/persistence.md` → **Backup**), through `scripts/work-backup.sh`.

**Upgrade:**

1. Wait until no run is in flight (`list_schedules` shows the tick idle, or
   pause it), then delete `work/RUN.md`, and `work/GATE.md` if it holds a
   `busy_since` line.
2. List the checkout's worktrees (`git -C "$HOME/work/<name>" worktree list`).
   For each one outside `work/slots/`: push anything unsaved to its branch,
   then `git worktree remove` it — never `--force` on unsaved work; ask the
   operator about that.
3. Split `verify` with the operator: what runs without a cluster stays in
   `verify`; what needs the cluster — an end-to-end suite, anything that
   reinstalls or resets it — becomes `verify_cluster`. Leave `verify_cluster`
   out when nothing needs the cluster.
4. Create the needs-info label on `repo` once the operator agrees to its name
   (`gh label create agent/needs-info -R <repo>`), and add
   `- label_needs_info: <name>` to `work/CONFIG.md` when it is not the default.
5. Offer the backup to the operator: it needs a private repository they
   create (suggest `<owner>/<agent>-work`), and write on its contents for the
   connection — **operator only**. For a yes, add `- work_repo: <owner/name>`
   to `work/CONFIG.md`, then run `bash "$HOME/scripts/work-backup.sh" persist`
   and check that it says `backed up`.
6. Register the `Stop` hook: `bash "$HOME/scripts/harness/claude-code/install.sh"`.
   It takes effect from the next session.
7. Re-run `bash "$HOME/scripts/verify-onboarding.sh" --live` and apply every
   fix: it now checks the slots, the items, the needs-info label, the `Stop`
   hook, the push to `work_repo`, and that the runtime lists sessions.

## 1.2.0 — 2026-10-01

The kit sets `PLATFORM_SANDBOX=1`, so a repository's own tooling can tell it
runs in a DAM sandbox and adapt (e.g. install its cluster without a mesh); the
definition no longer asks for a mesh-less `cluster_install`. The kit also
creates the agent with the `all` egress preset (`egressPreset` in `kit.yaml`).

**Upgrade:**

1. **Operator only:** add the environment variable `PLATFORM_SANDBOX=1` to
   this agent's settings, and apply the *Allow all* egress preset. `kit.yaml` is
   read only at create, so an existing agent does not get either otherwise.
2. Once the agent's environment has `PLATFORM_SANDBOX=1` and the repository's
   tooling honors it, drop any mesh-less flag (e.g. ` -- --no-mesh`) from
   `cluster_install` in `work/CONFIG.md` — confirm with the operator first.

## 1.1.1 — 2026-10-01

A new rule in `CLAUDE.md` → **Rules**: at most three worktrees beside the
checkout, each removed once its pull request is merged or closed.

**Upgrade:**

1. List the checkout's worktrees (`git -C "$HOME/work/<name>" worktree list`)
   and remove each whose pull request is merged or closed, with
   `git worktree remove` — never `--force` on one with uncommitted changes;
   ask the operator about those.

## 1.1.0 — 2026-10-01

Pull requests are babysat to approved and green (`docs/babysit.md`); the
precheck now also wakes a run for any new review and for newly failed checks.
The kit requires addressed credential injection (`requireConnectionAddress` in
`kit.yaml`).

**Upgrade:**

1. **Operator only:** turn on *Inject only into addressed requests* in this
   agent's settings (needs a platform that has it). `kit.yaml` is read only at
   create, so an existing agent does not get it otherwise. Saving restarts the
   agent's gateway.
2. Run `bash "$HOME/scripts/verify-onboarding.sh" --live` and apply every fix.

## 1.0.0 — 2026-09-24

The first versioned release. An instance created before it has no version of
its own; it crosses into this one from whatever its kit created.

**Upgrade:**

1. Replace the tick's schedule. Delete `developer-tick`, then create
   `software-developer-tick-10m` with the cron, `sessionMode: fresh`, precheck
   and task from `kit.yaml`. A schedule's session mode cannot change in place,
   and the old one left behind would keep firing beside the new.
2. Create `software-developer-audit-weekly` from `kit.yaml`.
3. Bring `work/` to onboarding's shape (`ONBOARDING.md` → 3. Write it down):
   seed `work/AGENTS.md`; add to `work/CONFIG.md` whichever of `app_url` (ask
   the operator), `verify`, `cluster` (with `cluster_install`,
   `cluster_uninstall` and `cluster_delete` when it is `required`) and
   `stuck_after_min` are missing; and move what you must never touch under a
   `## Bounds` heading, as plain sentences.
4. Give each of your open pull requests a `Fixes #<n>` line for its issue. The
   precheck now pairs claimed issues with pull requests through that line, and
   lists every claimed issue without one as abandoned work.
5. `head -1 "$HOME/VERSION" > "$HOME/work/VERSION"`, then run
   `bash "$HOME/scripts/verify-onboarding.sh" --live` and apply every fix it
   names.
6. Nothing to seed for `work/RUN.md`, `GATE.md` or `TICK.log` — the first claim
   creates them.
