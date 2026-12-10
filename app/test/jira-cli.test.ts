// jira-cli: the verbs a run calls — show a ticket, claim it in one edit,
// comment on it — and the refusals that keep a half-claim from happening.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { jira } from "../src/developer/jira-cli.ts";
import { inSandbox } from "./helpers.ts";

test("show reads one ticket: its summary, status, labels, url and description", () =>
  inSandbox(async (s) => {
    s.jira.tickets = [{ key: "ABC-7", title: "Add a flag", labels: ["agent/implement"] }];
    const r = await s.run(jira, ["show", "ABC-7"]);
    assert.equal(r.rc, 0, r.err);
    assert.match(r.out, /ABC-7 — Add a flag/);
    assert.match(r.out, /status: To Do/);
    assert.match(r.out, /labels: agent\/implement/);
    assert.match(r.out, /url: https:\/\/jsw.example.com\/browse\/ABC-7/);
  }));

test("show on a ticket nobody can read fails, and says so", () =>
  inSandbox(async (s) => {
    assert.equal((await s.run(jira, ["show", "ABC-9"])).rc, 1);
    s.jira.down = true;
    const r = await s.run(jira, ["show", "ABC-7"]);
    assert.equal(r.rc, 1);
    assert.match(r.err, /could not be read/);
  }));

test("the claim is one edit: the hand-off label off, the claimed label on", () =>
  inSandbox(async (s) => {
    s.jira.tickets = [{ key: "ABC-7", title: "Seven", labels: ["agent/implement"] }];
    const r = await s.run(jira, ["label", "ABC-7", "-agent/implement", "+agent/in-progress"]);
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual(s.jira.tickets[0]?.labels, ["agent/in-progress"]);
    assert.equal(r.out, "ABC-7: +agent/in-progress -agent/implement");
  }));

test("a label write with no plus or minus is a usage error, and writes nothing", () =>
  inSandbox(async (s) => {
    s.jira.tickets = [{ key: "ABC-7", title: "Seven", labels: ["agent/implement"] }];
    assert.equal((await s.run(jira, ["label", "ABC-7"])).rc, 2);
    assert.equal((await s.run(jira, ["label", "ABC-7", "agent/claimed"])).rc, 2);
    assert.deepEqual(s.jira.tickets[0]?.labels, ["agent/implement"]);
    assert.equal(s.jira.calls.filter((c) => c.startsWith("labels")).length, 0);
  }));

test("a comment is the report: from a file, or stdin, and never blank", () =>
  inSandbox(async (s) => {
    s.jira.tickets = [{ key: "ABC-7", title: "Seven", labels: [] }];
    s.write("report.md", "Opened #12.\n\nA review is waited on.\n");
    const r = await s.run(jira, ["comment", "ABC-7", join(s.home, "report.md")]);
    assert.equal(r.rc, 0, r.err);
    assert.equal(s.jira.threads.get("ABC-7")?.[0]?.text, "Opened #12.\n\nA review is waited on.");
    const fromStdin = await s.run(jira, ["comment", "ABC-7"], {}, "Blocked: the check needs a person.\n");
    assert.equal(fromStdin.rc, 0, fromStdin.err);
    assert.equal(s.jira.threads.get("ABC-7")?.length, 2);
    const blank = await s.run(jira, ["comment", "ABC-7"], {}, "  \n");
    assert.equal(blank.rc, 2);
    assert.match(blank.err, /never blank/);
  }));

test("with no jira_site there is no tracker, and nothing is attempted", () =>
  inSandbox(async (s) => {
    s.setConfig("jira_site", null);
    const r = await s.run(jira, ["show", "ABC-7"]);
    assert.equal(r.rc, 1);
    assert.match(r.err, /no jira_site/);
    assert.deepEqual(s.jira.calls, []);
  }));

test("a refused write is reported, never read as done", () =>
  inSandbox(async (s) => {
    s.jira.tickets = [{ key: "ABC-7", title: "Seven", labels: [] }];
    s.jira.down = true;
    assert.equal((await s.run(jira, ["label", "ABC-7", "+agent/failed"])).rc, 1);
    assert.equal((await s.run(jira, ["comment", "ABC-7"], {}, "x")).rc, 1);
  }));
