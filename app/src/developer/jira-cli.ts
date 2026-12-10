// jira — a run's hands on the tracker: reading one ticket, claiming it,
// unclaiming it, and the comment that says what the run did. The app detects
// and the agent acts (self-modification.md §4), so nothing here decides
// anything: it is the verb the instructions call, spelled once, so a run never
// builds a REST call of its own and never has to hold a credential.
//
//   jira show <KEY>
//   jira label <KEY> <-label> <+label> …     one edit: minus removes, plus adds
//   jira comment <KEY> [file]                the file, or stdin, as the body
//
// The site is `jira_site` in work/CONFIG.md; the credential is added to each
// request on its way out and never appears here.
import type { Command } from "../factory/context.ts";
import { readText } from "../factory/kv.ts";
import { Kit } from "./kit.ts";

export const jira: Command = async (deps, args) => {
  const [verb, ...rest] = args;
  const kit = new Kit(deps);
  const client = kit.jira;
  if (client === undefined) {
    deps.io.err("no jira_site in work/CONFIG.md: there is no tracker to write to");
    return 1;
  }
  switch (verb) {
    case "show":
      return show(client, kit, deps, rest);
    case "label":
      return label(client, deps, rest);
    case "comment":
      return comment(client, deps, rest);
    default:
      deps.io.err("usage: jira show <KEY> | jira label <KEY> <-label> <+label> | jira comment <KEY> [file]");
      return 2;
  }
};

async function show(client: NonNullable<Kit["jira"]>, kit: Kit, deps: Parameters<Command>[0], args: readonly string[]) {
  const key = args[0];
  if (!key) {
    deps.io.err("usage: jira show <KEY>");
    return 2;
  }
  const issue = await client.get(key);
  if (issue === undefined) {
    deps.io.err(`${key} could not be read from the tracker: not found, or Jira did not answer`);
    return 1;
  }
  deps.io.out(`${issue.key} — ${issue.summary}`);
  deps.io.out(`status: ${issue.status}`);
  deps.io.out(`labels: ${issue.labels.join(" ") || "(none)"}`);
  deps.io.out(`url: ${issue.url}`);
  // who handed it over: the `Requested by` line a pull request opens with
  const by = await client.labeller(issue.key, kit.labelHandoff);
  if (by !== "") deps.io.out(`handed off by: ${by}`);
  if (issue.description !== "") deps.io.out(`\n${issue.description}`);
  return 0;
}

/**
 * The claim and the giving up: the hand-off label off and the claimed label on
 * in one edit, so a claim is never half made. `+` adds, `-` removes.
 */
async function label(client: NonNullable<Kit["jira"]>, deps: Parameters<Command>[0], args: readonly string[]) {
  const key = args[0];
  const ops = args.slice(1);
  if (!key || ops.length === 0 || ops.some((o) => !/^[+-].+/.test(o))) {
    deps.io.err("usage: jira label <KEY> <-label> <+label> — one edit, plus adds and minus removes");
    return 2;
  }
  const add = ops.filter((o) => o.startsWith("+")).map((o) => o.slice(1));
  const remove = ops.filter((o) => o.startsWith("-")).map((o) => o.slice(1));
  if (!(await client.labels(key, add, remove))) {
    deps.io.err(`${key}: the labels were not written — Jira refused, or did not answer`);
    return 1;
  }
  deps.io.out(`${key}: ${[...add.map((l) => `+${l}`), ...remove.map((l) => `-${l}`)].join(" ")}`);
  return 0;
}

/** The report a run leaves: what it did, and what happens next, with its session link. */
async function comment(client: NonNullable<Kit["jira"]>, deps: Parameters<Command>[0], args: readonly string[]) {
  const key = args[0];
  const file = args[1];
  if (!key) {
    deps.io.err("usage: jira comment <KEY> [file] — the file, or stdin with none");
    return 2;
  }
  const body = (file ? readText(file) : deps.stdin()).trim();
  if (body === "") {
    deps.io.err("empty body: the comment is what the run did, so it is never blank");
    return 2;
  }
  if (!(await client.comment(key, body))) {
    deps.io.err(`${key}: the comment was not written — Jira refused, or did not answer`);
    return 1;
  }
  deps.io.out(`${key}: commented`);
  return 0;
}
