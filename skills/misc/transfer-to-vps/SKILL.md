---
name: transfer-to-vps
description: "Move the running Pi session from this machine to a Herdr session on the VPS: copy the project, its .git and the Pi transcript, then fork the transcript into a new remote Pi agent. Use when the user says transfer to VPS, move this session to the VPS, continue this work on the server, or hand the session off to the remote machine."
disable-model-invocation: true
---

# Transfer to VPS

One-way handoff: the work leaves this machine and continues on the VPS. The
local session stays readable; it does not stay live.

Read `writing` if you draft a long summary for the user. Keep the report short.

## What moves

| Item | From | To |
| --- | --- | --- |
| Project tree | repo root of `$PWD` | same path under `$HOME` on the VPS |
| `.git` | repo root, when it is a directory | copied as is |
| Uncommitted work | working tree | the same files, not the same commits |
| Transcript | `$PI_SESSION_FILE` | `~/.pi/agent/sessions/--<remote path>--/` |
| Live agent | this pane | new Herdr workspace on the VPS |

The transcript is loaded with `pi --fork`. Fork keeps the whole conversation
and starts a new session id in the new directory. Pi refuses `--session` when
the stored working directory does not exist, so `--fork` is the way across
machines.

## Steps

1. **Check the ground.** All three must hold, else stop and say which failed.

   ```bash
   test "${HERDR_ENV:-}" = 1 && echo pane-ok
   test -n "${PI_SESSION_FILE:-}" && echo session-ok
   ssh -o BatchMode=yes -o ConnectTimeout=10 vps true && echo ssh-ok
   herdr machine list | grep -q $'\tvps\t' && echo machine-ok
   ```

2. **Run the transfer script.** It does the mechanical work and prints the
   facts you need next.

   ```bash
   bash "$HOME/.pi/agent/skills/transfer-to-vps/scripts/transfer.sh" --machine vps
   ```

   It refuses if it would overwrite a remote directory that is not a previous
   transfer. Add `--force` only when the user says the remote copy is
   disposable.

3. **Choose the first prompt.** Read the tail of the local transcript. Decide
   with this table.

   | Last exchange | Prompt intent |
   | --- | --- |
   | a task or question is still open | continue the work |
   | the agent already reported the task done | restate state; change nothing |

   The remote prompt must ask for one verification pass, because a copy can
   succeed and still be incomplete. Append these instructions:

   > Verify before you act: confirm the project files and `.git` are
   > present, run `git status`, and confirm you can see this conversation's
   > history. The working directory recorded in the transcript is the path on
   > the old machine; the real one here is <REMOTE_ROOT>.
   > Report what you see. Then either continue the work from the last open
   > step, or, if the task was already finished, restate the state — what
   > changed, what is verified, what is still owed — and change nothing.

4. **Start the remote agent and prompt it.** Use the `PANE` and `SESSION`
   values from step 2.

   ```bash
   herdr --machine vps agent start <AGENT> --kind pi --pane <PANE> \
     -- --fork <SESSION>
   herdr --machine vps agent prompt <PANE> "<prompt>" --wait --timeout 600000
   herdr --machine vps agent read <PANE> --source recent-unwrapped --lines 80
   ```

   `agent start` blocks until Herdr sees Pi ready. If it returns
   `agent_not_ready`, read the pane before you send anything.

5. **Report and offer the close.** State the remote path, the workspace, the
   agent name, and the remote agent's verification result. Then ask one
   question: close this tab? Do not close it on your own initiative.

6. **Close only on an explicit yes.**

   ```bash
   herdr tab close "$HERDR_TAB_ID"
   ```

   This kills the local session. Say so before you run it.

## Failure modes and their cost

- **Two live copies diverge.** After the handoff, edits on this machine are not
  on the VPS. Treat the local session as read-only until its tab is closed.
- **Pi versions differ.** The VPS ran 1.5.2 while this machine ran 1.7.0 and
  the fork still read the transcript. A fork failure after a major format
  change means: check `pi --version` on both hosts, run `pi update` on the VPS,
  retry.
- **Linked worktrees flatten.** If `.git` is a file, the script copies the tree
  without git history and makes a fresh commit on the VPS. Branch graph and
  stashes stay behind.
- **Excluded directories stay behind.** `node_modules`, `.venv`, build output
  and caches are not copied. The remote agent must install dependencies before
  it can run tests. The prompt tells it to verify; expect that install step.
- **`--delete` is not used.** Remote-only files survive the copy. That is safe
  for the VPS, and it means a stale file can persist. Compare with
  `rsync --dry-run` when the user doubts the copy.
