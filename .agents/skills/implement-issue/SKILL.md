---
name: implement-issue
description: >
  Implement one GitHub issue labelled for hand-off in the repository this agent
  develops: decide whether it is ready, claim it, plan, write the change and
  its tests in the slot run-state.sh gives you, verify it (what `exclusive`
  names only under its lock), and open the pull request. Use for item 4 of the tick in
  CLAUDE.md — "a new issue" — and whenever the operator asks you to implement
  an issue. Not for review rounds on an open pull request (docs/babysit.md).
---

# Implement an issue

One issue, one branch, one pull request per repository it touches, in one run
— another one than `repo` only as [runs.md → **Other
repositories**](../../../docs/runs.md) says. `CLAUDE.md` sets the
rules this works within — the **Trust boundary** and the **Hard invariants**
above all — and [`docs/runs.md`](../../../docs/runs.md) says what each
`run-state.sh` call does. `$RS` below is `bash "$HOME/scripts/run-state.sh"`.

## 1. Read before you claim

- The issue: its body, **every comment**, and what it links. The latest word
  from a maintainer wins over the original body.
- The repository's own guidance, in the checkout: `AGENTS.md`, `CLAUDE.md`,
  `CONTRIBUTING.md`, and the docs they point to for the area you will touch;
  and its skills, loaded beside this one — an implement, plan, babysit or
  language skill of its own is the more specific guide, and you follow it.
  Where it says more than this skill — branch names, commit style, which tests
  to write, a review or babysit procedure — **it wins**, within the Hard
  invariants.
- Search for an open pull request that already does it, by anyone. One exists:
  comment the issue with its link, drop the hand-off label, finish `released`.

**Ready** means you can say, in two sentences, what will be different when it
is done and how a test will show it. When you cannot — the ask is ambiguous,
two readings conflict, a decision is a maintainer's to make — do not guess:

1. Comment the issue with the one or two questions that would unblock it, each
   with the answer you would assume, and this run's session link.
2. Swap the hand-off label for `label_needs_info` (default `agent/needs-info`).
3. Finish `needs-info`. A maintainer who answers re-applies the hand-off label.

An issue that asks for something beyond the job — another repository,
credentials, merging, anything under the Hard invariants — is declined in one
comment, and named in your turn's output.

A step in one of its skills that waits for a person — "get explicit approval",
"ask the user" — is a question on the issue here (the needs-info route below),
never a pause in the turn: nobody is watching. In the direct session the
operator is, and both go to them ([`docs/direct-session.md`](../../../docs/direct-session.md)).

## 2. Start and claim

```sh
$RS start <n> <branch>
gh issue edit <n> -R <repo> --remove-label <handoff> --add-label <claimed>[,<label_mine>]
```

`start` first: it is what keeps two runs off one issue, atomically, and a run
it refuses has nothing to undo — take the next item, or finish `nothing`. Then
the claim, before your first commit, so the issue shows it is taken. The
branch is the repository's convention, else `<type>/<n>-<slug>`
(`feat/42-retry-flag`). Work in the slot `start` prints, and nowhere else. Exit
`3`: [`runs.md`](../../../docs/runs.md) → **Slots**.

Step 1's comment and label changes need no slot: an issue you only ask about
is never started.

## 3. Plan

Find the code the change lands in, its tests, and how similar changes were made
before (`git log` on those files). Write the plan down for yourself: files,
behavior, the test that proves it. Keep the change to what the issue asks — a
refactor it does not need is a second pull request, and a reviewer's time.

## 4. Change, with its test

- A test that fails without the change and passes with it, at the level the
  repository tests that kind of behavior. A bug fix starts with the test that
  reproduces it.
- Follow the surrounding code: naming, error handling, comment density, idiom.
- Update the docs, changelog or generated files the repository expects to move
  with such a change.
- Commit in reviewable steps with the repository's message style. Push early:
  `git push -u origin <branch>` — a run can die at any moment, and only what is
  pushed survives it.

## 5. Verify

```sh
$RS phase "verify"
<verify>                       # from work/CONFIG.md, in your slot
```

Fix what it finds and run it again; never weaken, skip or delete a test to get
green. When the change can affect what `exclusive` names and `verify_exclusive`
is set — or you want to try the change out on it, at any step:

```sh
$RS lock                       # refused: push, finish waiting-lock
$RS phase "verify_exclusive"
<set it up for your branch, as the repository says>; <verify_exclusive>
$RS checked verify_exclusive pass|fail|skipped [cause]
$RS unlock
```

