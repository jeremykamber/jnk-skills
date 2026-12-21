# Big refactorings

Read this only when the work spans weeks and the team agrees on the direction.
These take weeks, not commits: nibble where the current change needs you, and do
not stop the project.

*Sources: Refactoring ch. 12 (big refactorings); PSD ch. 3 (strategic programming).*

## Tease Apart Inheritance

**When.** One hierarchy does two jobs. Signal: every class at one level has
subclasses whose names share a prefix (`TabularActiveDeal`, `TabularPassiveDeal`).

**Mechanics.** Name the two jobs. Decide which stays in the hierarchy. `Extract
Class` the other at the common superclass, and give each original subclass an
instance of the extracted class. `Move Method` and `Move Field` the second job's
behaviour into it. Delete the emptied subclasses. Then simplify each hierarchy
separately — often a variable replaces a whole level.

## Convert Procedural Design to Objects

**When.** Long procedural methods on a class with no data, plus dumb records with
only accessors.

**Mechanics.** Each record becomes a data object with accessors. All the
procedural code goes into one class (singleton or static methods). Break each long
procedure with `Extract Method`; `Move Method` each piece to the data object that
owns the data it touches. Finish when the procedural class is empty and can be
deleted.

## Separate Domain from Presentation

**When.** GUI classes hold business logic. Two-tier design.

**Mechanics.** A domain class per window, plus a row class per grid. For each
window field: UI-only stays; domain-only moves; both → `Duplicate Observed Data`.
`Extract Method` to separate presentation from logic, `Move Method` to the domain.
A good finish line: the window no longer imports the database library.

## Extract Hierarchy

**When.** One class does too much through flags and conditionals, and the
variations are static.

**Mechanics, unsure of the variations.** Identify one variation; subclass it;
`Replace Constructor with Factory Method` so the subclass is chosen at creation;
copy one conditional method down and simplify it, knowing what is true in that
subclass; repeat until the superclass can be abstract.

**Mechanics, variations clear.** A subclass per variation; factory returns the
right one; `Replace Conditional with Polymorphism` per method. If a variation can
change during the object's life, use the state pattern instead.
