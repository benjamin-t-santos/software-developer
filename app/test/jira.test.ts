// jira: a Server or Data Center site over REST v2 — the ticket as text, the
// changelog's hand-off, and an unreadable answer that is never read as "no work".
import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpJira, issueJql, jiraTime, labelEdit, labellerFrom } from "../src/factory/jira.ts";

const SITE = "jsw.example.com";

/** One response, as `HttpJira` reads it. */
function answer(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

/** A fetch that answers with `responses` in turn and records what was asked. */
function fake(responses: (Response | (() => never))[]) {
  const asked: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    asked.push({ url: String(url), init });
    const next = responses.shift();
    if (next === undefined) throw new Error("asked more times than the test answers");
    if (typeof next === "function") return next();
    return next;
  }) as unknown as typeof fetch;
  return { asked, fetchImpl };
}

/** An issue as `POST /rest/api/2/search` answers it on Server and Data Center: wiki markup, CRLF line ends. */
const ISSUE = {
  id: "10042",
  key: "ABC-123",
  fields: {
    summary: "Retry a failed payment twice",
    description: "A failed payment is not retried.\r\n * Retry once on timeout\r\n * Retry once on 502\r\n\r\n ",
    labels: ["agent-implement", "internal"],
    status: { name: "To Do", statusCategory: { key: "new", name: "To Do" } },
    updated: "2025-10-30T14:14:37.000-0400",
    reporter: { name: "alovelace", key: "JIRAUSER10001", displayName: "ADA LOVELACE" },
  },
};

test("the JQL names the project, the component, the label and the open tickets, and quotes what needs it", () => {
  assert.equal(
    issueJql("ABC", "agent-implement", "Checkout Flow"),
    'project = ABC AND component = "Checkout Flow" AND labels = "agent-implement" AND statusCategory != Done ORDER BY created ASC',
  );
  assert.equal(
    issueJql("ABC", "implement"),
    "project = ABC AND labels = implement AND statusCategory != Done ORDER BY created ASC",
    "no component: the whole project",
  );
  assert.ok(issueJql("ABC", 'say "hi"').includes('"say \\"hi\\""'));
});

test("the search is REST v2, scoped to the component, and maps what Jira answers", async () => {
  const { asked, fetchImpl } = fake([answer({ startAt: 0, maxResults: 50, total: 1, issues: [ISSUE] })]);
  const issues = await new HttpJira(SITE, fetchImpl).labelled("ABC", "agent-implement", 50, "Checkout Flow");
  assert.equal(asked.length, 1, "no Cloud endpoint is tried first");
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/2/search`);
  assert.equal(asked[0]?.init.method, "POST");
  const body = JSON.parse(String(asked[0]?.init.body));
  assert.equal(
    body.jql,
    'project = ABC AND component = "Checkout Flow" AND labels = "agent-implement" AND statusCategory != Done ORDER BY created ASC',
  );
  assert.equal(body.maxResults, 50);
  assert.ok(body.fields.includes("labels"));
  assert.deepEqual(issues, [
    {
      key: "ABC-123",
      summary: "Retry a failed payment twice",
      description: "A failed payment is not retried.\n * Retry once on timeout\n * Retry once on 502",
      labels: ["agent-implement", "internal"],
      status: "To Do",
      url: `https://${SITE}/browse/ABC-123`,
      updated: "2025-10-30T14:14:37.000-0400",
      reporter: "ADA LOVELACE",
    },
  ]);
});

test("no ticket carrying the label is an empty answer; a failed read is not an answer", async () => {
  const none = fake([answer({ issues: [], total: 0 })]);
  assert.deepEqual(await new HttpJira(SITE, none.fetchImpl).labelled("ABC", "agent-implement"), []);
  const broken = fake([answer({ errorMessages: ["nope"] }, 500)]);
  assert.equal(await new HttpJira(SITE, broken.fetchImpl).labelled("ABC", "agent-implement"), undefined);
  const unauthorised = fake([answer({}, 401)]);
  assert.equal(await new HttpJira(SITE, unauthorised.fetchImpl).labelled("ABC", "agent-implement"), undefined);
  const offline = fake([
    () => {
      throw new Error("no route to host");
    },
  ]);
  assert.equal(await new HttpJira(SITE, offline.fetchImpl).labelled("ABC", "agent-implement"), undefined);
  const shapeless = fake([answer({ startAt: 0 })]);
  assert.equal(await new HttpJira(SITE, shapeless.fetchImpl).labelled("ABC", "agent-implement"), undefined);
});

test("one ticket is read by key, whatever case it is asked in", async () => {
  const { asked, fetchImpl } = fake([answer(ISSUE)]);
  const issue = await new HttpJira(SITE, fetchImpl).get("abc-123");
  assert.equal(
    asked[0]?.url,
    `https://${SITE}/rest/api/2/issue/abc-123?fields=summary,description,labels,status,updated,reporter`,
  );
  assert.equal(issue?.key, "ABC-123");
  assert.equal(issue?.summary, "Retry a failed payment twice");
});

