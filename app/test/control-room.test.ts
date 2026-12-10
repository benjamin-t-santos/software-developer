// The control room: one picture of the instance from its locks, items, slots,
// TICK.log and GitHub, read-only, and an API that changes nothing run-state owns.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { buildPage, ControlRoom, handler, readLog, resumeCounts, Store } from "../src/developer/control-room.ts";
import { APP, inSandbox, type Sandbox } from "./helpers.ts";

/** GitHub's answer to the control room's one query. */
function world(s: Sandbox, prs: Record<string, unknown>[] = [], repo: Record<string, unknown> = {}): void {
  const empty = { totalCount: 0, nodes: [] };
  s.github.graphqlData = {
    rateLimit: { remaining: 4000, limit: 5000, resetAt: "2026-09-24T11:00:00Z" },
    open: { nodes: prs },
    merged: { nodes: [] },
    repository: { handoff: empty, claimed: empty, info: empty, failed: empty, ...repo },
  };
}
const pr = (n: number, extra: Record<string, unknown> = {}) => ({
  number: n,
  title: `PR ${n}`,
  url: `https://gh/pr/${n}`,
  body: "Fixes ABC-7",
  reviewDecision: "REVIEW_REQUIRED",
  mergeable: "MERGEABLE",
  repository: { nameWithOwner: "acme/widgets" },
  latestReviews: { nodes: [] },
  comments: { nodes: [] },
  commits: {
    nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ name: "t", conclusion: "SUCCESS" }] } } } }],
  },
  ...extra,
});
const room = (s: Sandbox, env: Record<string, string> = {}) => new ControlRoom(s.deps(env), Store.open(":memory:"));
// biome-ignore lint/suspicious/noExplicitAny: a snapshot is JSON the page reads; the tests read it the same way
type Snap = Record<string, any>;

test("a slot running its Environment check reads as verifying, with no exclusive lock", () =>
  inSandbox(async (s) => {
    world(s);
    s.config("- verify_environment: make e2e ENV={environment}");
    s.item("ABC-7", { state: "working", session: "sess-a", branch: "feat/ABC-7" });
    s.lock("item-ABC-7", { session: "sess-a", item: "ABC-7", since: s.clock.ago(30) });
    s.lock("slot-1", { session: "sess-a", item: "ABC-7", since: s.clock.ago(30), phase: "verify_environment" });
    s.runtime.running.add("sess-a");
    const snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.flight.find((x: Snap) => x.item === "ABC-7").stage, "verifying");
    assert.equal(snap.exclusive.lock, null, "no exclusive lock is taken");
    assert.equal(snap.config.verify_environment, "make e2e ENV={environment}");
  }));

test("the page reads how many Environments may be held, and the review label, from the config", () =>
  inSandbox(async (s) => {
    world(s);
    s.config("- verify_environment: make e2e ENV={environment}");
    let snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.config.environments_max, 5, "the install's default");
    assert.equal(snap.config.label_ui_review, "");
    s.config("- verify_environment: make e2e ENV={environment}\n- environments_max: 8\n- label_ui_review: ui-review");
    snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.config.environments_max, 8);
    assert.equal(snap.config.label_ui_review, "ui-review");
  }));

test("each slot shows the Environment of the issue it works on, which outlives the slot", () =>
  inSandbox(async (s) => {
    world(s);
    s.config("- verify_environment: make e2e ENV={environment}");
    s.lock("slot-1", { session: "sess-a", item: "ABC-7", slot: "1", since: s.clock.ago(5) });
    s.runtime.running.add("sess-a");
    s.runtime.envs = [
      {
        name: "issue-abc-7",
        state: "running",
        expiresAt: "2026-11-02T15:35:24.761Z",
        endpoints: [{ name: "app", url: "https://app-issue-abc-7-abc.env.example.com" }],
      },
      { name: "issue-abc-9", state: "running", expiresAt: "", endpoints: [] },
      { name: "slot-1", state: "running", expiresAt: "", endpoints: [] },
    ];
    const snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.slots[0].environment.name, "issue-abc-7");
    assert.equal(snap.slots[0].environment.endpoints[0].url, "https://app-issue-abc-7-abc.env.example.com");
    assert.equal(snap.slots[1].environment, null, "a free slot shows none, though issue-abc-9's still runs");
    s.runtime.down = true;
    const unread = (await room(s).snapshot(true)) as Snap;
    assert.equal(unread.slots[0].environment, undefined, "an unanswered platform is not measured, never none");
    s.setConfig("verify_environment", "");
    s.runtime.down = false;
    const off = (await room(s).snapshot(true)) as Snap;
    assert.ok(!("environment" in off.slots[0]), "no Environments are read when the instance does not verify in them");
  }));

