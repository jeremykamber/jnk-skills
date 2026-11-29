# Moves that change generalisation

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `together-or-apart.md`.

*Sources: Refactoring ch. 11 (dealing with generalisation); PSD ch. 19.1 (inheritance), ch. 9.7 (undo, general against special).*

## Pull Up Field / Pull Up Method

**When.** Subclasses duplicate a field or a method body.

**Mechanics, field.** Check both uses match; rename to one name; compile; create
the field in the superclass; delete the subclass fields; compile and test.

**Mechanics, method.** Verify the bodies match; align signatures; create the
method in the superclass, adjusting calls to features that are not there yet by
declaring them abstract; delete one subclass method; compile and test; repeat.

## Pull Up Constructor Body

**When.** Subclass constructors share a prefix.

**Mechanics.** Define a superclass constructor; move the common prefix; call
`super(...)` first in each subclass. Common code that must run after the subclass
sets its own fields: `Extract Method` then `Pull Up Method`, and call the
initializer at the end of each constructor.

## Push Down Method / Push Down Field

**When.** A member is used by only some subclasses. Often follows `Extract
Subclass`.

**Mechanics.** Declare it in every subclass; remove from the superclass; compile
and test; then remove it from the subclasses that do not use it. If callers must
reach it, their variable types change to the subclass, and the compiler finds them.

## Extract Subclass

**When.** Some instances use features the others do not, usually signalled by a
type code or by a field that is only sometimes valid.

**Mechanics.** New subclass; constructors that call `super`; a factory method when
the subclass should stay hidden; replace the constructor calls that need it; push
down the methods, then the fields; replace the type-code field with polymorphic
constant methods (`isLabor()` returning `true`/`false`); run `Replace Conditional
with Polymorphism` on the users.

## Extract Superclass

**When.** Two classes share fields, methods or intent.

**Mechanics.** Blank abstract superclass; the originals extend it; pull up fields;
pull up methods; pull up constructor body; compile and test per pull. Rename one
of a pair of same-purpose methods so both share a signature, then declare it
abstract if the bodies differ. Then change clients that use only the common
interface to the superclass type.

**Choice against `Extract Class`:** heritage when the two share interface as well
as behaviour; delegation when they only share implementation.

## Extract Interface

**When.** Several clients use one subset of a class, or two classes share part of
an interface.

**Mechanics.** Empty interface; declare the common operations; the classes
implement it; change the client declarations to the interface type. Communication
first, decoupling second: the gain is real when more classes can implement it.

## Collapse Hierarchy

**When.** A superclass and subclass no longer differ.

**Mechanics.** Choose the class to delete; pull up or push down every member;
compile and test per move; change references to the surviving class; delete the
empty one.

## Form Template Method

**When.** Two subclass methods run the same steps in the same order, and the steps
differ.

**Mechanics.** Decompose both so each step is either identical or wholly
different. Pull up the identical steps. Rename the different ones to one signature
per step — same name, different bodies — and compile and test per rename. Pull up
one of the original methods, declaring the varying steps abstract; compile; delete
the other original; compile and test.

## Replace Inheritance with Delegation

**When.** A subclass uses only part of the superclass interface, or inherits data
it does not want. A stack that extends vector is the classic.

**Mechanics.** Field for the superclass, initialised to `this`; change each
subclass method to use the field; compile and test per method; remove the
`extends` and assign a new instance; add a delegating method for each superclass
method a client uses. Compile to find the ones you forgot.

## Replace Delegation with Inheritance

**When.** You write delegating methods for the entire interface of the delegate.

**Mechanics.** Make the delegating class a subclass; compile (fix clashes with
`Rename Method`); set the delegate field to `this`; remove the simple delegations;
compile and test; replace other uses with calls on `self`; delete the field.

**Stop.** Not when the delegate is shared and mutable: inheritance loses the
sharing, and sharing is the one thing delegation cannot give back.