test("the claim is one edit: the hand-off label off, the claimed label on", async () => {
  assert.deepEqual(labelEdit(["agent-in-progress"], ["agent-implement"]), {
    update: { labels: [{ add: "agent-in-progress" }, { remove: "agent-implement" }] },
  });
  assert.equal(labelEdit([], []), undefined);
  const { asked, fetchImpl } = fake([answer(undefined, 204)]);
  const jira = new HttpJira(SITE, fetchImpl);
  assert.equal(await jira.labels("ABC-123", ["agent-in-progress"], ["agent-implement"]), true);
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/2/issue/ABC-123`);
  assert.equal(asked[0]?.init.method, "PUT");
  assert.deepEqual(JSON.parse(String(asked[0]?.init.body)), {
    update: { labels: [{ add: "agent-in-progress" }, { remove: "agent-implement" }] },
  });
  assert.equal(await jira.labels("ABC-123", [], []), true);
  assert.equal(asked.length, 1);
});

test("a comment is posted as the plain string v2 takes, and a refusal is reported", async () => {
  const { asked, fetchImpl } = fake([answer({ id: "1" }, 201), answer({}, 403)]);
  const jira = new HttpJira(SITE, fetchImpl);
  assert.equal(await jira.comment("ABC-123", "Opened #12.\n\nA review is waited on."), true);
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/2/issue/ABC-123/comment`);
  assert.deepEqual(JSON.parse(String(asked[0]?.init.body)), { body: "Opened #12.\n\nA review is waited on." });
  assert.equal(await jira.comment("ABC-123", "again"), false);
});

test("comments are read as text, and `since` is a moment, whatever offset Jira writes", async () => {
  const comments = {
    startAt: 0,
    maxResults: 100,
    total: 2,
    comments: [
      {
        author: { name: "alovelace", displayName: "ADA LOVELACE" },
        body: "Which payment?\r\nThe card one.",
        created: "2026-02-06T09:00:00.000-0500",
      },
      {
        author: { name: "dev-bot", displayName: "dev-bot" },
        body: "Opened #12.",
        created: "2026-02-06T15:30:00.000+0100",
      },
    ],
  };
  const all = fake([answer(comments)]);
  const jira = new HttpJira(SITE, all.fetchImpl);
  const read = await jira.comments("ABC-123");
  assert.equal(all.asked[0]?.url, `https://${SITE}/rest/api/2/issue/ABC-123/comment?maxResults=100&orderBy=created`);
  assert.deepEqual(
    read?.map((c) => [c.author, c.text]),
    [
      ["ADA LOVELACE", "Which payment?\nThe card one."],
      ["dev-bot", "Opened #12."],
    ],
  );
  // 09:00-0500 is 14:00Z and 15:30+0100 is 14:30Z: a string comparison would put them the other way round
  const since = fake([answer(comments)]);
  const later = await new HttpJira(SITE, since.fetchImpl).comments("ABC-123", "2026-02-06T14:15:00Z");
  assert.deepEqual(
    later?.map((c) => c.author),
    ["dev-bot"],
  );
  const unread = fake([answer({}, 500)]);
  assert.equal(await new HttpJira(SITE, unread.fetchImpl).comments("ABC-123"), undefined);
});

test("Jira's moments parse with their offset", () => {
  assert.equal(jiraTime("2025-10-30T14:14:38.000-0400"), Date.parse("2025-10-30T18:14:38Z"));
  assert.equal(jiraTime("2025-10-30T14:14:38.000+0000"), Date.parse("2025-10-30T14:14:38Z"));
});

/** A history as `?expand=changelog` carries it: a label change names the labels before and after, space separated. */
const history = (name: string, from: string, to: string, field = "labels") => ({
  id: "1",
  author: { name, key: `JIRAUSER-${name}`, displayName: name.toUpperCase() },
  created: "2025-10-30T14:14:38.000-0400",
  items: [{ field, fieldtype: "jira", from: null, fromString: from, to: null, toString: to }],
});

test("who handed a ticket off is who last added the label — not who later took it off", async () => {
  const histories = [
    history("alice", "", "agent-implement"),
    // the claim: the bot swaps the hand-off label for its own
    history("dev-bot", "agent-implement", "agent-in-progress"),
  ];
  assert.equal(labellerFrom(histories, "agent-implement"), "alice", "taking it off is not putting it on");
  assert.equal(labellerFrom(histories, "agent-in-progress"), "dev-bot");
  // another label added while it stays on is not a fresh hand-off
  assert.equal(
    labellerFrom(
      [...histories.slice(0, 1), history("carol", "agent-implement", "agent-implement internal")],
      "agent-implement",
    ),
    "alice",
  );
  // taken off and put back is
  assert.equal(
    labellerFrom([...histories, history("carol", "internal", "agent-implement internal")], "agent-implement"),
    "carol",
  );
  assert.equal(
    labellerFrom([history("alice", "", "agent-implement", "summary")], "agent-implement"),
    "",
    "another field",
  );
  assert.equal(labellerFrom(undefined, "agent-implement"), "");

  const { asked, fetchImpl } = fake([answer({ key: "ABC-123", changelog: { total: 2, histories } })]);
  assert.equal(await new HttpJira(SITE, fetchImpl).labeller("ABC-123", "agent-implement"), "alice");
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/2/issue/ABC-123?fields=labels&expand=changelog`);
  const down = fake([answer({}, 500)]);
  assert.equal(await new HttpJira(SITE, down.fetchImpl).labeller("ABC-123", "agent-implement"), "");
});
