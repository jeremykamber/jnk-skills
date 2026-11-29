# Moves that simplify method calls

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `module-depth.md` and `information-hiding.md`.

*Sources: Refactoring ch. 10 (making method calls simpler); PSD ch. 6 (general-purpose interfaces), ch. 7.5 (pass-through variables).*

## Rename Method

**When.** The name does not reveal the purpose. Take the comment you would write
and make it the name.

**Mechanics.** Check super- and subclasses for implementations and rename each.
Declare the new method, copy the body; compile; make the old one delegate; compile
and test; point callers at the new name; delete the old one, or deprecate it if it
is published.

## Add Parameter / Remove Parameter

**Mechanics.** Same shape as a rename: new signature, copy the body, old delegates,
compile and test, move callers, delete the old. Add and remove in batches when the
callers are few and typed.

**Before you add one,** check the alternatives: can an existing parameter answer
the question? Should the behaviour live on the object that holds the information?
Is this a data clump that wants `Introduce Parameter Object`?

## Separate Query from Modifier

**When.** A method returns a value and changes state. The two are then impossible
to reason about separately.

**Mechanics.** Create a query returning the same value with no side effects;
replace every `return X` in the original with `return query()`; compile and test;
at each call site, call the modifier first and then the query; make the modifier
`void`; rename it to name the effect.

**In a concurrent system,** keep a third synchronized method that calls both. The
split still pays; the atomic pair is the API.

## Parameterize Method

**When.** Several methods differ only in a value baked into the body: `tenPercentRaise`,
`fivePercentRaise`.

**Mechanics.** Create the parameterized method; compile; replace one old method
with a call; test; repeat. The less obvious version: three charging rules that
differ by range become `usageInRange(start, end)` called three times.

## Replace Parameter with Explicit Methods

**When.** A parameter selects between bodies, and the values do not change. Gives
compile-time checking and a clearer interface. `switch.setOn(true)` is not
`switch.beOn()`.

**Mechanics.** An explicit method per value; each leg of the conditional calls the
new method; compile and test per leg; move callers; delete the conditional method.

## Preserve Whole Object

**When.** A caller unpacks several values from one object and passes them
separately. Any new value the callee needs changes every call site.

**Mechanics.** Add the whole object as a parameter; compile and test; replace one
parameter's references with calls on the whole object; delete that parameter;
compile and test; repeat. Then delete the caller's extraction code. Look at
`Move Method` instead when the callee uses most of the object.

**Stop.** Passing the whole object creates a dependency from callee to caller's
world. If the callee should not know that world, pass the value.

## Replace Parameter with Method

**When.** The caller computes a value the callee could ask for itself.

**Mechanics.** Extract the computation into a method if it is not one; replace the
parameter's references in the body with the method; remove the parameter.

## Introduce Parameter Object

**When.** The same three or four values travel together through several
signatures: a date range, a start/end pair, an x/y pair.

**Mechanics.** New immutable class; add it as a parameter, passing `null` at the
call sites; compile; remove one old parameter under it, using the object; compile
and test; repeat per parameter. Then `Move Method` the behaviour that manipulates
the group into the object — that is where the real gain is.

## Remove Setting Method

**When.** A field is set at creation and never changed. A setter promises change.

**Mechanics.** Verify only the constructor (or something it calls) uses the setter;
set the field directly; make it `final`; compile; delete the setter. A subclass
setting a private superclass field needs a superclass constructor or a
well-named `initializeX` method.

## Hide Method

**When.** No other class calls it. Check at every cleanup, especially after
removing a caller, and especially for getters and setters.

## Replace Constructor with Factory Method

**When.** Creation must return a subclass, reuse an instance, or do more than
build one object.

**Mechanics.** Factory method calling the constructor; replace calls with the
factory; compile and test per replacement; make the constructor private.

**Stop.** A factory that switches on a string loses compile-time checking, and it
exposes subclass names to callers. Use explicit factory methods when the set of
subclasses is small and stable.

## Encapsulate Downcast

**When.** A method returns `Object` or a broad type, so every caller casts.

**Mechanics.** Move the cast inside the method and return the specific type. The
signature change is source compatible for callers, since a subtype fits.

## Replace Error Code with Exception

**When.** A special return value means failure, and callers check it unevenly.

**Mechanics.** Decide checked or unchecked. If the caller must check the
condition before calling, the error is a bug and the exception is unchecked. If
the callee must check, declare a checked exception. Change the callers, then the
signature. With many callers: new method throwing, old method delegating, migrate
callers one at a time, delete the old, rename the new.

**Stop.** Before you add the exception, check whether the error can be defined out
of existence (`errors-and-special-cases.md`). An exception is an interface cost
paid by every caller.

## Replace Exception with Test

**When.** The code catches an exception the caller could have avoided with one
test. Exceptions are for exceptional conditions, not for control flow.

**Mechanics.** Put the test in front and copy the catch body into the `if` leg;
assert in the catch so it fires if the test was wrong; compile and test; delete the
`try`/`catch`; consolidate the duplicated conditional fragments.