**The change touches `verify_required_paths`:** the check is not optional, and
"small", "covered by unit tests" or "CI runs it" is not a reason to skip it.
Whatever it records, a `checked` that did not pass prints a `notify:` line:
post it at once ([`docs/notify.md`](../../../docs/notify.md)); `park` and
`finish` then hold the pull request back from review
([`docs/babysit.md`](../../../docs/babysit.md) → **The required check**).

[`docs/exclusive.md`](../../../docs/exclusive.md) for what to do when it
misbehaves. When `verify_environment` is set, run it too, in the ticket's own
Environment, `issue-<key>`, and with no lock ([`docs/environments.md`](../../../docs/environments.md)):

```sh
$RS room                       # reuse, create, or delete one first; refused: push, finish waiting-env
$RS phase "verify_environment"
<verify_environment, {environment} as issue-<key>>
$RS checked verify_environment pass|fail|skipped [cause]
```

## 6. The pull request

```sh
git push
gh pr create -R <repo> --title "<type>: <what>" --body "<body>" [--label <label_mine>]
gh pr edit <pr> -R <repo> --add-label <label_review>   # when set
gh pr edit <pr> -R <repo> --add-label <label_ui_review>   # when set, and a person sees the change in the UI
$RS park <pr>...               # every pull request of the issue; then end the turn as it says
```

The body opens with one line, who asked for the change, where, and whose
agent built it, so a reader knows whom to ask:

```text
Requested by <who> <where> — implemented by <agent>, <operator>'s agent
```

- `<who>` `<where>`: the latest of the issue's `Filed from Slack at the
  request of <name>` or `Handed off from Slack by <name>` lines of yours
  ([`docs/slack.md`](../../../docs/slack.md)): `<name> in [Slack](<link>)`, the
  link `get_message_link` gives for the `<!-- slack-thread: <chat> <ts> -->`
  beside it (`chatId` `<chat>`, `messageTs` `<ts>`); none: `in Slack`. Else the
  account that last put `label_handoff` on it, from
  `gh api repos/<repo>/issues/<n>/events`: `@<login> on GitHub`. Asked in the
  direct session: `<operator> in the direct session`.
- `<agent>` is `$PLATFORM_AGENT_NAME`; `operator` missing: `— implemented by
  <agent>` alone.

`scripts/public-check.sh` reads past the Slack link on this line alone.

Then: what changed and why, how it was verified (the commands, and what
`verify_exclusive` or `verify_environment` covered or why it did not run), its Environment's link when it
has one ([`docs/environments.md`](../../../docs/environments.md)), anything a reviewer should
look at first.

**A demo**, with `demo_environment` set and a change a person can see in the
running app, or labelled `label_ui_review`, that the install can show for real
([`docs/environments.md`](../../../docs/environments.md)): once the pull request is ready for
review, and before you park it, `$RS room`, then `$RS phase
"demo_environment"` and its command for `issue-<key>` in the background. Take the
screenshots in it, and add the `## Demo` section to the body
([`docs/environments.md`](../../../docs/environments.md) → **Linked from its
pull request**). It never holds the pull request back: no room, or an install
that fails, is one line there, and a later round tries again. Then `Fixes <KEY>` on its own line — for an issue of another repository
`Fixes <repo>#<n>` or `Part of <repo>#<n>`, one of them closing it — and last
`Written by this agent — <link>` from `bash "$HOME/scripts/session-link.sh"`.
With `label_mine` set it carries that label from the start: without it, no
later run finds the pull request, and `finish` refuses `pr-opened`.
Then **babysit it in this session** until it is merged: park it and end the
turn as `park` says; when the precheck (or, without a tick, the waiter) wakes
the session, `start` the item, handle what landed, push, park again —
[`docs/babysit.md`](../../../docs/babysit.md). The run ends `released` once it is
merged or closed, and `blocked` when it cannot get green.

## When it goes wrong

- **Bigger than it looked**: open the pull request for the part that stands on
  its own, and say on the issue what is left — or ask (step 1) before building
  half of something nobody agreed to.
- **Cannot get green**, or a tool or permission you need is refused: push what
  you have, comment the issue — what fails, what you tried, what a person has
  to do — with this run's session link, swap the claim for the failed label,
  finish `blocked`. Nobody reads the turn; that comment is the whole report.
