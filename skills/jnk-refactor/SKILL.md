---
name: jnk-refactor
description: Restructure working code without changing its behaviour, judged by Fowler's Refactoring and Ousterhout's A Philosophy of Software Design.
disable-model-invocation: true
---

# Refactor

> Behaviour frozen. One hat at a time. Depth on the ledger.

## The stance

Six laws. Each has a chapter behind it, and each one decides a move.

1. **Complexity is anything that makes the system hard to understand and change.**
   It shows as change amplification, cognitive load and unknown unknowns. Its
   causes are dependencies and obscurity, and it arrives one small compromise at
   a time. Tolerance is zero (PSD ch. 2, 3).
2. **A module earns its place by being deep.** The cost is the interface; the
   benefit is the functionality behind it. A move that hides more knowledge
   behind a simpler interface is right. A rename that leaves a caller knowing
   the same amount is churn (PSD ch. 4, 8).
3. **One hat at a time.** A change adds behaviour or it moves structure, never
   both. Beck's two hats: while refactoring you add no function; while adding
   function you restructure nothing (Refactoring ch. 2).
4. **Small steps, tested after each.** A step you cannot undo in a minute is too
   big. The rhythm is test, small change, test (Refactoring ch. 1, 15).
5. **Design it twice before you move.** Two whole shapes, compared, and one
   rejected in writing. The first idea is not the design (PSD ch. 11).
6. **Strategic, not tactical.** When the change lands, the system has the
   structure it would have had if you had designed it with this change in mind
   (PSD ch. 3; Refactoring ch. 2).

State the law you follow in the same breath as the move. `jnk-commit` reads it.

## Gate: is this a refactor?

Three conditions must hold. If one fails, this is the wrong skill.

- **The behaviour is frozen and provable.** Tests cover what you will move, and
  they pass now. Untestable behaviour stays where it is.
- **A change follows.** Name the feature, the bug or the reader this serves. The
  work is not tidying on spec.
- **The move is cheaper than the rewrite.** Code that works refactors. Code that
  does not work cannot, because you cannot tell a new bug from an old one.

Adds behaviour? `jnk-oneshot` or `jnk-implement`. Broken? `jnk-debug`. The other
cases are in `references/triage.md`.

## Steps

1. **Freeze the behaviour.** The existing tests are the contract. Where they miss
   what you will move, write that test now and watch it go green. Make the suite
   say OK by itself; a test you read by eye is not a test. Run it before each
   move, not after the batch.
   Done when every behaviour you intend to move is covered by a test that passes
   before the first edit.

2. **Triage: pick the target and the order.** Read `references/triage.md`. The
   short form: the code you are about to change, the code every change passes
   through, the code that just produced a bug. Complexity weighs by the time spent
   in it, so a finding on a cold path is a squawk, not the job. Apply the rule of
   three. Rank by what unblocks, and stop at the module boundary where you can.
   Done when you can name the change this refactor serves, the traffic through
   the area, and the boundary you stop at.

3. **Name what you saw.** Run `depth report <area>`, then
   `depth --changed --base <ref> --json`. Read the target files yourself for what
   no tool decides. Then route each finding to one reference and read only the
   rows that fired.

   | What you see — either book's name for it | Read |
   | --- | --- |
   | Interface costs as much as the body: one-line wrappers, thin accessors, a class per noun, pass-through methods, a lazy class | `references/module-depth.md` |
   | One decision written twice: duplicated code, a leaked literal or field list, stages split by run order, two files that always change together | `references/information-hiding.md` |
   | The wrong things sit together: long method, large class, data clumps, feature envy, conjoined methods, one special use inside a general mechanism | `references/together-or-apart.md` |
   | Exceptions shape the design: error codes, null returns, guard chains, switch on a type code, configuration knobs | `references/errors-and-special-cases.md` |
   | The reader must work: vague or swapped names, comments that restate the line, a comment doing a method's job | `references/names-and-comments.md` |
   | The reader can guess wrong: inconsistency, magic numbers, arrays used as records, primitives carrying a concept, a surprising declaration | `references/obviousness.md` |
   | Speed is the stated goal | `references/performance.md` |
   | The symptom is clear but the move is not | `references/smell-map.md` |

   `depth --explain <flag>` prints the repair menu for the nine decidable flags.
   Each reference ends with the point where its idea is taken too far; read that
   before you move.
   Done when every finding is acted on, answered, or squawked, with its reason.

4. **Design it twice.** Read `references/design.md`. Two candidate shapes for
   the finding that matters most: the interface, who calls it, what each one
   hides. Judge with one question — which leaves a caller knowing less? Write the
   loser down with the reason it lost. A class or method interface comment you
   cannot keep short and complete is the wrong design, found before the code was
   written.
   Done when both sketches exist and the rejected one has its reason.

5. **Move by name.** Each move is a named refactoring, and the name makes the
   commit reviewable. The pre-step, for every move:

   1. Find references. Search, then delete or rename the old form and let the
      compiler list the stragglers. Reflection and dynamic dispatch escape both
      nets, so test harder there.
   2. Change one thing.
   3. Compile.
   4. Test.
   5. Commit.

   Keep the old method as a delegate until every caller has moved, then delete
   it. The compiler finds what you missed.

   | The move you need | Read |
   | --- | --- |
   | A different shape inside one method: a fragment, a temp, a tangle of locals | `references/moves-composing.md` |
   | Behaviour or state in the wrong class | `references/moves-objects.md` |
   | Data of the wrong type or shape: primitives, arrays, type codes, collections | `references/moves-data.md` |
   | A conditional that repeats, nests, or selects by type | `references/moves-conditionals.md` |
   | A signature that asks for too much, or for too little | `references/moves-calls.md` |
   | A hierarchy that duplicates, or inheritance that wants to be delegation | `references/moves-generalisation.md` |
   | Weeks of work across a hierarchy or a layer | `references/moves-big.md` |

   Bad: rename, extract, move and change the sort order in one commit.

   Good: `refactor(store): extract matchesDone and matchesText` — behaviour
   unchanged, the gate green, one idea to review.
   Done when every checkpoint passed and no commit holds two hats.

6. **Stop, revert, or squawk.** Stop when you cannot prove the step safe. Revert
   to the last green commit and replay in smaller steps; replaying costs minutes
   and debugging forward costs hours. Anything you found but will not fix becomes
   a `[squawk]` line in the thread file, with the trigger that pays it.
   Done when the change is finished or reverted, and every squawk is written.

7. **Score it.** Baseline first, so the change can be judged:

   ```sh
   git worktree add /tmp/base <ref>
   (cd /tmp/base && depth --update-baseline --baseline /tmp/base.json)
   depth --changed --base <ref> --baseline /tmp/base.json --json
   ```

   `paid` is debt retired; `new` is debt added. Report both. A refactor that adds
   as much as it removes did not pay. Fix or answer each new finding; an
   unanswered one is a decision to keep it.
   Done when the ledger is written and every finding you left is named on
   purpose.

## Output

The moves, each named, with the flag it answered and the law it followed; the
ledger (paid and new); the behaviour evidence, with the command that proved it;
the squawks; which references you read and which did not fire; what you left
alone on purpose.

## Next

`jnk-commit`. Recommend and stop.
