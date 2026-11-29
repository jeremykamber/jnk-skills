# Moves that move features between objects

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `module-depth.md` and `information-hiding.md`.

*Sources: Refactoring ch. 7 (moving features between objects); PSD ch. 4.6, 7.1, 9 (classitis, pass-through, split or join).*

## Move Method

**When.** A method uses more of another class than its own. The first question of
object design, and the one you will get wrong first, so plan to move it again.

**Mechanics.**
1. Examine the features the method uses on the source class. Move the ones only
   this method uses; consider moving a clutch of methods together.
2. Check sub- and superclasses for other declarations. Polymorphism may block the
   move.
3. Declare the method on the target, possibly under a better name.
4. Copy the body and make it fit. A feature of the source becomes: a parameter, a
   call through a source reference, or a moved field.
5. Compile the target.
6. Decide how the source reaches the target: an existing field, a new method, or
   a new field (sometimes temporary).
7. Turn the source method into a delegation.
8. Compile and test.
9. Keep the delegation or remove it and redirect the callers. Removing it and
   letting the compiler complain is the safe way to find them all.

## Move Field

**When.** More methods on another class use the field than the class that owns
it.

**Mechanics.** Encapsulate the field if it is public; create it plus accessors on
the target; compile; establish how the source reaches the target; delete the
source field so the compiler finds every use; replace reads with the getter and
writes with the setter; compile and test.

## Extract Class

**When.** One class does two jobs. Signals: a subset of fields and methods that
travel together, a subset that changes together, prefixes and suffixes that group,
a field that only some instances use.

**Mechanics.**
1. Decide the split. Ask what becomes nonsense if a field is removed.
2. Create the class. Rename the old one if its name no longer fits.
3. Link old to new. Do not add the back link until something needs it.
4. `Move Field` for each field. Compile and test after each.
5. `Move Method` for each method, lowest-level first. Compile and test after each.
6. Reduce both interfaces. Drop a back link that is no longer needed.
7. Decide whether the new class is exposed, and whether it is a value or a
   reference.

## Inline Class

**When.** A class no longer pays its way: it was emptied by earlier moves, or only
tests use it.

**Mechanics.** Declare the source's public protocol on the absorbing class,
delegating; change all references; make the source private and rename it so the
compiler catches stragglers; compile and test; `Move Method` and `Move Field`
until nothing is left; delete it.

## Hide Delegate

**When.** A client calls a method on a friend of its friend, so the client knows
the navigation. Classic `a.getB().getC()` coupling.

**Mechanics.** For each delegate method the client uses, add a delegating method
on the server; point the client at it; compile and test per method; when no client
touches the delegate, remove the accessor that exposed it.

## Remove Middle Man

**When.** The hiding went too far: the server is mostly delegation, and every new
feature costs a new pass-through method.

**Mechanics.** Add an accessor for the delegate; for each client use, delete the
server method and call the delegate directly; compile and test per method. Keep
the delegations that earn their place.

## Introduce Foreign Method / Local Extension

**When.** A library class needs one method you cannot add. One or two methods: a
foreign method in the client, with the library instance as the first parameter,
commented `foreign method; should be in <class>`. More than two: a local extension
— a subclass or wrapper with converting constructors and the extra methods.

**Stop.** A wrapper cannot override `equals` symmetrically without breaking the
system's assumptions. Prefer the subclass, and add methods rather than override.
