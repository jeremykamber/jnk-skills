#!/usr/bin/env bash
#
# Set up the jnk workflow on this machine.
#
#   ./setup.sh                    tools, skills, the global rules, and the principles onto the machine
#   ./setup.sh --project <dir>    also stand up a project: its gate stack and its AGENTS.md
#   ./setup.sh --dry-run          show what would change, change nothing
#
# Safe to re-run. Existing symlinks are replaced; nothing is deleted.
#
# The gate tooling — the `gates` runner, the `crap` metric, `depth`, and the
# configs the arch and mutation gates read — is vendored in ./tools and
# ./templates, so this checkout stands alone: clone it, run this script, and the
# skills work. The uncle-bob-workflow kit is where those files are developed;
# ./tools/VENDORED.md records the version this copy came from, and
# ./tools/sync-from-kit.sh moves the copy forward when the kit is present.

set -euo pipefail

WF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIRS=("$HOME/.agents/skills" "$HOME/.pi/agent/skills")
# Where each agent harness reads its global instructions from, as dir:file. The
# universal AGENTS.md is linked into every one of these, so every session, in
# every repo, loads it. Add a harness here when you start using one: a harness
# with no link loads no rules and says nothing about it.
RULE_HOMES=(
  "$HOME/.agents:AGENTS.md"
  "$HOME/.pi/agent:AGENTS.md"
  "$HOME/.omp/agent:AGENTS.md"
  "$HOME/.config/opencode:AGENTS.md"
)
# The rulebook rules: the harness lists each rule by name and reads the body on
# demand. Installed beside the global rules.
RULE_DIRS=("$HOME/.agents")

DRY=0
PROJECT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --project)
      shift
      PROJECT="${1:-}"
      if [ -z "$PROJECT" ]; then
        echo "--project needs a directory" >&2
        exit 2
      fi
      ;;
    -h | --help)
      sed -n '3,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "unknown option: $1  (try --help)" >&2
      exit 2
      ;;
  esac
  shift
done

run() {
  if [ "$DRY" -eq 1 ]; then
    echo "  would  $*"
  else
    "$@"
  fi
}

echo "workflow  $WF"
echo "skills    ${SKILL_DIRS[*]}"
echo

echo "tools"
if [ "$DRY" -eq 1 ]; then
  echo "  would  $WF/install.sh --dry-run"
else
  "$WF/install.sh"
fi

echo
echo "workflow skills"
shopt -s nullglob
count=0
for skill_path in "$WF"/skills/*/ "$WF"/skills/*/*/; do
  [ -f "${skill_path}SKILL.md" ] || continue
  name="$(basename "${skill_path%/}")"
  for dir in "${SKILL_DIRS[@]}"; do
    # Only install into agent dirs that already exist: creating them would
    # invent a config for an agent the user does not run.
    if [ -d "$dir" ]; then
      run ln -sfn "${skill_path%/}" "$dir/$name"
    fi
  done
  count=$((count + 1))
  echo "  ${name}"
done

if [ "$count" -eq 0 ]; then
  echo "  (no skills found — is this the workflow checkout?)" >&2
  exit 1
fi

