// jira: the ticket as text, the endpoints Jira is migrating between, and an
// unreadable answer that is never read as "no work".
import assert from "node:assert/strict";
import { test } from "node:test";
import { adfToText, HttpJira, issueJql, labelEdit, textToAdf } from "../src/factory/jira.ts";

const SITE = "acme.atlassian.net";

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

/** An issue as either search endpoint answers it. */
const ISSUE = {
  key: "ABC-123",
  fields: {
    summary: "Checkout retries twice",
    description: {
      type: "doc",
      version: 1,
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What happens" }] },
        {
          type: "paragraph",
          content: [{ type: "text", text: "A failed payment retries twice." }],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "once on timeout" }] }],
            },
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "once on 502" }] }],
            },
          ],
        },
      ],
    },
    labels: ["agent/implement", "billing"],
    status: { name: "To Do" },
    updated: "2026-02-06T10:00:00.000+0000",
    reporter: { displayName: "Ada Lovelace" },
  },
};

test("the JQL names the project, the label and the open tickets, and quotes what needs it", () => {
  assert.equal(
    issueJql("ABC", "agent/implement"),
    'project = ABC AND labels = "agent/implement" AND statusCategory != Done ORDER BY created ASC',
  );
  assert.equal(
    issueJql("ABC", "implement"),
    "project = ABC AND labels = implement AND statusCategory != Done ORDER BY created ASC",
  );
  assert.ok(issueJql("ABC", 'say "hi"').includes('"say \\"hi\\""'));
});

test("a description in ADF reads as the text it means", () => {
  assert.equal(
    adfToText(ISSUE.fields.description),
    "## What happens\n\nA failed payment retries twice.\n\n- once on timeout\n- once on 502",
  );
  assert.equal(adfToText(null), "");
  assert.equal(
    adfToText({
      type: "doc",
      content: [
        { type: "codeBlock", content: [{ type: "text", text: "npm test" }] },
        { type: "mention", attrs: { text: "ada" } },
        { type: "inlineCard", attrs: { url: "https://example.test/x" } },
      ],
    }),
    "```\nnpm test\n```\n\n@ada\n\nhttps://example.test/x",
  );
});

test("a comment is one paragraph per block, and never empty", () => {
  assert.deepEqual(textToAdf("Opened #12.\n\nA review is waited on."), {
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Opened #12." }] },
      { type: "paragraph", content: [{ type: "text", text: "A review is waited on." }] },
    ],
  });
  assert.deepEqual(textToAdf("   "), { type: "doc", version: 1, content: [{ type: "paragraph", content: [] }] });
});

test("the search asks the current endpoint first, and maps what Jira answers", async () => {
  const { asked, fetchImpl } = fake([answer({ issues: [ISSUE] })]);
  const issues = await new HttpJira(SITE, fetchImpl).unclaimed("ABC", "agent/implement");
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/3/search/jql`);
  assert.equal(asked[0]?.init.method, "POST");
  assert.ok(String(asked[0]?.init.body).includes('"jql":"project = ABC AND labels = \\"agent/implement\\"'));
  assert.deepEqual(issues, [
    {
      key: "ABC-123",
      summary: "Checkout retries twice",
      description: "## What happens\n\nA failed payment retries twice.\n\n- once on timeout\n- once on 502",
      labels: ["agent/implement", "billing"],
      status: "To Do",
      url: `https://${SITE}/browse/ABC-123`,
      updated: "2026-02-06T10:00:00.000+0000",
      reporter: "Ada Lovelace",
    },
  ]);
});

test("a Server or older Cloud is found through the retired endpoint", async () => {
  const { asked, fetchImpl } = fake([answer({}, 404), answer({ issues: [ISSUE] })]);
  const issues = await new HttpJira(SITE, fetchImpl).unclaimed("ABC", "agent/implement");
  assert.equal(asked.length, 2);
  assert.ok(asked[1]?.url.startsWith(`https://${SITE}/rest/api/3/search?jql=`));
  assert.equal(issues?.length, 1);
});

test("a failed read is not an answer: undefined, never an empty list", async () => {
  const broken = fake([answer({ errorMessages: ["nope"] }, 500), answer({}, 410)]);
  assert.equal(await new HttpJira(SITE, broken.fetchImpl).unclaimed("ABC", "agent/implement"), undefined);
  const offline = fake([
    () => {
      throw new Error("no route to host");
    },
  ]);
  assert.equal(await new HttpJira(SITE, offline.fetchImpl).unclaimed("ABC", "agent/implement"), undefined);
  const shapeless = fake([answer({ startAt: 0 })]);
  assert.equal(await new HttpJira(SITE, shapeless.fetchImpl).unclaimed("ABC", "agent/implement"), undefined);
});

test("one ticket is read by key, whatever case it is asked in", async () => {
  const { asked, fetchImpl } = fake([answer(ISSUE)]);
  const issue = await new HttpJira(SITE, fetchImpl).get("abc-123");
  assert.equal(
    asked[0]?.url,
    `https://${SITE}/rest/api/3/issue/abc-123?fields=summary,description,labels,status,updated,reporter`,
  );
  assert.equal(issue?.key, "ABC-123");
  assert.equal(issue?.summary, "Checkout retries twice");
});

test("the claim is one edit: the hand-off label off, the claimed label on", async () => {
  assert.deepEqual(labelEdit(["agent/in-progress"], ["agent/implement"]), {
    update: { labels: [{ add: "agent/in-progress" }, { remove: "agent/implement" }] },
  });
  assert.equal(labelEdit([], []), undefined);
  const { asked, fetchImpl } = fake([answer(undefined, 204)]);
  const jira = new HttpJira(SITE, fetchImpl);
  assert.equal(await jira.labels("ABC-123", ["agent/in-progress"], ["agent/implement"]), true);
  assert.equal(asked[0]?.init.method, "PUT");
  assert.deepEqual(JSON.parse(String(asked[0]?.init.body)), {
    update: { labels: [{ add: "agent/in-progress" }, { remove: "agent/implement" }] },
  });
  assert.equal(await jira.labels("ABC-123", [], []), true);
  assert.equal(asked.length, 1);
});

test("a comment is posted as ADF, and a refusal is reported", async () => {
  const { asked, fetchImpl } = fake([answer({ id: "1" }), answer({}, 403)]);
  const jira = new HttpJira(SITE, fetchImpl);
  assert.equal(await jira.comment("ABC-123", "Opened #12."), true);
  assert.equal(asked[0]?.url, `https://${SITE}/rest/api/3/issue/ABC-123/comment`);
  assert.deepEqual(JSON.parse(String(asked[0]?.init.body)), {
    body: {
      type: "doc",
      version: 1,
      content: [{ type: "paragraph", content: [{ type: "text", text: "Opened #12." }] }],
    },
  });
  assert.equal(await jira.comment("ABC-123", "again"), false);
});
