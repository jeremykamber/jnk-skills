# Design: choosing the shape

Read this at step 4, before the first move. Two shapes, one question, and a
written reason for the loser.

*Sources: PSD ch. 11 (design it twice), ch. 15 (comments as a design tool);
Refactoring ch. 2 (refactoring and design), ch. 15 (stop when unsure).*

## Design it twice

The first idea is not the design, however good you are. Sketch two shapes that
differ in a way that matters, then choose.

For each candidate, write four lines:

- the interface — what a caller sees;
- one real call site, written out;
- what it hides — the knowledge that stops at the interface;
- what it costs — names to learn, layers to cross.

Then judge, in this order:

1. **Which leaves the caller knowing less?** This is the whole test. A shape that
   makes the caller know the format, the order, or the retry policy has pushed
   complexity up.
2. **Which is more general without being vaguer?** `insert(position, text)` serves
   a keystroke, a paste and a script. `backspace(cursor)` serves one key.
3. **Which is simpler to read?** Fewer methods, shorter names, no option every
   caller passes the same value to.
4. **Which is more efficient, if either?** Last, and with a reason. A hash table
   over an ordered map is 5–10x and equally simple, so take it.

Write the loser down with the reason. A rejected sketch spares the next reader the
same comparison, and it is the record that the first idea was not the design.

The time box is an hour for a class, a day for a subsystem. Against the days of
implementation behind it, that is cheap. Run the same exercise again at the
implementation level — a linked list of lines, a block array, a gap buffer — with
a different goal: simplicity and speed instead of ease of use.

**Combine.** The best shape is often neither sketch: it takes the interface of one
and the representation of the other. When neither is good, the weaknesses you
wrote down are the specification for a third.

## The comment is the measurement

Write the interface comment before the body. A comment that must run long, or must
describe the implementation to be complete, marks a wrong interface. The probe
costs a paragraph and finds a bad shape before any code exists.

The same test applies to a variable. If naming it is hard, it carries more than
one meaning; split it. If describing it completely is hard, the concept is not
clear.

## Where the judgement lives

Four design questions belong to the references, not here. Name the one that
applies and read it:

- Does this module hide enough for its interface? `module-depth.md`.
- Does each decision live in one module? `information-hiding.md`.
- Should this be general or special, one or two? `information-hiding.md`.
- Does each layer offer a different abstraction, and can complexity move down?
  `module-depth.md`.

## Where the two books disagree

Both positions are load-bearing, and a reader will find them in conflict. Read the
resolution before quoting either.

**Method length.** Fowler decomposes aggressively: a method that needs a comment
wants to be a method, and the test is the semantic distance between name and body,
not the line count. Ousterhout warns that splitting creates interfaces and
separates code that belongs together; a long method with a simple signature is
deep.

They measure the same thing. Extract when the name carries knowledge the body does
not, so a caller can stop reading. Inline when the body is as clear as the name.
`Extract Method` and `Inline Method` are one tool in two directions, and the
shallow-method flag brakes the first. Neither endorses line count as a rule.

**Duplication against generality.** Fowler duplicates until the third use.
Ousterhout wants a general interface from the start, because a special-purpose
interface leaks the caller's world.

Both hold if you split the sentence: duplicate the *behaviour*, generalise the
*interface*. Three copies of a body are fine until the third; an interface tied to
one caller is not.

**Upfront design.** Fowler says a reasonable first solution is enough, because
refactoring makes the later change cheap; the question to ask of a flexible design
is "how hard would it be to refactor the simple design into it?" Ousterhout says
design it twice, because the first idea is not the design.

Both hold in sequence: two sketches, one implementation, then refactor as the code
teaches you the rest. Two sketches is not upfront design of the whole system; it is
an hour before a week.

**Speculative flexibility.** Where the books agree and teams still fail: do not
build the hook for the change nobody asked for. If the design refactors into the
flexible version easily, build the simple version and wait for evidence. If it does
not, that difficulty is the argument for the investment, and the only one.

## Design for reading

Code is read far more than it is written, so the reader's cost is the real cost.
`obviousness.md` and `names-and-comments.md` carry the detail. The four that decide
a shape:

- Make the invariant true by construction, so no caller checks it.
- Prefer the specific type to the generic container; `getKey()` says nothing.
- Keep one decision in one place, including its documentation.
- Write the comment for what the code cannot say: units, ranges, ownership,
  preconditions, the reason for the odd-looking line.

## When the design cannot be refactored into place

Some decisions resist: a published wire format, a persisted schema, a security
boundary retrofitted late, a concurrency model chosen after the fact.

Before committing to a shape, ask how hard the refactor out of it would be. If the
answer is easy, take the simplest shape. If it is hard, that is the decision that
earns the second sketch, the design doc and the second opinion — not the naming of
a variable.
