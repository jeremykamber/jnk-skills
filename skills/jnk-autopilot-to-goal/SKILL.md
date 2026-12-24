---
name: jnk-autopilot-to-goal
description: "Run one task to a checkable finish without stopping: a stated predicate, an isolated worktree, pre-answered permissions, one decision row per iteration, and a morning audit. Use when you are stepping away and want the work driven to done, not watched."
disable-model-invocation: true
---

# Autopilot to a goal

> A loop you do not trust just produces unchecked work faster.

## Purpose

Drive one task to a finish you can check, without sitting there. This is the
rung above the beats: instead of a gate between every step, the run states a
predicate up front and iterates against it until the predicate passes.
Everything here exists so the work is safe to leave and cheap to audit after. It
is the trust ladder's top step, and it is only as good as the verification and
the environment under it.

One task, one predicate. A queue of independent changes, or a standing multi-day
program, is a different tool, not this one.

## Earn the trust before the loop

A loop you do not trust produces unchecked work faster, and the mess compounds
every iteration. All four must hold before you leave it alone. If any fails, the
run is watched, not left.

- You have done the task by hand once, or watched an agent do it, so you know
  what good looks like.
- The agent has the tools and signals you would use yourself: the project's
  verification harness (`jnk-verify-app`), the profiler, the logs.
- Every stage proves its work and can stop the line.
- You have read a few transcripts and turned the repeated failures into tools,
  skills, checks, or gates (`jnk-correct`).

## The contract

Write these five lines before the first iteration, and show them.

- **Goal.** What the run is doing, in one sentence.
- **Done means.** A predicate that can pass or fail: `gates` green, zero old
  callers, every parser fixture passes, pixel-diff zero, the original repro no
  longer reproduces. A duration is not a predicate. "Work on this for four
  hours" gives the loop nothing to check.
- **Isolation.** A fresh worktree off the base ref (see `/skill:jnk-worktree`),
  never the tree you are working in.
- **Permissions.** What it may do without asking (commit to its own branch,
  update a ticket). What it must never do, whatever happens: force-push a shared
  branch, deploy, delete data, merge, message a customer. Those are the one-way
  doors, and they are listed explicitly.
- **Escape hatch.** If it is truly stuck after a few hours, stop and write up
  why. Eight hours of creative goal reinterpretation is worse than an honest
  dead end.

## The loop

Each iteration does one thing:

1. Check the predicate.
2. Make the smallest change the evidence justifies.
3. Verify it on the real artifact, not a self-report.
4. Keep and commit it if the predicate moved, revert it if it did not.
5. Write one row in the thread's `## Decisions`: what changed, whether the
   predicate moved.

- A change that "might help" is reverted, not left to ride.
- A plateau is a pivot, not a stop. Change the approach, keep the predicate.
- Never relax the predicate to declare victory. A predicate that quietly loosened
  proves nothing.
- Mid-run discoveries are the run's to handle. A broken skill, a flaky verifier,
  a related bug: fix it in its own commit and return to the predicate.

## The morning audit

Read the trail top to bottom, then the rows with weak evidence. You are auditing
decisions, not re-reading the night: the checks claimed without proof, the
choices that look risky in hindsight. Revert or amend what fails, and turn a
repeated miss into a check (`jnk-correct`).

## When not to run it

- **The domain is not verifiable.** If the agent cannot check its own work, the
  loop only makes unchecked work faster. Keep your hands on it.
- **The task is mostly one-way doors.** A change that cannot be walked back is
  never left to the loop; list it in the permissions as never.
- **The environment is unfinished.** No gate stack, no harness, no way to run the
  app: stand those up first. The loop is the last thing built, not the first.

## Do not

- Start the loop before all four trust checks pass.
- Give it a duration instead of a predicate.
- Let it work in your tree, or on a shared branch.
- Let a "might help" change ride.
- Let it merge, deploy, or push over a shared branch, whatever the contract says
  about the rest.
- Accept the run without reading the trail.
- Point this at a queue or a multi-day program. One task, one predicate.

## Output

The contract (goal, predicate, isolation, permissions, escape) / The iterations:
what advanced and what was discarded / The final predicate state / The trail path
and the weak rows

## Handoff

A run that passes its predicate lands like any other change: `/skill:jnk-commit`
if the loop did not already commit, then `/skill:jnk-verify` for the independent
pass, with the trail as its evidence. A run that hit its escape hatch ends with
the write-up and the trail, not a green claim. Do not start the next beat; the
user invokes it.