test("a parked item shows as parked, its slot free, watched by its waiter", () =>
  inSandbox(async (s) => {
    world(s, [pr(21)]);
    s.item("ABC-7", { state: "in-review", pr: "21", session: "sess-a", branch: "feat/ABC-7" });
    s.lock("item-ABC-7", {
      session: "sess-a",
      item: "ABC-7",
      since: s.clock.ago(90),
      parked_at: s.clock.ago(5),
      waiter: "4242",
      waiter_boot: "boot-1",
    });
    const snap = (await room(s, { SD_LIVE_PIDS: "4242" }).snapshot(true)) as Snap;
    const f = snap.flight.find((x: Snap) => x.item === "ABC-7");
    assert.equal(f.stage, "in-review");
    assert.equal(f.slot, "", "a parked item holds no slot");
    assert.equal(f.watched, "waiter");
    assert.equal(snap.locks.find((l: Snap) => l.name === "item-ABC-7").holder, "parked");
    assert.deepEqual(
      snap.alarms.map((a: Snap) => a.code),
      [],
      "a parked item with its waiter is no alarm",
    );
  }));

test("parked with only a booking is an advisory; with nothing, it reads dead", () =>
  inSandbox(async (s) => {
    world(s, [pr(21, { reviewDecision: "APPROVED" })]);
    s.item("ABC-7", { state: "awaiting-merge", pr: "21", session: "sess-a" });
    s.lock("item-ABC-7", {
      session: "sess-a",
      item: "ABC-7",
      since: s.clock.ago(90),
      parked_at: s.clock.ago(5),
      wake_at: s.clock.ago(-60),
    });
    let snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.flight[0].stage, "awaiting-merge");
    assert.equal(snap.flight[0].watched, "booking");
    assert.match(
      snap.alarms.map((a: Snap) => `${a.code} ${a.text}`).join("\n"),
      /NO-WAITER ABC-7 is parked with no waiter running/,
    );
    s.write(
      "locks/item-ABC-7/owner",
      s.read("locks/item-ABC-7/owner").replace(/^- wake_at: .*$/m, `- wake_at: ${s.clock.ago(120)}`),
    );
    snap = (await room(s).snapshot(true)) as Snap;
    assert.equal(snap.locks[0].holder, "dead");
    assert.match(snap.alarms.map((a: Snap) => a.code).join(" "), /DEAD/);
  }));

test("the queue is what the precheck would offer; set-aside tickets are ours only when this instance started them", () =>
  inSandbox(async (s) => {
    world(s);
    s.jira.tickets = [
      { key: "ABC-1", title: "I1", labels: ["agent/implement"] },
      { key: "ABC-2", title: "I2", labels: ["agent/implement", "agent/in-progress", "agent/other"] },
      { key: "ABC-5", title: "I5", labels: ["agent/implement"] },
      { key: "ABC-3", title: "I3", labels: ["agent/needs-info"] },
      { key: "ABC-4", title: "I4", labels: ["agent/needs-info"] },
    ];
    s.item("ABC-3", { state: "needs-info" });
    s.lock("item-ABC-5", { session: "sess-a", item: "ABC-5" });
    const snap = (await room(s).snapshot(true)) as Snap;
    assert.deepEqual(
      snap.queue.map((i: Snap) => i.key),
      ["ABC-1"],
      "another agent's claim is never queued for us, nor an item a run holds before it claims",
    );
    assert.equal(snap.totals.handoff, 3, "the tickets carrying the hand-off label");
    assert.equal(snap.totals.queue_taken, 2);
    assert.deepEqual(
      snap.needs_info.map((i: Snap) => i.key),
      ["ABC-3"],
    );
    assert.equal(snap.totals.needs_info_others, 1);
  }));

