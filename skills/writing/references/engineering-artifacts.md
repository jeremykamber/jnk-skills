# Engineering artifacts: PRs, issues, commits, docs

Jeremy's engineering voice. It is the same voice as the rest of the skill, with
one addition: an engineering artifact explains the problem before it states the
change. Read this before writing a PR description, an issue, a commit message,
or a design note.

## The reasoning sequence

1. Current behavior.
2. Why it was reasonable at first.
3. Where it starts to break down.
4. The underlying reason.
5. The change or the recommendation.
6. The tradeoff, when there is one.

Do not jump to a solution without saying what the problem is. A reader who
disagrees with the change should be able to see which premise they disagree
with.

## Language

Simple, direct, concrete. Prefer the plain word.

| Prefer | Instead of |
| --- | --- |
| "temporary API failures" | "transient failures" |
| "the code that handles validation" | "the validation layer" |
| "where this logic is handled" | "which component owns this responsibility" |
| "complexity" | "overhead" |
| "the deadline decides the seats" | "the deadline is the one that decides the seats" |

Technical terms when they add precision. No jargon for jargon's sake. Do not
restate what is already clear: when a fact is unmistakably implied, the words
that repeat it are noise. Add a clarifying word back only when the sentence
reads as fuzzy without it, and then prefer a parenthetical.

## Decisions

When you explain a decision, give the reason it was chosen, the alternatives
when they are meaningful, and the tradeoff. Natural openings: "The main issue
is...", "The underlying problem is...", "I considered X, but...", "The tradeoff
here is...".

## Structure

- Headings for longer documents, bullets for concrete changes, numbered lists
  for sequences.
- Do not add a section because a template usually has one.
- One request, placed early. Do not restate it at the end.
- Do not restate a fact in its own section. When another part carries it, cut
  the section, not just the sentence.

## PR: Context, Changes, Tradeoffs

- **Context:** the current behavior, why it was reasonable, where it breaks
  down, what has to change.
- **Changes:** what the PR does and how it answers the problem.
- **Tradeoffs:** the alternatives considered and the downside that was accepted.

```markdown
# Add retry handling for failed background jobs

## Context

Right now, if a background job fails during execution, it gets marked as failed immediately.

This works fine for failures that are actually unrecoverable, but it also means temporary issues (like API failures or database connection issues) require manual intervention even though retrying later would likely resolve them.

The main issue is that we're treating all failures the same, even though some failures are expected to resolve themselves if we retry.

## Changes

This PR adds retry handling for background jobs by:

- tracking the number of attempts for each job
- retrying jobs that fail due to known retryable errors
- moving jobs to a permanent failed state after exceeding the retry limit

The retry behavior is handled in the worker rather than individual jobs so that jobs don't need to implement their own retry logic.

## Tradeoffs

I considered adding retry handling directly inside each job implementation, but that would require every new job to correctly handle retries itself.

Keeping this behavior centralized makes retries more consistent across jobs, but it does mean the worker needs more awareness of which errors are safe to retry.

For now, we're using an explicit allowlist of retryable errors rather than retrying everything.
```

A second example, where the change separates two responsibilities:

```markdown
# Separate authentication checks from user session handling

## Context

Right now, session validation and user lookup happen together in the same flow.

This worked fine when authentication was only used by API requests, but it becomes harder to reuse once other parts of the system (like background jobs or internal tools) need similar behavior.

The main issue is that we're mixing two different concerns: checking whether a session is valid, and retrieving the user associated with that session.

## Changes

This PR separates session validation from user lookup by:

- moving session validation into its own function
- keeping user retrieval as a separate step
- updating API handlers to use the new flow

The behavior is mostly unchanged, but the different responsibilities are now easier to reason about independently.

## Tradeoffs

I considered keeping this combined since most callers currently need both pieces of information.

The downside is that future callers would need to go through the same path even if they only need one part of the logic.
```

## Issue: Behavior, Problem, Questions

Lead with the current behavior, say why it is a problem, and list what has to be
figured out. Do not prescribe a solution before the problem is settled.

```markdown
# Background jobs can fail permanently after temporary failures

## Context

Right now, when a background job fails during execution, it immediately moves into a failed state.

This works for cases where the job cannot succeed without manual changes, but it creates problems when the failure is caused by something temporary (like an unavailable API or a short database outage).

The main thing to figure out is how we distinguish between failures that require attention and failures that should be retried automatically.

## Possible direction

One possible approach is adding retry handling before marking jobs as failed.

The main question is where that behavior should be handled:
- inside individual jobs
- or in the code responsible for running jobs

The second option seems simpler because new jobs would automatically get the same behavior, but we should make sure individual jobs still have enough control when needed.
```

An issue that ends in open questions instead of a direction:

```markdown
# Make API errors more consistent across endpoints

## Context

Different API endpoints currently return slightly different error formats for similar failures.

This makes it harder for clients to handle errors consistently and means adding new endpoints requires remembering the existing conventions manually.

The underlying issue is that error formatting is currently handled independently by each endpoint.

## Questions

A few possible approaches:

- introduce a shared error format
- centralize error handling
- document the expected behavior and keep endpoint-level control

The right approach depends on whether we want consistency enforced by code or just by convention.
```

## Commit: What and why

Keep it short. A commit answers what changed and why. It is not a small PR
description.

```text
feat(auth): add session expiration checks

Prevent expired sessions from being treated as valid.

Previously, sessions remained usable after their expiration time, which made it difficult to enforce consistent authentication behavior.
```

```text
fix(api): handle missing users during lookup

Return a not-found response when an API request references a user that no longer exists.

This can happen when related data is removed after a client has already stored the user ID.
```

```text
refactor(config): move parsing logic into config service

Move configuration parsing out of individual callers so they only need to work with validated config values.

This keeps parsing behavior consistent and avoids duplicating validation logic.
```

## Documentation: What, How, When, Limitations

Explain a concept by breaking it down. A list of APIs with no reasoning is not
documentation. `explanatory-writing.md` has the rules for a document a reader
learns a system from.
