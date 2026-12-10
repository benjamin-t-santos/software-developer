// Jira, over REST: the gateway puts the credential on every request to the
// site's host, so there is no token here to find, hold or leak — as with
// GitHub. Two things differ. Jira answers with Atlassian Document Format
// rather than markdown, so a description is flattened for the prompt and a
// comment is built as ADF. And its search endpoint is mid-migration: Cloud
// serves `/rest/api/3/search/jql` and retires `/rest/api/3/search`, which is
// all a Server or Data Center still has — so the new one is asked first and
// the old one is the fallback.
//
// An unreadable answer is `undefined`, never an empty list: a failed read is
// not an answer (`self-modification.md` §10), and a precheck that read "no
// work" out of a 500 would silently stop the agent.

/** One comment on a ticket, as text. */
export interface JiraComment {
  readonly author: string;
  readonly text: string;
  readonly created: string;
}

/** What the kit needs of one ticket, and nothing else. */
export interface JiraIssue {
  /** The ticket key, `ABC-123`: what a branch, a commit and a pull request name. */
  readonly key: string;
  readonly summary: string;
  /** The description, ADF flattened to text; "" when the ticket has none. */
  readonly description: string;
  readonly labels: readonly string[];
  /** The workflow status as Jira names it, such as `In Progress`. */
  readonly status: string;
  /** The browse URL a person opens. */
  readonly url: string;
  readonly updated: string;
  readonly reporter: string;
}

export interface Jira {
  /** Open tickets carrying `label` in `project`, oldest first; undefined when Jira could not be read. */
  labelled(project: string, label: string, limit?: number): Promise<readonly JiraIssue[] | undefined>;
  /** One ticket; undefined when it is missing or could not be read. */
  get(key: string): Promise<JiraIssue | undefined>;
  /** Adds and removes labels in one edit: true once Jira took it. */
  labels(key: string, add: readonly string[], remove: readonly string[]): Promise<boolean>;
  /** Comments on the ticket as ADF: true once Jira took it. */
  comment(key: string, text: string): Promise<boolean>;
  /** Who last put `label` on the ticket, as the changelog records it; "" when nobody did or it could not be read. */
  labeller(key: string, label: string): Promise<string>;
  /** The ticket's comments since `since` (ISO, "" for all), oldest last; undefined when it could not be read. */
  comments(key: string, since?: string): Promise<readonly JiraComment[] | undefined>;
}

/** The fields every read asks for, so an answer carries what `JiraIssue` needs. */
export const FIELDS = "summary,description,labels,status,updated,reporter";

/**
 * The tickets of `project` carrying `label` that are still open. Jira's
 * `labels` is an exact match on one label, and `statusCategory` is the
 * language every workflow shares — a status name is not: it is per workflow.
 * Quoted, because a label may hold a slash or a space.
 */
export function issueJql(project: string, label: string): string {
  return `project = ${quote(project)} AND labels = ${quote(label)} AND statusCategory != Done ORDER BY created ASC`;
}

/** One JQL value, quoted unless it is already a plain word Jira accepts bare. */
function quote(value: string): string {
  return /^[A-Za-z0-9_]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** One ticket as Jira answers it, in either search shape. */
function issueOf(site: string, v: unknown): JiraIssue {
  const o = obj(v);
  const key = str(o.key);
  const f = obj(o.fields);
  return {
    key,
    summary: str(f.summary),
    description: adfToText(f.description).trim(),
    labels: arr(f.labels)
      .map(str)
      .filter((l) => l !== ""),
    status: str(obj(f.status).name),
    url: `https://${site}/browse/${key}`,
    updated: str(f.updated),
    reporter: str(obj(f.reporter).displayName),
  };
}

/**
 * An ADF document, or a plain string, as text a model reads: headings,
 * bullets, code and quotes keep the shape that carries meaning, and anything
 * the kit does not know is walked for its text rather than dropped.
 */
export function adfToText(node: unknown): string {
  if (node === null || node === undefined) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join("");
  const o = obj(node);
  const type = str(o.type);
  const inner = () => arr(o.content).map(adfToText);
  switch (type) {
    case "text":
      return str(o.text);
    case "hardBreak":
      return "\n";
    case "doc":
      return inner().join("\n\n");
    case "paragraph":
      return inner().join("");
    case "heading": {
      const depth = Number(obj(o.attrs).level) || 1;
      return `${"#".repeat(Math.min(Math.max(depth, 1), 6))} ${inner().join("")}`;
    }
    case "bulletList":
      return arr(o.content)
        .map((li) => `- ${adfToText(li).trim().replaceAll("\n", "\n  ")}`)
        .join("\n");
    case "orderedList":
      return arr(o.content)
        .map((li, i) => `${i + 1}. ${adfToText(li).trim().replaceAll("\n", "\n   ")}`)
        .join("\n");
    case "listItem":
      return inner()
        .filter((s) => s !== "")
        .join("\n");
    case "codeBlock":
      return `\`\`\`\n${inner().join("")}\n\`\`\``;
    case "blockquote":
      return inner()
        .join("\n\n")
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "rule":
      return "---";
    case "mention":
      return `@${str(obj(o.attrs).text)}`;
    case "inlineCard":
    case "link":
      return str(obj(o.attrs).url);
    default:
      return inner().join("\n");
  }
}

/**
 * Text as an ADF document, for a comment: one paragraph per blank-line
 * separated block, its newlines kept. Comments are text the kit writes, so
 * nothing is marked up — a person reads it, and Jira renders it plainly.
 */
export function textToAdf(text: string): Json {
  const blocks = text
    .replaceAll("\r\n", "\n")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b !== "");
  const content = blocks.map((b) => ({ type: "paragraph", content: [{ type: "text", text: b }] }));
  return { type: "doc", version: 1, content: content.length > 0 ? content : [{ type: "paragraph", content: [] }] };
}