# A renamed skill leaves its old symlink behind, pointing at a directory that no
# longer exists. Prune the ones this checkout owns — a dangling link loads as a
# broken skill and two generations of the same skill is exactly the drift the
# rename was for. Only links that point into $WF/skills are touched.
for dir in "${SKILL_DIRS[@]}"; do
  [ -d "$dir" ] || continue
  for link in "$dir"/*; do
    [ -L "$link" ] || continue
    target="$(readlink "$link")"
    case "$target" in
      "$WF"/skills/*) ;;
      *) continue ;;
    esac
    if [ ! -e "$link" ]; then
      if [ "$DRY" -eq 1 ]; then
        echo "  would  prune stale link $(basename "$link")"
      else
        rm -f "$link"
        echo "  pruned stale link $(basename "$link")"
      fi
    fi
  done
done

echo
echo "global rules"
for home in "${RULE_HOMES[@]}"; do
  dir="${home%:*}"
  file="${home##*:}"
  # Only install into an agent dir that already exists, and only where this
  # user can write: a root-owned ~/.agents needs one privileged run, and
  # failing here would abort the rest of setup for no reason.
  [ -d "$dir" ] || continue
  if [ ! -w "$dir" ]; then
    echo "  skip     $dir/$file — $dir is not writable; run once with sudo to link it" >&2
    continue
  fi
  run ln -sfn "$WF/AGENTS.md" "$dir/$file"
  [ "$DRY" -eq 1 ] || echo "  linked   $dir/$file"
done

echo
echo "principles"
for dir in "${RULE_DIRS[@]}"; do
  # Rulebook rules: the harness lists each rule by name and description in the
  # system prompt and reads the body on demand. Installed beside the global
  # rules, under the same writability rule.
  [ -d "$dir" ] || continue
  if [ ! -w "$dir" ]; then
    echo "  skip     $dir/rules — $dir is not writable; run once with sudo to link it" >&2
    continue
  fi
  if [ "$DRY" -eq 1 ]; then
    echo "  would  link $WF/rules/*.md -> $dir/rules/"
  else
    mkdir -p "$dir/rules"
    for rule in "$WF"/rules/*.md; do
      ln -sfn "$rule" "$dir/rules/$(basename "$rule")"
    done
    echo "  linked   $dir/rules/"
  fi
done

echo
echo "check"
if [ "$DRY" -eq 1 ]; then
  echo "  would  check that the global rules resolve, and gates and crap resolve"
else
  # A moved checkout leaves every global-rules link dangling, and a dangling
  # link loads as no rules at all. Fail here, not in a silent session.
  for home in "${RULE_HOMES[@]}"; do
    dir="${home%:*}"
    file="${home##*:}"
    [ -d "$dir" ] || continue
    if [ "$(readlink "$dir/$file" 2>/dev/null)" = "$WF/AGENTS.md" ]; then
      echo "  ok     $dir/$file"
    else
      echo "  MISSING  $dir/$file — that harness loads no global rules" >&2
      exit 1
    fi
  done
  for tool in gates crap; do
    if command -v "$tool" >/dev/null 2>&1; then
      echo "  ok     $tool -> $(command -v "$tool")"
    else
      echo "  MISSING  $tool — the skills cannot verify without it" >&2
      exit 1
    fi
  done
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) echo "  note   $HOME/.local/bin is not on your PATH in this shell" ;;
  esac
fi

# A project's stack: the kit's adapter, its config files, then this workflow's
# fuller stack on top.
if [ -n "$PROJECT" ]; then
  if [ ! -d "$PROJECT" ]; then
    echo
    echo "--project $PROJECT is not a directory" >&2
    exit 2
  fi
  echo
  echo "project   $PROJECT"
  if [ "$DRY" -eq 1 ]; then
    echo "  would  (cd $PROJECT && $WF/tools/gates --init --yes)"
    echo "  would  cp $WF/templates/gates.json $PROJECT/"
  else
    (cd "$PROJECT" && "$WF/tools/gates" --init --yes)
    if [ -f "$PROJECT/gates.json" ] && [ "$(cd "$PROJECT" && grep -c '"acceptance"' gates.json || true)" = "0" ]; then
      cp "$WF/templates/gates.json" "$PROJECT/gates.json"
      echo "  put    the workflow stack in place (acceptance, coverage, build, e2e)"
    fi
  fi
  # Session state is memory, not documentation: make the ignore rule true in the
  # project instead of relying on one machine's global gitignore.
  if [ -f "$PROJECT/.gitignore" ]; then
    if ! grep -qxF ".ai/" "$PROJECT/.gitignore"; then
      run sh -c "printf '.ai/\n' >> '$PROJECT/.gitignore'"
      [ "$DRY" -eq 1 ] || echo "  added  .ai/ to $PROJECT/.gitignore"
    fi
  else
    run sh -c "printf '.ai/\n' > '$PROJECT/.gitignore'"
    [ "$DRY" -eq 1 ] || echo "  wrote  $PROJECT/.gitignore"
  fi

  # The project's own AGENTS.md: only the facts the global rules do not carry.
  if [ -f "$PROJECT/AGENTS.md" ]; then
    echo "  keep   $PROJECT/AGENTS.md (already there)"
  else
    run cp "$WF/templates/project-agents.md" "$PROJECT/AGENTS.md"
    [ "$DRY" -eq 1 ] || echo "  wrote  $PROJECT/AGENTS.md — fill in the EDIT ME lines"
  fi
fi

echo
echo "next"
echo "  cd <project>"
echo "  gates --init                            # the stack and its config files"
echo "  cp $WF/templates/gates.json .           # optional: the fuller workflow stack"
echo "  gates --list                            # the stack, and anything missing"
echo "  edit AGENTS.md                          # the project's facts (the EDIT ME lines)"
