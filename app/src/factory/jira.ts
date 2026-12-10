// Jira, over REST: the gateway puts the credential on every request to the
// site's host, so there is no token here to find, hold or leak — as with
// GitHub. The site is Jira Server or Data Center (a host such as `jsw.example.com`), which serves
// REST v2 alone: a description and a comment are plain wiki-markup strings,
// not Atlassian Document Format, and a reporter has a username and a key
// rather than an account id. Cloud's `/rest/api/3` does not exist there.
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
  /** The description as Jira stores it (wiki markup), line ends as `\n`; "" when the ticket has none. */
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
  /** Open tickets carrying `label` in `project` (and `component`, when given), oldest first; undefined when Jira could not be read. */
  labelled(
    project: string,
    label: string,
    limit?: number,
    component?: string,
  ): Promise<readonly JiraIssue[] | undefined>;
  /** One ticket; undefined when it is missing or could not be read. */
  get(key: string): Promise<JiraIssue | undefined>;
  /** Adds and removes labels in one edit: true once Jira took it. */
  labels(key: string, add: readonly string[], remove: readonly string[]): Promise<boolean>;
  /** Comments on the ticket: true once Jira took it. */
  comment(key: string, text: string): Promise<boolean>;
  /** Who last put `label` on the ticket, as its username (the display name when it has none); "" when nobody did or it could not be read. */
  labeller(key: string, label: string): Promise<string>;
  /** The ticket's comments since `since` (ISO, "" for all), oldest last; undefined when it could not be read. */
  comments(key: string, since?: string): Promise<readonly JiraComment[] | undefined>;
}

/** The fields every read asks for, so an answer carries what `JiraIssue` needs. */
export const FIELDS = "summary,description,labels,status,updated,reporter";

/**
 * The tickets of `project` carrying `label` that are still open, in
 * `component` when one is named. Jira's `labels` is an exact match on one
 * label, and `statusCategory` is the language every workflow shares — a status
 * name is not: it is per workflow. Quoted, because a label may hold a slash or
 * a space, and a component usually does.
 */
export function issueJql(project: string, label: string, component = ""): string {
  const scope = component === "" ? "" : ` AND component = ${quote(component)}`;
  return `project = ${quote(project)}${scope} AND labels = ${quote(label)} AND statusCategory != Done ORDER BY created ASC`;
}

/** One JQL value, quoted unless it is already a plain word Jira accepts bare. */
function quote(value: string): string {
  return /^[A-Za-z0-9_]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v !== null && typeof v === "object" ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Jira's text with `\n` line ends: its wiki markup comes with `\r\n`. */
const text = (v: unknown): string => str(v).replaceAll("\r\n", "\n");

/** A moment as Jira writes it, `2025-10-30T14:14:38.000-0400`, in ms; NaN when it is not one. */
export function jiraTime(v: string): number {
  return Date.parse(v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
}

/** One ticket as Jira answers it. */
function issueOf(site: string, v: unknown): JiraIssue {
  const o = obj(v);
  const key = str(o.key);
  const f = obj(o.fields);
  return {
    key,
    summary: str(f.summary),
    description: text(f.description).trim(),
    labels: arr(f.labels)
      .map(str)
      .filter((l) => l !== ""),
    status: str(obj(f.status).name),
    url: `https://${site}/browse/${key}`,
    updated: str(f.updated),
    reporter: str(obj(f.reporter).displayName),
  };
}

/** The body that adds and removes labels in one edit, or undefined when neither is asked for. */
export function labelEdit(add: readonly string[], remove: readonly string[]): Json | undefined {
  const ops = [...add.map((name) => ({ add: name })), ...remove.map((name) => ({ remove: name }))];
  return ops.length === 0 ? undefined : { update: { labels: ops } };
}

/**
 * Who last put `label` on a ticket, from its changelog: the last history that
 * adds it wins, because a label taken off and put back is a fresh hand-off. A
 * label change is one item holding the labels before and after, space
 * separated, so a label is *added* where it is in the after and not the
 * before — a later edit that merely leaves it on, or takes it off, is not a
 * hand-off. The username, which is what a person is known by; "" when no
 * history adds it.
 */
export function labellerFrom(histories: unknown, label: string): string {
  let who = "";
  for (const h of arr(histories)) {
    const o = obj(h);
    const added = arr(o.items).some((i) => {
      if (str(obj(i).field) !== "labels") return false;
      const split = (v: unknown) => str(v).split(" ");
      return split(obj(i).toString).includes(label) && !split(obj(i).fromString).includes(label);
    });
    if (added) who = str(obj(o.author).name) || str(obj(o.author).displayName);
  }
  return who;
}

/** Jira over REST at `site`, which is a host such as `jsw.example.com`. */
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

  async labelled(
    project: string,
    label: string,
    limit = 50,
    component = "",
  ): Promise<readonly JiraIssue[] | undefined> {
    const body = { jql: issueJql(project, label, component), maxResults: limit, fields: FIELDS.split(",") };
    const answer = await this.json("/rest/api/2/search", { method: "POST", body: JSON.stringify(body) });
    // A body with no issues array is not an empty result: it is not an answer.
    if (answer === undefined || obj(answer).issues === undefined) return undefined;
    return arr(obj(answer).issues).map((i) => issueOf(this.site, i));
  }

  async get(key: string): Promise<JiraIssue | undefined> {
    const answer = await this.json(`/rest/api/2/issue/${encodeURIComponent(key)}?fields=${FIELDS}`);
    return answer === undefined ? undefined : { ...issueOf(this.site, answer), key: key.toUpperCase() };
  }

  async labels(key: string, add: readonly string[], remove: readonly string[]): Promise<boolean> {
    const body = labelEdit(add, remove);
    if (body === undefined) return true;
    const res = await this.call(`/rest/api/2/issue/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
    return res?.ok === true;
  }

  async comment(key: string, body: string): Promise<boolean> {
    const res = await this.call(`/rest/api/2/issue/${encodeURIComponent(key)}/comment`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    return res?.ok === true;
  }

  async labeller(key: string, label: string): Promise<string> {
    // Server and Data Center carry the changelog on the issue itself
    const answer = await this.json(`/rest/api/2/issue/${encodeURIComponent(key)}?fields=labels&expand=changelog`);
    return answer === undefined ? "" : labellerFrom(obj(obj(answer).changelog).histories, label);
  }

  async comments(key: string, since = ""): Promise<readonly JiraComment[] | undefined> {
    const answer = await this.json(
      `/rest/api/2/issue/${encodeURIComponent(key)}/comment?maxResults=100&orderBy=created`,
    );
    if (answer === undefined || obj(answer).comments === undefined) return undefined;
    const from = since === "" ? Number.NEGATIVE_INFINITY : Date.parse(since);
    return arr(obj(answer).comments)
      .map((c) => obj(c))
      .map((c) => ({
        author: str(obj(c.author).displayName),
        text: text(c.body),
        created: str(c.created),
      }))
      .filter((c) => jiraTime(c.created) >= from);
  }
}