/** The body that adds and removes labels in one edit, or undefined when neither is asked for. */
export function labelEdit(add: readonly string[], remove: readonly string[]): Json | undefined {
  const ops = [...add.map((name) => ({ add: name })), ...remove.map((name) => ({ remove: name }))];
  return ops.length === 0 ? undefined : { update: { labels: ops } };
}

/**
 * Who last put `label` on a ticket, from its changelog: the last entry adding
 * it wins, because a label taken off and put back is a fresh hand-off. The
 * changelog is per-field changes; a label change is one entry naming the
 * labels it added. "" when no entry adds it.
 */
export function labellerFrom(changelog: unknown, label: string): string {
  const histories = arr(obj(changelog).values);
  let who = "";
  for (const h of histories) {
    const o = obj(h);
    const added = arr(o.items).some(
      (i) => str(obj(i).field) === "labels" || str(obj(i).fieldId) === "labels",
    );
    const names = arr(o.items).flatMap((i) =>
      [str(obj(i).fromString), str(obj(i).toString)].flatMap((s) => s.split(" ")).filter((s) => s !== ""),
    );
    if (added && names.includes(label)) who = str(obj(o.author).displayName);
  }
  return who;
}

/** Jira over REST at `site`, which is a host such as `acme.atlassian.net`. */
export class HttpJira implements Jira {
  private readonly site: string;
  private readonly fetch: typeof fetch;
  private readonly timeoutMs: number;

  constructor(site: string, fetchImpl: typeof fetch = fetch, timeoutMs = 20_000) {
    this.site = site
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "")
      .toLowerCase();
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response | undefined> {
    try {
      return await this.fetch(`https://${this.site}${path}`, {
        ...init,
        headers: { accept: "application/json", "content-type": "application/json", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      return undefined;
    }
  }

  private async json(path: string, init: RequestInit = {}): Promise<unknown | undefined> {
    const res = await this.call(path, init);
    if (res === undefined || !res.ok) return undefined;
    try {
      return await res.json();
    } catch {
      return undefined;
    }
  }

  async labelled(project: string, label: string, limit = 50): Promise<readonly JiraIssue[] | undefined> {
    const jql = issueJql(project, label);
    const body = { jql, maxResults: limit, fields: FIELDS.split(",") };
    // Cloud's current endpoint, then the one Server, Data Center and older
    // Cloud still serve; a 404 or 410 is that migration, not a failure.
    let answer = await this.json("/rest/api/3/search/jql", { method: "POST", body: JSON.stringify(body) });
    if (answer === undefined) {
      const q = new URLSearchParams({ jql, maxResults: String(limit), fields: FIELDS });
      answer = await this.json(`/rest/api/3/search?${q.toString()}`);
    }
    if (answer === undefined) return undefined;
    const issues = arr(obj(answer).issues);
    // A body with no issues array is not an empty result: it is not an answer.
    if (obj(answer).issues === undefined) return undefined;
    return issues.map((i) => issueOf(this.site, i));
  }

  async get(key: string): Promise<JiraIssue | undefined> {
    const answer = await this.json(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${FIELDS}`);
    return answer === undefined ? undefined : { ...issueOf(this.site, answer), key: key.toUpperCase() };
  }

  async labels(key: string, add: readonly string[], remove: readonly string[]): Promise<boolean> {
    const body = labelEdit(add, remove);
    if (body === undefined) return true;
    const res = await this.call(`/rest/api/3/issue/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return res?.ok === true;
  }

  async comment(key: string, text: string): Promise<boolean> {
    const res = await this.call(`/rest/api/3/issue/${encodeURIComponent(key)}/comment`, {
      method: "POST",
      body: JSON.stringify({ body: textToAdf(text) }),
    });
    return res?.ok === true;
  }

  async labeller(key: string, label: string): Promise<string> {
    const answer = await this.json(`/rest/api/3/issue/${encodeURIComponent(key)}/changelog?maxResults=100`);
    return answer === undefined ? "" : labellerFrom(answer, label);
  }

  async comments(key: string, since = ""): Promise<readonly JiraComment[] | undefined> {
    const answer = await this.json(
      `/rest/api/3/issue/${encodeURIComponent(key)}/comment?maxResults=100&orderBy=created`,
    );
    if (answer === undefined || obj(answer).comments === undefined) return undefined;
    return arr(obj(answer).comments)
      .map((c) => obj(c))
      .map((c) => ({
        author: str(obj(c.author).displayName),
        text: adfToText(c.body),
        created: str(c.created),
      }))
      .filter((c) => since === "" || c.created >= since);
  }
}
