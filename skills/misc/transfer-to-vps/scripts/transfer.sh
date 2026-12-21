#!/usr/bin/env bash
# Move the current Pi session to a Herdr session on another machine.
#
#   transfer.sh [--machine vps] [--ssh vps] [--label NAME] [--force]
#
# Prints the facts the caller needs:
#
#   REMOTE_ROOT=/home/you/Developer/project
#   SESSION=/home/you/.pi/agent/sessions/--home-you-Developer-project--/<file>.jsonl
#   WORKSPACE=wE
#   PANE=wE:p2
#   AGENT=pi-project
#
# It copies the project tree (with .git when it is a directory), the Pi
# transcript, and starts Pi on the remote host with --fork. It does not prompt
# the remote agent: the prompt depends on where the conversation stopped.
#
# Exit 3 when the remote directory exists and was not written by this script,
# unless --force is given. Nothing is deleted on the remote host.

set -euo pipefail

MACHINE=vps
SSH_TARGET=
LABEL=
FORCE=0
MARKER=.pi-transfer

die() {
  printf 'transfer: %s\n' "$*" >&2
  exit 1
}

say() {
  printf '%s\n' "$*"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --machine) MACHINE=${2:?}; shift 2 ;;
    --ssh) SSH_TARGET=${2:?}; shift 2 ;;
    --label) LABEL=${2:?}; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h | --help) sed -n '2,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

SSH_TARGET=${SSH_TARGET:-$MACHINE}

# --- preconditions -----------------------------------------------------------

[ "${HERDR_ENV:-}" = 1 ] || die "not inside a Herdr pane (HERDR_ENV is not 1)"
[ -n "${PI_SESSION_FILE:-}" ] || die "PI_SESSION_FILE is not set"
[ -f "$PI_SESSION_FILE" ] || die "session file not found: $PI_SESSION_FILE"
command -v rsync >/dev/null || die "rsync is not installed"
command -v jq >/dev/null || die "jq is not installed"

ssh -o BatchMode=yes -o ConnectTimeout=10 "$SSH_TARGET" true 2>/dev/null ||
  die "cannot ssh to $SSH_TARGET without a password prompt"
herdr machine list | awk -F'\t' -v m="$MACHINE" '$2 == m { found = 1 } END { exit !found }' ||
  die "no Herdr machine profile named $MACHINE"

# --- where things go ---------------------------------------------------------

