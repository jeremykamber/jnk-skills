---
name: jnk-grill
description: Grill a decision as a design tree until every branch is closed. Use when a choice only the user can make is blocking the work, and a conversation will settle it faster than more code.
---

# Grill

> Ask every question the last answer unlocked.

Use this skill when a decision is genuinely the user's: a product trade-off, a
boundary, a cost they will pay. Not for a question the codebase can answer, and
not for a choice where either answer works.

**Read the `writing` and `explain` skills before the first round.** A question
the user has to decode is a wasted round. Plain words, one idea per sentence,
no term they have not met, and the reason behind each recommendation stated as
evidence they can check.

**Ask in the chat message, never through a question tool.** Do not call the
harness's interactive form: `ask`, `AskUserQuestion`, a prompt or elicitation
UI, or whatever the harness names it. That form caps the format, hides the
recommendation, and boxes the answer. Type the round. Wait for the reply.

## Steps

1. **Name the decision** in one sentence, and what turns on it. If it does not
   change what gets built, it is not a decision. Keep it the smallest decision
   that unblocks the work: anything larger is a design conversation.

2. **Draw the design tree.** Decisions are nodes. An edge means one answer
   changes how the child is asked. The **frontier** is every node whose
   prerequisites are settled: the questions that can be asked now without
   guessing.

3. **Settle the facts yourself.** Read the code, the config, the docs, run the
   command. Ask nothing you could look up. A slow fact goes to a subagent; keep
   asking the questions that do not depend on it.

4. **Ask one round: the whole frontier.** Number each question, give it a title,
   and put your recommended answer on its own line. Word every question so "yes"
   accepts the recommendation.

   ```
   ❓ **Q1: filter source** Status only, or status and date?
   ➡️ Status only. The store already keys on status; dates need a schema field.
   ```

   Two questions never share a round if one depends on the other. That one waits
   for the next round. A user who asks to answer one at a time gets one at a time.

5. **Recompute the frontier.** Each answer settles a node and exposes its
   children. Restate what is now settled, then ask the next round.

6. **Stop when the frontier is empty.** Write the decisions and their reasons
   into `.ai/threads/<slug>.md` under `## Decisions`, written the same way.
   Then ask the user to confirm the shared understanding, and wait.

## Rules

- Facts are yours. Decisions are the user's. Answering your own decision breaks
  this skill.
- A recommendation without its reason is homework. Name the fact that makes
  the recommended answer cheap.
- No cap on questions. If the session drags, the scope is too big: grill the
  pieces.
- Do not plan or write code before the user confirms the understanding.

## Output

The decision, the reason, the branches closed, and what the blocked skill
should do next.
