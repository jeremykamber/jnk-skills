#!/usr/bin/env bash
#
# One scheduled pass of jnk-eval or jnk-correct, scoped to one project.
#
#   scripts/jnk-schedule.sh run --mode eval    --project ~/Developer/repos/kynd
#   scripts/jnk-schedule.sh run --mode correct --project ~/Developer/repos/kynd --days 2
#   scripts/jnk-schedule.sh run --mode eval    --project . --dry-run
#
# Install the schedule with scripts/jnk-scheduler.sh; this script is what the
# launchd job (or cron line) calls.
#
# Scheduled runs are propose-only. They write one report under
# <project>/.ai/reports/ and touch nothing else. Applying an edit is a decision
# for a person, so it happens in an interactive session: run the same skill,
# read the report, approve.
#
# Environment:
#   JNK_AGENT        headless agent binary (default: omp)
#   JNK_AGENT_ARGS   extra flags, split on whitespace
#   JNK_MODEL        optional model override
#   JNK_MAX_TIME     per-run wall clock (default: 45m)
#   JNK_MAX_COST     optional spend cap in USD
#   JNK_STATE_DIR    logs and locks (default: ~/.local/state/jnk-skills)
#   JNK_REPORT_DIR   override the report directory
#
# Exit codes: 0 ran or cleanly skipped, 2 bad usage, 127 agent missing,
#             130 already running.

set -euo pipefail

MODE=""
PROJECT=""
DAYS=""
REPORT_DIR_OVERRIDE=""
DRY=0

usage() {
  sed -n '3,8p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    run) shift ;;
    --mode) MODE="${2:-}"; shift 2 ;;
    --project) PROJECT="${2:-}"; shift 2 ;;
    --days) DAYS="${2:-}"; shift 2 ;;
    --report-dir) REPORT_DIR_OVERRIDE="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) usage ;;
    *) echo "jnk-schedule: unknown argument '$1'" >&2; usage ;;
  esac
done

case "$MODE" in
  eval) DAYS="${DAYS:-7}" ;;
  correct) DAYS="${DAYS:-2}" ;;
  *) echo "jnk-schedule: --mode must be eval or correct" >&2; exit 2 ;;
esac

[ -n "$PROJECT" ] || { echo "jnk-schedule: --project is required" >&2; exit 2; }
[ -d "$PROJECT" ] || { echo "jnk-schedule: no such directory: $PROJECT" >&2; exit 2; }
PROJECT="$(cd "$PROJECT" && pwd -P)"
SLUG="$(basename "$PROJECT")"

AGENT_BIN="${JNK_AGENT:-omp}"
MAX_TIME="${JNK_MAX_TIME:-45m}"
STATE="${JNK_STATE_DIR:-$HOME/.local/state/jnk-skills}/$SLUG"

if [ -n "$REPORT_DIR_OVERRIDE" ]; then
  REPORT_DIR="$REPORT_DIR_OVERRIDE"
elif [ -d "$PROJECT/.ai" ]; then
  REPORT_DIR="$PROJECT/.ai/reports"
else
  REPORT_DIR="$STATE/reports"
fi

mkdir -p "$STATE" "$REPORT_DIR"
stamp="$(date -u +%Y%m%d-%H%M%S)"
log="$STATE/${MODE}-$stamp.log"
report="$REPORT_DIR/${MODE}-$(date +%Y-%m-%d).md"
# Two manual runs on one day must not overwrite each other.
[ -e "$report" ] && report="${report%.md}-$(date +%H%M).md"

if ! command -v "$AGENT_BIN" >/dev/null 2>&1; then
  echo "jnk-schedule: '$AGENT_BIN' not found on PATH (set JNK_AGENT)" >&2
  exit 127
fi

if [ "$MODE" = "eval" ]; then
  prompt="Run the jnk-eval skill as a scheduled pass, scoped to this project only: $PROJECT.
Mine the last $DAYS days of my sessions that belong to this project, and no other project.
This is a report-only run. Do not edit product code, skills, AGENTS.md, or tools. Do not
create branches and do not commit.
Score the rubric's four lenses (arc, gate discipline, artifact discipline, failure
catalog) with counts and quoted lines, then name the failures and the smallest
evidence-based edits. Every proposed edit needs the moment that justifies it.
Write the report to $report. If there is nothing to report, write one line saying so.
Finish by printing the report path and a one-line summary."
else
  prompt="Run the jnk-correct skill in propose mode, scoped to this project only: $PROJECT.
Look at the last $DAYS days of my sessions in this project for corrections I made at
least twice: the same thing I asked you to redo, fix, or stop doing, repeating.
This is a report-only run. Do not edit files, do not create branches, do not commit.
For each repeated correction, write: the mistake in one line; the evidence (the session
and what I said); the cost; the highest rung that would make it impossible (architecture,
type, lint, test, docs) and why the rungs above it do not work; a concrete draft of the
check and where it would live; and how to prove the check fires.
Write the report to $report. If no correction repeated, write one line saying so.
Finish by printing the report path and a one-line summary."
fi

read -r -a args <<< "${JNK_AGENT_ARGS:-}"
if [ ${#args[@]} -eq 0 ]; then
  args=(-p --cwd "$PROJECT" --auto-approve --max-time "$MAX_TIME" --no-title)
fi
[ -n "${JNK_MODEL:-}" ] && args+=(--model "$JNK_MODEL")
[ -n "${JNK_MAX_COST:-}" ] && args+=(--max-cost "$JNK_MAX_COST")
args+=("$prompt")

if [ "$DRY" -eq 1 ]; then
  printf '%s' "$AGENT_BIN"
  printf ' %q' "${args[@]}"
  printf '\n'
  exit 0
fi

# One pass per project and mode. A lock older than three hours is stale: the
# run was killed (machine slept, agent crashed), and blocking forever would
# silently stop the schedule.
lock="$STATE/lock.$MODE"
if ! mkdir "$lock" 2>/dev/null; then
  age=$(( $(date +%s) - $(stat -f %m "$lock" 2>/dev/null || echo 0) ))
  if [ "$age" -lt 10800 ]; then
    echo "jnk-schedule: $MODE already running for $SLUG (lock $lock)" >&2
    exit 130
  fi
  rmdir "$lock" 2>/dev/null || true
  mkdir "$lock" 2>/dev/null || { echo "jnk-schedule: cannot take lock $lock" >&2; exit 130; }
fi
trap 'rmdir "$lock" 2>/dev/null || true' EXIT

echo "jnk-schedule: $MODE $SLUG"
echo "jnk-schedule: report $report"
echo "jnk-schedule: log    $log"

status=0
if "$AGENT_BIN" "${args[@]}" >"$log" 2>&1; then
  echo "jnk-schedule: done"
  headline="done"
else
  status=$?
  echo "jnk-schedule: agent exited $status (see $log)" >&2
  headline="failed ($status)"
fi

if command -v osascript >/dev/null 2>&1; then
  osascript -e "display notification \"$SLUG $MODE $headline\" with title \"jnk scheduled pass\" subtitle \"$(basename "$report")\"" >/dev/null 2>&1 || true
fi

exit "$status"
