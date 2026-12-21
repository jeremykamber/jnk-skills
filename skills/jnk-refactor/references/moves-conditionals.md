# Moves that simplify conditionals

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `errors-and-special-cases.md`.

*Sources: Refactoring ch. 9 (simplifying conditional expressions); PSD ch. 10 (define errors out of existence).*

## Decompose Conditional

**When.** A complex `if` hides both what is being tested and why.

**Mechanics.** Extract the condition, the then-part and the else-part into methods
named after intention. Compile and test after each extraction. Nested conditions:
try `Replace Nested Conditional with Guard Clauses` first.

## Consolidate Conditional Expression

**When.** Several tests produce the same result. Join them with `||` or `&&`, then
extract the condition into a named method. Check for side effects first; with side
effects the join changes behaviour.

## Consolidate Duplicate Conditional Fragments

**When.** The same statement sits in every leg. Move it before or after the
conditional. If it is in the middle, see whether the code either side changes
anything that lets you move it out. More than one statement: extract it first.

## Remove Control Flag

**When.** A boolean variable steers a loop. The flag is the code saying it has one
exit, and it costs every reader a variable to track.

**Mechanics.** Find the value that breaks out. Replace its assignments with
`break`/`continue`, or extract the loop into a method and use `return`. Compile and
test per replacement. If the flag also carries a result, extract the search into a
method that returns the result.

## Replace Nested Conditional with Guard Clauses

**When.** One path is normal and the others are special, but the nesting gives
them equal weight.

**Mechanics.** For each special case, put a guard at the top that returns or
throws. Compile and test per guard. Often easier by reversing the condition:
`if (!(a && b)) return;` becomes `if (!a || !b) return;`. If every guard returns
the same value, consolidate them. Delete the temp that only existed to be
returned.

## Replace Conditional with Polymorphism

**When.** A conditional selects behaviour by type, and the same switch appears in
more than one place, or will grow.

**Mechanics.**
1. Build the hierarchy first: `Replace Type Code with Subclasses`, or
   `Replace Type Code with State/Strategy` when the code can change.
2. If the conditional is part of a larger method, `Extract Method` it.
3. `Move Method` it to the top of the hierarchy. Pass in what it needs.
4. Pick one subclass. Override the method, copy that leg, adjust. Compile and test.
   Put a deliberate throw in the copied leg to prove the override runs.
5. Delete the leg. Repeat per leg.
6. Make the superclass method abstract.

**Stop.** One switch, in one method, over cases that do not change, is cheaper as
a switch. Polymorphism pays when the set of cases changes or the switch repeats.

## Introduce Null Object

**When.** The same `null` test appears at many call sites, each with the same
fallback.

**Mechanics.** Subclass the source as the null version, with `isNull()` true (and
false on the real class). Return the null object wherever `null` was returned.
Replace `x == null` with `x.isNull()` at every site; compile and test. Then, for
each `if (isNull) A else B`, override the operation in the null class with `A` and
delete the branch. Repeat. The null object often returns another null object.

**Stop.** When most callers want the same answer, the move pays. When they want
different answers, they keep the test, and the null class has bought nothing.

## Introduce Assertion

**When.** A section assumes something — one of two fields is set, a list is
sorted — and only the comment says so.

**Mechanics.** State the assumption in an assertion that throws an unchecked
error. Fix the code first; an assertion is not a substitute for handling. If the
code works with the assertion removed, remove it: a check nobody needs is
duplicate logic.
