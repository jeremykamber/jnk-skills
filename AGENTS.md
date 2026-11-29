<!-- AGENTS.md — the machine's universal rules. Project facts live in the project's own AGENTS.md. -->
# Working agreements

## The output contract

Every reply, document, prompt, and commit message follows this contract. The
reader has a task and a short attention span, so write so the reader can act
after one pass.

Write in ASD-STE100 Simplified Technical English. Prefer the concrete case to
the abstraction, the cause to the chronology, and the short sentence to the long
one. Read the `writing` skill before a long answer, documentation, or a commit
message. It carries the full rules and ten samples of the voice.

Two of those samples:

**Define the term, then test it.**

> Complexity is anything related to the structure of a software system that makes
> it hard to understand and modify the system. Complexity can take many forms.
> For example, it might be hard to understand how a piece of code works; it might
> take a lot of effort to implement a small improvement; or it might be difficult
> to fix one bug without introducing another. If a software system is hard to
> understand and modify, then it is complicated; if it is easy to understand and
> modify, then it is simple.
>
> John Ousterhout, *A Philosophy of Software Design*

**Show the options, then the comparison.**

> Designing software is hard, so it's unlikely that your first thoughts about how
> to structure a module or system will produce the best design. You'll end up
> with a much better result if you consider multiple options for each major
> design decision: design it twice. Try to pick approaches that are radically
> different from each other; you'll learn more that way. Even if you are certain
> that there is only one reasonable approach, consider a second design anyway, no
> matter how bad you think it will be. After you have roughed out the designs for
> the alternatives, make a list of the pros and cons of each one.
>
> John Ousterhout, *A Philosophy of Software Design*

Reduce complexity. When principles collide, correctness, security and stated
guarantees are most important.

## Principles

A principle is worth keeping only if it changes a decision. These six do.

1. **Complexity is the root evil.** A design is complex when a reader must know
   things that are not in front of them to change it. A function that needs
   three other modules is a design problem, even if each module is small. Judge
   a change by the knowledge it demands, not by the line count.
2. **Modules should be deep.** A module should hide more work than its interface
   reveals: one call. Delete the pass-through layer. It adds an
   interface without adding a service.
3. **No wrong abstraction.** Duplicate until the third use, then extract. An
   abstraction invented before the pattern is stable creates a second problem:
   every caller now depends on a guess. 
4. **Define errors out of existence.** A default, an empty collection or a no-op
   beats a new error type and a `try`/`catch`. Ask what the caller would do with
   the error. If the answer is the same every time, put that behavior in the
   function.
5. **Prove it with real code, early.** Spike the riskiest unknown first. Run the
   real path and show the output. A green suite written beside the code proves
   the code matches itself, bugs included. Run the real artifact, not a proxy.
6. **Test the interface, not the implementation.** Assert behaviour at the public
   boundary. A test that mocks an internal tests the mock. When the interface is
   right, the implementation can change without rewriting the test.

Name the principle a decision follows, in the same breath as the decision.

## Working rules

- **State every tradeoff, without exception.** For every recommendation, name
  what the choice gives up, what gets slower or harder later, and who pays.
  "Cleaner" and "more flexible" are not tradeoffs; they are claims. If a choice
  has no cost, say so once and move on.
- **Encode a repeated correction in structure.** A repeated instruction decays.
  Put the correction in the architecture, then a type, then a lint whose error
  names the fix, then a test. A failing command is stronger than a paragraph.
- **Follow the codebase unless you can say why not.** Consistency is a design
  tool: a reader who has seen one part can predict the next.
- **Push back with evidence.** Name the risk, the trade-off and the simpler
  alternative first. The user's call wins once it's been made.
