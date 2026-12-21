# Moves that organise data

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `information-hiding.md` and `obviousness.md`.

*Sources: Refactoring ch. 8 (organising data); PSD ch. 5 (information hiding), ch. 9.5 (cursor and selection).*

## Self Encapsulate Field

**When.** You access your own field directly and want a subclass to compute it, or
you are about to move the field. Gives you a seam.

**Mechanics.** Add getter and setter; replace internal references; make the field
private; compile and test. In a constructor, set the field directly if the setter
has side effects.

## Encapsulate Field

**When.** A public field. Every external write is a dependency the class cannot
see.

**Mechanics.** Add getter and setter; replace each external reference; compile and
test per client; make the field private. Then look for behaviour that should move
to the newly encapsulated class — a getter/setter pair alone is a data class.

## Encapsulate Collection

**When.** A getter returns the collection itself. The caller can then change the
owner's state without the owner knowing, and the representation is public.

**Mechanics.** Add `add` and `remove`; initialise the field to an empty
collection; compile. Convert the setter into `initialize` (assert the collection
is empty, then add) or delete it and let clients add one at a time. Point every
modifying caller at `add`/`remove`; compile and test per caller. Return a read-only
view (or a copy in older runtimes). Then move the loops that use the getter into
the owning class (`Extract Method`, `Move Method`).

## Replace Data Value with Object

**When.** A primitive starts to need behaviour: formatting, comparison, units,
validation. A phone number, a money amount, a date range.

**Mechanics.** New class with a final field, a getter and a constructor; compile;
change the field's type; the old getter delegates to the new one; the constructor
builds the new object; compile and test; rename getters to say what they return.
Then `Change Value to Reference` if the object must be shared.

## Replace Array with Object

**When.** Positional meaning: `row[0]` is the name, `row[1]` is wins. Nobody
remembers that, and nothing checks it.

**Mechanics.** New class holding the array as a public field (temporarily); point
all users at it; add named accessors one at a time and move callers over; make the
array private; replace each element with a field; delete the array.

## Replace Magic Number with Symbolic Constant

**When.** A literal carries meaning. Declare a constant named after the meaning;
find every occurrence; check each one really means that; replace; compile. If it
is a type code, reach for the type-code refactorings instead. If it is an array
length, use `length`.

## Replace Type Code with Class / Subclasses / State-Strategy

**When.** A number or string stands for a kind.
- **Class:** the code carries no behaviour, and you want the compiler to check it.
- **Subclasses:** the code selects behaviour and never changes during the object's
  life. This is the scaffolding for `Replace Conditional with Polymorphism`.
- **State/Strategy:** the code selects behaviour and *can* change, or the class is
  already subclassed. One object per code, held in a field.

**Mechanics, the shared spine.** Self-encapsulate the code. Create the new class
or hierarchy. Delegate the getter to it. Convert the setter into a factory or a
switch that picks the right instance — the one switch statement you are allowed to
keep. Compile and test. Then push the code constants to the new class, point the
conditionals at it, and run `Replace Conditional with Polymorphism`.

**Stop.** `Replace Type Code with Class` only fits a code with no behaviour. A
`switch` on a class cannot compile in Java, and a half-converted code is worse
than either end.

## Replace Subclass with Fields

**When.** Subclasses differ only in constant methods — `return true`, `return 'M'`.
The hierarchy is carrying data.

**Mechanics.** Factory methods per subclass; replace subclass references with the
superclass; declare final fields; protected superclass constructor; implement the
constant methods in the superclass; inline each subclass constructor; delete the
subclass. Compile and test per step.
