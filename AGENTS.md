<!-- AGENTS.md — the machine's universal rules. Project facts live in the project's own AGENTS.md. -->
# Working agreements

These rules apply across all projects. Project-specific facts, commands, and conventions belong in the project's own `AGENTS.md`.

## Communication

Write clearly, in the active voice. Use short sentences, concrete words, and effective examples. Use very simple terminology that anyone could understand, and define any advanced technical terms or slang when you use them.

## Engineering principles

1. **Complexity is the root evil.** Minimize the knowledge required to understand, change, and maintain the system. Judge designs by how much they force someone to know, not by how many lines of code they contain.
2. **Build deep modules.** Hide substantial implementation behind simple interfaces. Remove layers that only pass calls through without adding value.
3. **Delay abstractions.** Prefer duplication over premature generalization. Extract an abstraction when a stable pattern emerges. Don't make callers depend on assumptions about future requirements.
4. **Eliminate unnecessary errors.** Prefer sensible defaults, empty collections, and no-ops when they produce correct behavior. Handle predictable cases inside the function. Never hide meaningful failures.
5. **Establish real-world verification before implementing.** Define the intended end state with the user before writing code (use the skill `jnk-grill-end-state`). Build, extend, or reuse a verification harness that exercises the real product as closely as possible (use the `jnk-verify-app` skill). Then implement, run the actual flow with realistic data, inspect the results, test edge cases, and iterate until it works. Examples:
  - Frontend: Use a real browser. Exercise user flows, load realistic data, inspect screenshots, and iterate on the actual rendering.
  - Backend: Exercise the real backend through a client or harness. Trace data, transformations, side effects, and integrations.
  - Full-stack: Test the complete user journey across the system.

  Unit tests are useful, but passing unit tests does not prove the product works.
6. **Test public interfaces.** Test behavior through the boundaries that real callers use. Avoid tests coupled to internal implementation details. Use unit tests for isolated logic and integration tests for interactions between components.

## Working rules

- **Follow the codebase.** Reuse its conventions, architecture, and existing infrastructure unless there is a concrete reason to change them.
- **Understand before changing.** Trace existing behavior (through logging or tracing the data/calls via a debugger) and identify the actual source of the problem before modifying code.
- **Fix problems at their source.** When a mistake repeats, look for a structural fix instead of adding another instruction.
- **Explain important tradeoffs.** State the meaningful costs and benefits of significant decisions. Push back with evidence, then respect the user's decision.