test("the resume counts and the log come from TICK.log", () => {
  const log = [
    "2026-09-20T10:00:00Z resumed session=a issue=ABC-7 slot=1 pr=21 minutes=0 cause=waiter",
    "2026-09-23T10:00:00Z resumed session=a issue=ABC-7 slot=1 pr=21 minutes=0 cause=operator",
    "2026-09-24T10:00:00Z resumed session=b issue=ABC-7 slot=2 pr=21 minutes=0 cause=fresh prev=a",
    '2026-09-24T10:05:00Z abandoned session=c issue=ABC-8 slot=- pr=- minutes=4 reason="parked, its waiter gone"',
  ].join("\n");
  assert.deepEqual(resumeCounts(log, "2026-09-21T00:00:00Z"), {
    total: 2,
    precheck: 0,
    waiter: 0,
    messaged: 0,
    booking: 0,
    operator: 1,
    fresh: 1,
  });
  const r = readLog(log);
  assert.equal(r[0]?.outcome, "abandoned");
  assert.equal(r[0]?.reason, "parked, its waiter gone");
  assert.equal(r[1]?.cause, "fresh");
});

test("an acknowledgement outlives a reload, and survives the minutes in its text changing", () =>
  inSandbox(async (s) => {
    world(s, [
      pr(21, {
        checks: undefined,
        commits: {
          nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ name: "e2e", conclusion: "FAILURE" }] } } } }],
        },
      }),
    ]);
    const store = Store.open(":memory:");
    const r = new ControlRoom(s.deps(), store);
    let snap = (await r.snapshot(true)) as Snap;
    const red = snap.alarms.find((a: Snap) => a.code === "RED");
    assert.ok(red, "a red check is an alarm");
    assert.equal(r.ack([red.key]), 1);
    snap = (await new ControlRoom(s.deps(), store).snapshot(true)) as Snap;
    assert.deepEqual(snap.acked, [red.key]);
    assert.equal(
      Store.key({ level: "adv", code: "STALE", text: "held 61 min" }),
      Store.key({ level: "adv", code: "STALE", text: "held 95 min" }),
    );
  }));

test("sweep goes through run-state, and frees only what the runtime proves gone", () =>
  inSandbox(async (s) => {
    world(s);
    s.runtime.running.add("sess-live");
    s.lock("slot-1", { session: "sess-live", item: "ABC-7", slot: "1", since: s.clock.ago(5) });
    s.lock("slot-2", { session: "sess-gone", item: "ABC-8", slot: "2", since: s.clock.ago(5) });
    const out = await room(s).sweep();
    assert.deepEqual(out.freed, ["ABC-8"]);
    assert.ok(existsSync(join(s.locks, "slot-1")));
    assert.ok(!existsSync(join(s.locks, "slot-2")));
    assert.match(
      s.read("work/TICK.log"),
      /abandoned session=sess-gone issue=ABC-8/,
      "logged by run-state, as the precheck's sweep is",
    );
  }));

test("GitHub unreadable is an alarm, never an empty picture", () =>
  inSandbox(async (s) => {
    s.github.graphqlData = undefined;
    const snap = (await room(s).snapshot(true)) as Snap;
    assert.match(snap.alarms[0].text, /GitHub unreadable/);
    s.runtime.down = true;
    const down = (await room(s).snapshot(true)) as Snap;
    assert.ok(down.alarms.some((a: Snap) => a.code === "RUNTIME"));
  }));