# Git root when inside a repo, else the current directory.
ROOT=$(git -C "$PWD" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$PWD")
REMOTE_HOME=$(ssh -o BatchMode=yes "$SSH_TARGET" 'printf %s "$HOME"')

case "$ROOT" in
  "$HOME"/*) REMOTE_ROOT="$REMOTE_HOME/${ROOT#"$HOME"/}" ;;
  *) REMOTE_ROOT="$REMOTE_HOME/transfers/$(basename "$ROOT")" ;;
esac

NAME=${LABEL:-$(basename "$ROOT")}
NAME=$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g; s/--*/-/g; s/^-//; s/-$//' | cut -c1-20)
[ -n "$NAME" ] || NAME=transfer

# A live agent keeps its name after its workspace is closed, so a re-run for
# the same project must not collide with the previous attempt.
TAKEN=$(herdr --machine "$MACHINE" agent list | jq -r '.result.agents[]?.name // empty')
AGENT="pi-$NAME"
N=2
while printf '%s\n' "$TAKEN" | grep -qxF "$AGENT"; do
  [ "$N" -gt 9 ] && die "no free agent name for pi-$NAME"
  AGENT="pi-$NAME-$N"
  N=$((N + 1))
done

# The session directory is the remote cwd with every "/" turned into "-",
# wrapped in "--" on both sides. Pi uses the same rule everywhere, so the
# copied transcript lands where `pi -r` looks for it.
REMOTE_SESSION_DIR="$REMOTE_HOME/.pi/agent/sessions/--$(printf '%s' "${REMOTE_ROOT#/}" | sed 's|/|-|g')--"
SESSION_FILE="$REMOTE_SESSION_DIR/$(basename "$PI_SESSION_FILE")"

# --- the copy ----------------------------------------------------------------

# openrsync ships on macOS and rejects the GNU "--exclude pattern" split form,
# so every filter stays one --exclude=PATTERN argument and every flag below is
# one that both implementations accept.
EXCLUDES=(
  --exclude=node_modules/
  --exclude=.venv/
  --exclude=venv/
  --exclude=__pycache__/
  --exclude=.mypy_cache/
  --exclude=.pytest_cache/
  --exclude=.ruff_cache/
  --exclude=.next/
  --exclude=.turbo/
  --exclude=dist/
  --exclude=build/
  --exclude=target/
  --exclude=.cache/
  --exclude=.DS_Store
  --exclude=*.log
)

# A linked worktree or submodule has a .git *file* that points at another
# repository. Copying it leaves a broken pointer, so the tree travels without
# it and the remote gets a fresh commit instead.
if [ -d "$ROOT/.git" ]; then
  GIT_MODE=copy-dir
elif [ -f "$ROOT/.git" ]; then
  GIT_MODE=linked
  EXCLUDES+=(--exclude=.git)
else
  GIT_MODE=fresh
fi

if ssh -o BatchMode=yes "$SSH_TARGET" "test -d \"$REMOTE_ROOT\""; then
  if ! ssh -o BatchMode=yes "$SSH_TARGET" "test -f \"$REMOTE_ROOT/$MARKER\"" && [ "$FORCE" -ne 1 ]; then
    say "transfer: $REMOTE_ROOT already exists and is not a transfer target." >&2
    say "transfer: re-run with --force to copy into it anyway." >&2
    exit 3
  fi
fi

ssh -o BatchMode=yes "$SSH_TARGET" "mkdir -p \"$REMOTE_ROOT\" \"$REMOTE_SESSION_DIR\""

rsync -a "${EXCLUDES[@]}" "$ROOT"/ "$SSH_TARGET:$REMOTE_ROOT"/

# --- git state ---------------------------------------------------------------

if [ "$GIT_MODE" = copy-dir ]; then
  say "git: .git copied"
else
  say "git: no local .git directory ($GIT_MODE); making an initial commit on the remote"
  ssh -o BatchMode=yes "$SSH_TARGET" "cd \"$REMOTE_ROOT\" && \
    if ! git rev-parse --git-dir >/dev/null 2>&1; then git init -q; fi && \
    git add -A && \
    git -c user.name=pi -c user.email=pi@localhost commit -qm 'transfer: initial snapshot' 2>/dev/null || true"
fi

# The marker records where this copy came from. It is also what --force
# protects: a directory with a marker was written by this script before. It is
# written after the copy so the git exclude below is not overwritten by the
# arriving .git, and so a half-finished transfer never claims to be a target.
ssh -o BatchMode=yes "$SSH_TARGET" "printf '%s\n' \"$ROOT\" > \"$REMOTE_ROOT/$MARKER\" && \
  if [ -d \"$REMOTE_ROOT/.git\" ]; then
    grep -qxF '$MARKER' \"$REMOTE_ROOT/.git/info/exclude\" 2>/dev/null ||
      printf '%s\n' '$MARKER' >> \"$REMOTE_ROOT/.git/info/exclude\"
  fi"

# --- transcript --------------------------------------------------------------

scp -q "$PI_SESSION_FILE" "$SSH_TARGET:$SESSION_FILE"

LOCAL_LINES=$(wc -l <"$PI_SESSION_FILE" | tr -d ' ')
REMOTE_LINES=$(ssh -o BatchMode=yes "$SSH_TARGET" "wc -l <\"$SESSION_FILE\"" | tr -d ' ')
[ "$LOCAL_LINES" = "$REMOTE_LINES" ] ||
  die "transcript truncated: $LOCAL_LINES lines local, $REMOTE_LINES remote"

# A dry-run copy that creates or transfers nothing proves the tree arrived as
# it left. Timestamp-only notes on directories (".d..t") are not differences.
DIFF=$(rsync -a --dry-run -i "${EXCLUDES[@]}" "$ROOT"/ "$SSH_TARGET:$REMOTE_ROOT"/ | grep -E '^(>f|c)' || true)
if [ -z "$DIFF" ]; then
  say "copy: verified (no differences on a second pass)"
else
  say "copy: warning - a second pass still sees differences:" >&2
  printf '%s\n' "$DIFF" | head -5 >&2
fi

# --- the remote herdr session ------------------------------------------------

json() { jq -r "$1"; }

WS_JSON=$(herdr --machine "$MACHINE" workspace create --label "$NAME" --no-focus)
WORKSPACE=$(printf '%s' "$WS_JSON" | json '.result.workspace.workspace_id')
FIRST_TAB=$(printf '%s' "$WS_JSON" | json '.result.tab.tab_id')

# A failure after this point leaves a half-built workspace behind, so take it
# down again instead of leaving an empty tab for the user to clean up.
cleanup_workspace() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    herdr --machine "$MACHINE" workspace close "$WORKSPACE" >/dev/null 2>&1 || true
  fi
}
trap cleanup_workspace EXIT

TAB_JSON=$(herdr --machine "$MACHINE" tab create --workspace "$WORKSPACE" \
  --cwd "$REMOTE_ROOT" --label "$NAME" --no-focus)
PANE=$(printf '%s' "$TAB_JSON" | json '.result.root_pane.pane_id')

# Drop the empty tab that `workspace create` opened in the home directory.
herdr --machine "$MACHINE" tab close "$FIRST_TAB" >/dev/null

START_JSON=$(herdr --machine "$MACHINE" agent start "$AGENT" --kind pi --pane "$PANE" \
  -- --fork "$SESSION_FILE")
printf '%s' "$START_JSON" | jq -e '.result.agent.interactive_ready == true' >/dev/null ||
  die "Pi started in $PANE but Herdr does not see it ready; read the pane first"

say
say "REMOTE_ROOT=$REMOTE_ROOT"
say "SESSION=$SESSION_FILE"
say "WORKSPACE=$WORKSPACE"
say "PANE=$PANE"
say "AGENT=$AGENT"
