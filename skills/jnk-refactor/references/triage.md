# Triage: what to move, and what not to touch

Read this at step 2, before you pick a target. The `moves-*.md` references say
how to move; this says where the move pays.

*Sources: Refactoring ch. 2 (when to refactor, when not to, debt), ch. 3 (the
smells), ch. 15 (stop, backtrack, nibble); PSD ch. 2–3 (weighted complexity,
strategic programming, the 10–20% investment).*

## Where the payoff is

Complexity in a system is not the sum of its parts. It is each part weighted by
the fraction of developer time spent in it:

> C = Σ c_p · t_p

A tangle nobody opens costs almost nothing. Complexity isolated where it is never
seen is nearly as good as complexity deleted. So rank targets by traffic, not by
ugliness:

1. **The code this change must touch.** Fowler's rule: when the existing
   structure does not fit the feature you are adding, refactor to fit it, then
   add it. You are in the file anyway, and the tests are already written.
2. **The code every change passes through.** The core type, the dispatcher, the
   shared helper. Weighted by time, this is where the second hour of work pays
   the most.
3. **The code that just produced a bug.** A bug report is evidence that the code
   was not clear enough to show its own defect. Refactor before the fix, with a
   test that reproduces.
4. **The code a reviewer could not follow without asking the author.** That
   question is a measurement, not an opinion.

Not on the list: everything `depth` reports. A finding on a cold path is a note
in the ledger, not the job. Say why you left it.

## The rule of three

The first time you do something, do it. The second time you wince at the
duplication and do it again. The third time, you refactor. Don Roberts' rule, and
it is the brake on both premature abstraction and endless repetition.

It applies to behaviour, not to interfaces. A new module's interface should be
somewhat general-purpose from the start — general enough for plausible siblings,
not tied to one caller. The duplication you tolerate is in the bodies, not in the
signatures.

## Rank by what it unblocks

Order the candidate moves by these four questions, in this order:

1. **Does it unblock the change in hand?** A move that makes the next commit
   smaller and simpler wins over a move that is merely correct.
2. **How many call sites learn less?** This is the depth test, counted. One
   module behind twenty callers beats one module behind one.
3. **How far does it reach?** A move inside a module is cheap and reversible. A
   move across a package boundary is not. A published interface is a decision,
   not a cleanup.
4. **Can it be done in one commit with the tests green at both ends?** If not,
   it is two moves, and the first one is the target.

When a finding is hard to place, `smell-map.md` names both books' detectors, what
each one means, and the move that answers it.

## When not to refactor

Six cases end the work before it starts:

- **The code does not work.** You cannot refactor what you cannot verify. Fix it
  or debug it first.
- **The tests cannot be trusted.** Freeze the behaviour first. Without that, a
  refactor and a bug are indistinguishable.
- **A deadline lands before the benefit.** Do the minimum, record the debt, and
  pay it in the next change through the area.
- **A rewrite is cheaper.** Rare, and Fowler offers no clean rule. The clear
  signal is that the code does not work, or that no stable behaviour exists to
  preserve.
- **The interface is published and you cannot migrate callers.** Keep the old
  form as a delegate, deprecate it, and move callers one at a time. Or do not
  publish it in the first place.
- **Someone else is editing the same files.** A refactor that lands on a conflict
  costs more than it saves. Wait, or coordinate.

At the level of a single move, four cases repeat:

- **You cannot say what a caller learns.** Then it is churn, not depth.
- **The move changes behaviour.** It is a change, and it belongs in `jnk-oneshot`
  with its own test.
- **The move changes persisted data.** Behaviour moves freely; a field needs a
  migration plan, and that plan is a design decision.
- **You are close to a deadline.** Ship the change, record the debt, and pay it in
  the next change through this area.

## Debt

Unfinished refactoring is debt, in Ward Cunningham's metaphor. The interest is the
extra cost of the next change through that code. Some debt is useful: it buys a
release, and most companies need some to function. The failure is not borrowing;
it is letting the interest compound until every change pays it.

Manage it the way you manage a ledger:

- Every deferred move is recorded with the reason and the trigger that pays it
  ("next change to the parser").
- A move you make is paid, and the ledger says so at step 7.
- Nothing is paid speculatively. A refactor without a following change is tidying
  on spec, and it competes with work that ships.

## The strategic budget

Spend 10–20% of the work on design. That is small enough not to move a schedule
and large enough to compound. It is not a phase: it is the refactor before each
feature, the test before each fix, and the tidy step before the commit. A team
that schedules "two weeks of cleanup next quarter" does neither.

The tactical exception is real and narrow: a deadline, a one-off script, code that
will be deleted. Say which one applies. A tactical choice you did not name becomes
a strategic accident.
