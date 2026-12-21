# Moves that compose methods

Read this at step 5 with the move chosen. The pre-step is in the skill's
step 5; the brakes are in `module-depth.md` and `information-hiding.md`.

*Sources: Refactoring ch. 6 (composing methods); PSD ch. 9.8 (splitting and joining).*

## Extract Method

**When.** A fragment needs a comment to explain it, or the method does several
jobs. The classic first move.

**Mechanics.**
1. Create a method named after the intention — what it does, never how.
2. Copy the fragment into it.
3. List the local-scope names it touches: locals and parameters.
4. A temp used only inside the fragment: declare it in the new method.
5. A local the fragment assigns: if there is one, make the fragment a query and
   assign its result at the call site. If there are two, or one is awkward, you
   cannot extract yet — apply `Split Temporary Variable` or `Replace Temp with
   Query` first.
6. Pass in the locals it reads.
7. Compile.
8. Replace the fragment with the call.
9. Delete temp declarations that are now unused.
10. Compile and test.

**Stop.** If the new name is longer than the code it replaced and says no more,
you have added an interface and hidden nothing. That is the shallow-method flag.
Use `Inline Method` on it instead.

## Inline Method

**When.** The body is as clear as the name. Or you inherited a pile of one-line
delegations and need to see which ones earn their keep.

**Mechanics.**
1. Check the method is not polymorphic. A subclass cannot override what is gone.
2. Find every call.
3. Replace each call with the body.
4. Compile and test.
5. Delete the definition.

## Replace Temp with Query

**When.** A temp holds an expression. Temps are local by nature, so they pull
code into one long method; a query is reachable from anywhere in the class.

**Mechanics.**
1. Find a temp assigned once.
2. Declare it `final` and compile. A second assignment is the signal to use
   `Split Temporary Variable` instead.
3. Extract the right-hand side into a private method. It must have no side
   effects; if it does, `Separate Query from Modifier` first.
4. Compile and test.
5. Replace each reference to the temp with a call. Compile and test after each.
6. Delete the declaration.

**Stop.** A loop that sums into a temp needs the loop copied into the query. That
is fine for a short loop, and it is where the performance objection appears. Take
it: measure later, and the profiler will point at the right loop.

## Split Temporary Variable

**When.** One temp is assigned twice for two different purposes. A variable with
two responsibilities confuses every reader.

**Mechanics.** Rename at the declaration and first assignment; declare the new
name `final`; change references up to the second assignment; declare the original
name at the second assignment; compile and test; repeat per assignment. Do not
split a collecting temp — the one with `+=`, string concatenation or `.add()`.

## Remove Assignments to Parameters

**When.** The body reassigns a parameter. The caller sees nothing, and the reader
now has to track two meanings for one name.

**Mechanics.** Create a temp from the parameter; replace every reference after the
assignment; change the assignment to target the temp; compile and test. Mark
parameters `final` where the language allows it.

## Replace Method with Method Object

**When.** A long method has locals tangled enough that `Extract Method` cannot
start. The heavy tool, and the honest answer to "too many temps to extract".

**Mechanics.**
1. New class named after the method.
2. One final field for the source object, one field per parameter and per temp.
3. Constructor takes the source object and the parameters.
4. One method named `compute`, holding the original body, with calls on the
   source object going through the field.
5. Compile.
6. The old method becomes `return new PriceCalculator(this, a, b).compute();`.
7. Now every temp is a field, so extraction needs no parameters.

## Substitute Algorithm

**When.** You know a clearer way to compute the same thing, or a library now does
it.

**Mechanics.** Prepare the replacement until it compiles; run the tests. If the
results differ, run both versions and compare their output per test case to find
where they diverge. Decompose the method first — a large algorithm is not
substitutable in one step.