test("the page builds with its snapshot inside, safe to inline", () => {
  const template = readFileSync(join(APP, "control-room", "page.html"), "utf8");
  const page = buildPage(template, { note: "</script><!-- x", title: "Fix $' $& $` <img src=x onerror=alert(1)>" });
  assert.ok(!page.includes("__SNAPSHOT__"));
  assert.ok(!page.includes('"</script>'), "a closing tag in the data cannot end the script");
  const blob = page.slice(
    page.indexOf('id="snapshot">') + 'id="snapshot">'.length,
    page.indexOf("</script>", page.indexOf('id="snapshot">')),
  );
  assert.equal(
    JSON.parse(blob).title,
    "Fix $' $& $` <img src=x onerror=alert(1)>",
    "the snapshot round-trips, its script closed where the page closes it",
  );
  assert.throws(() => buildPage("no placeholder", {}));
});

test("a request target that cannot parse is a 400, and the server keeps serving", () =>
  inSandbox(async (s) => {
    world(s);
    const server = createServer(handler(room(s)));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as { port: number }).port;
    const get = (path: string) =>
      new Promise<number>((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on("error", reject);
        req.end();
      });
    try {
      assert.equal(await get("//"), 400);
      assert.equal(await get("//["), 400);
      assert.equal(await get("/health"), 200, "still up");
    } finally {
      server.close();
    }
  }));

test("a required check that did not pass is an alarm with its cause, and a pass is none", () =>
  inSandbox(async (s) => {
    world(s);
    s.config("- verify_required_paths: ui/");
    s.item("ABC-7", {
      state: "blocked",
      session: "sess-a",
      branch: "feat/ABC-7",
      checked: "verify_exclusive skipped abc123def456 no /dev/kvm",
    });
    s.item("ABC-8", {
      state: "parked",
      session: "sess-b",
      branch: "feat/ABC-8",
      checked: "verify_exclusive pass fed654cba321",
    });
    s.lock("item-ABC-7", { session: "sess-a", item: "ABC-7", since: s.clock.ago(5) });
    s.lock("item-ABC-8", { session: "sess-b", item: "ABC-8", since: s.clock.ago(5) });
    s.runtime.running.add("sess-a");
    s.runtime.running.add("sess-b");
    const snap = (await room(s).snapshot(true)) as Snap;
    const f7 = snap.flight.find((x: Snap) => x.item === "ABC-7");
    assert.deepEqual(f7.checked, {
      check: "verify_exclusive",
      result: "skipped",
      commit: "abc123def456",
      cause: "no /dev/kvm",
    });
    const check = snap.alarms.filter((a: Snap) => a.code === "CHECK");
    assert.equal(check.length, 1, "the pass raises none");
    assert.equal(check[0].level, "alarm");
    assert.match(
      check[0].text,
      /ABC-7: verify_exclusive did not run on abc123def456 — no \/dev\/kvm · held back from review/,
    );
    assert.equal(snap.config.verify_required_paths, "ui/");
  }));

test("every issue's Environment is listed, slot or not, and one with no open pull request is named", () =>
  inSandbox(async (s) => {
    world(s, [
      {
        number: 21,
        title: "x",
        url: "u",
        headRefName: "feat/ABC-7",
        baseRefName: "main",
        body: "Fixes ABC-7",
        author: { login: "dev-bot" },
        labels: { nodes: [] },
        reviewDecision: "REVIEW_REQUIRED",
        latestReviews: { nodes: [] },
        mergeable: "MERGEABLE",
        commits: { nodes: [] },
      },
    ]);
    s.config("- verify_environment: make e2e ENV={environment}");
    s.runtime.envs = [
      { name: "issue-abc-7", state: "hibernated", expiresAt: "", endpoints: [] },
      { name: "issue-abc-9", state: "running", expiresAt: "", endpoints: [] },
      { name: "scratch", state: "running", expiresAt: "", endpoints: [] },
    ];
    const snap = (await room(s).snapshot(true)) as Snap;
    assert.deepEqual(
      snap.environments.map((e: Snap) => e.name),
      ["issue-abc-7", "issue-abc-9"],
      "the issues' own, with no slot held",
    );
    const left = snap.alarms.filter((a: Snap) => a.code === "ENV-LEFT");
    assert.equal(left.length, 1);
    assert.match(left[0].text, /issue-abc-9 has no open pull request left/);
    s.runtime.down = true;
    assert.equal(((await room(s).snapshot(true)) as Snap).environments, null, "not measured, never none");
  }));
