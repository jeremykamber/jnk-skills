---
name: jnk-oneshot
description: Make a small, well-understood change end to end in one pass, without the design skill. Use when the behaviour and the approach are both clear. Writes the end-to-end check first, freezes it, then implements against it. Escalates to jnk-design the moment the behaviour or the approach stops being clear.
disable-model-invocation: true
---

# One shot

> Small change, proved end to end, one pass.

## Escalate instead

Stop and recommend `jnk-design` when you hit any of these:

- a decision the repo does not answer;
- behaviour nobody has specified;
- an architectural change;
- a slice resting on an assumption you cannot check;
- a change the real check cannot reach.

Escalating costs one skill run; guessing costs a rewrite.

## Steps

1. **Restate** — what changes, what must not, the main risk. Read
   `.ai/threads/*.md` first when one covers this area: the previous session wrote
   down what it learned, and re-deriving it is the most expensive way to spend a
   context. Then the code under change, its tests and one caller. If that read
   turns up a real unknown, escalate.

2. **Write the check first** — the check is how this change gets called done, so
   it exists before the code and it drives the change the way a user or a caller
   will: the real entry point, real arguments, realistic data, and the end state
   read back (an exit code, a rendered line, a row, a file, a response body).
   Match the proof to the change (`rule://prove-it-works`): a CLI runs the
   command with real arguments; a route gets a real request; a UI walks the flow
   in a browser (`jnk-verify-app`); a parser replays saved input; a storage
   change reads the written value back. Use the project's runner and fixtures;
   where none exists, write one script that runs the flow and exits non-zero on
   failure. Not a unit test against an internal function, and never an assertion
   on a mock.

   Cover the whole use case and its edges before you stop: the empty input, the
   missing file, the value that is already there or already gone, the bad value,
   the boundary. Watch it fail against the current code, for the reason the
   change fixes. A check that cannot fail is not proof.

3. **Freeze the check** — from here to the end of the skill it is read-only.
   Commit it on its own and record what it was:

   ```sh
   git add <check files> && git commit -m "test: <slug> check"
   git rev-parse HEAD:<check file> >> .ai/threads/<slug>.md
   ```

   An expectation that turns out wrong, or a case you missed, is information:
   say what it got wrong and escalate. Editing the check to pass proves nothing,
   and the recorded commit is what catches it — `git diff <sha> -- <check file>`
   must be empty when you report.

4. **Implement** — the check fixes the behaviour; the shape is yours. One
   vertical change, or two or three that each work end to end. Write it for a
   reader who gets one pass: deep modules that hide the work behind a small
   interface, one function with one job. Reading input, deciding what it means
   and rendering the answer are three functions, not a helper with three phases;
   a body whose middle needs a comment to explain is two functions. A branch
   chain that picks a command, a state or a format is a table and a one-line
   lookup, not a longer `if`. Prefer the simplest shape that passes the check;
   delete what the change retires. Keep the feature and the tidy in separate
   commits, with the check green before the tidy and after it. Extract at the
   third use, not the first; when the tidy needs a behaviour change, it is a
   second slice. The next checkpoint inherits whatever you leave, and the
   function that already does everything is the one that rots.

5. **Iterate against the frozen check** — run it, read the failure, change the
   code, run it again, until it passes. Then confirm the freeze (`git diff <sha>
   -- <check file>` prints nothing) and show the real run:

   Bad: "Tests pass, so the CLI works."

   Good: "`./csvq people.csv name,city` prints `name,city` then `Ada,London`
   and `Grace,New York`; a missing file exits 1 with a message on stderr."

6. **Checkpoint, scoped** — the check plus the tests for the files you touched
   and the files that import them: one test file, `gates --changed` where the
   stack supports it, `mutate-changed --files <path>` when mutation is on. The
   whole suite, the whole tree and `mutate-changed --full` are the audit's job
   (`jnk-verify`, or a release), not a checkpoint's. Measured: an unscoped `npx
   vitest run` on a 108-file repository cost **11 of the 15 minutes** a
   checkpoint took, for the same verdict as the one file that covered the
   change.

   A project with no stack is run by its own test command, scoped the same way.
   Stand a stack up only with the user's say-so (`gates --init --yes`).

7. **Review** — for a substantial or risky change, run the two seats in
   `jnk-implement/references/review-panel.md` over the diff, and answer every
   finding: fixed, or why it is wrong.

8. **Record** — read the `writing` skill first. Durable facts go to `docs/`;
   anything deferred goes in a `[squawk]` line in `.ai/threads/<slug>.md`.

9. **Commit** — a checkpoint now, then `jnk-commit` to shape the history.

## Output

What changed / the frozen check and its run / the checkpoint and its result /
squawks / the blast-radius fact and how far you proved it.

## Next

`jnk-verify` when the change is risky, `jnk-commit` when it is ordinary.
Recommend and stop.
