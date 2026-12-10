#!/usr/bin/env bash
# jira.sh — the run's hands on the tracker: show a ticket, claim it, give it
# back, comment on it. app/src/developer/jira-cli.ts.
exec "$BASH" "$(dirname "$0")/../bin/sd" jira "$@"
