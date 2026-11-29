# Explanatory writing: design docs and technical documents

The other two references describe writing a person acts on. This one describes
writing a person learns from: a design doc, an ADR, a spec, a README that
explains a system, a handover note.

The failure mode is different. A message fails by saying too much. An
explanatory document fails by saying too little and leaving the reader to
reconstruct the reasoning.

Call the failure **telegraphic abstraction**: short, abstract sentences, heavy
on nouns, light on the words that show how one idea relates to the next. It is
easy to scan and expensive to understand. The reader ends up supplying the
missing explanation.

## The test

After reading one section, the reader should be able to say how the system
works, not just what words the document uses.

Ask of each paragraph:

- Could a reader who never saw the conversation restate the mechanism?
- Does every specialist term have one defined meaning before its second use?
- Does each sentence say how it relates to the one before it?

If the answer is no, the paragraph is a summary of something the reader does
not yet know. Explain it first. Summarise it after.

## Why the usual rules backfire here

The habits in `voice-and-syntax.md` and the word caps in `SKILL.md` are for
writing a reader acts on. Applied to explanation, they produce:

| Rule, misapplied | Damage in a design doc |
| --- | --- |
| One idea per line | Each idea stands alone; relations between ideas vanish |
| Delete what the reader can recover | Nothing is recoverable; the reader lacks the context |
| State the action, then stop | Conclusions arrive with no premises |
| Cut every word that can go | Connectives go first, then the mechanism |
| Vary the sentence length | Short punchy claims where a joined argument belongs |
| No subordinate clauses | Cause, condition, and contrast are all left implicit |

Compression is a reward for shared context. The reader of a design doc does not
have the context yet.

## Seven repairs

### 1. Replace the mechanism's name with the mechanism

**Tell.** A noun or metaphor stands in for an operation: "the role is a lens",
"the removal is the design", "the ledger is the source of truth".

**Do.** Say what happens, to what, in what order. Keep the short line only after
the mechanism is explained, as a summary.

**Pair.**
- Compressed: "The role is a lens. The verdict is fixed."
- Explained: "Each persona gets a role that changes which parts of the artifact
  it examines closely. The role does not change the decision: every persona
  chooses from the same four verdicts."

### 2. Define a term once, then hold it still

**Tell.** claim, finding, observation, verdict, frame, plan, gate, anchor,
split, artifact, grounding. Each is a familiar word with a private meaning. The
document assumes the distinction is known.

**Do.** Give the glossary before the argument, or define each term in the
sentence that introduces it. Say what separates two near-synonyms.

**Pair.**
- Compressed: "Claim ledger and derived report."
- Defined: "A *claim* is one assertion a persona makes, with the quotation that
  supports it. The *ledger* is the stored list of all claims from all personas.
  A *finding* is a group of claims that make the same point, with a count of the
  personas on each side."

### 3. Expand a noun phrase back into the process it names

**Tell.** Labels used as if they were steps: "support gate, cluster, counts,
citations, splits".

**Do.** Write the procedure in run order. Condition, action, result.

**Pair.**
- Compressed: "Extract claims, run the support gate, cluster, count in code,
  write from a plan, validate."
- Expanded: "First, extract each persona's claims and check that a quotation
  supports each claim. Claims that fail this check are dropped. Group the
  surviving claims that make the same point. Code, not the model, counts the
  personas for and against each group. The model then writes the report from
  those groups and their counts."

### 4. Join sentences with the relation they already have

**Tell.** Parataxis: independent sentences set side by side with no marker. The
reader has to decide whether the second explains, contrasts, follows from, or
merely accompanies the first.

**Do.** Use *because*, *so*, *therefore*, *however*, *before*, *after*, *which
means*, *as a result*. These words are not filler; they are the edges of the
argument.

**Pair.**
- Compressed: "The ledger is the source of truth. The model reads the ledger,
  not the raw monologues."
- Joined: "The model reads the ledger rather than the raw monologues, because
  the ledger already holds the verified claims and their counts. The counts in
  the report therefore come from the ledger and cannot drift from it."

### 5. Say what the thing is before you say what it is not

**Tell.** Antithesis as the main device: "Lens, not answer", "Fixed, not
generated", "Plan, not transcripts", "It can word a finding. It cannot set a
count." The reader builds a model from negatives.

**Do.** Give the positive mechanism first, then the contrast that bounds it. One
antithesis per section is enough.

**Pair.**
- Compressed: "Roles. Lens, not answer."
- Explained: "A role changes the perspective a persona evaluates from. The same
  persona with a different role reaches a different reading of the same
  artifact, but it still returns one of four verdicts. The role shapes the
  reasoning; the verdict stays comparable across personas."

### 6. Separate the conclusion from the explanation

**Tell.** A memorable line carries a whole argument: "A test that cannot fail
proves nothing". The line is excellent as a reminder and useless as a first
explanation.

**Do.** Explain the mechanism, then end the section with the short line. The
short line now compresses something the reader already holds.

**Pair.**
- Conclusion only: "A test that cannot fail proves nothing."
- Explanation, then conclusion: "A test that passes whether or not the code is
  correct gives no evidence. Check that the test fails when the behaviour is
  removed. Only then does a pass mean anything. A test that cannot fail proves
  nothing."

### 7. Keep one level of abstraction per section

**Tell.** The paragraph moves from business problem to research method to
TypeScript interface to roadmap. Each transition costs the reader a rebuild of
context.

**Do.** Order the document by level: problem, then mechanism, then interface,
then operations. Name the level in the heading. When you must jump levels, say
why in one sentence.

**Pair.**
- Jump: "Personas disagree because they evaluate from different roles. `Role`
  is a string union. The report misstates the split."
- Ordered: "A persona's role changes how it reads the artifact, so two personas
  can reach different verdicts on the same evidence. The system records that
  difference as a split. Section 3 shows how the split is stored; Section 4
  shows how the report states it."

## Shape of a design doc

1. **Problem.** What goes wrong today, with one concrete example.
2. **Mechanism.** How the system works, in run order, with terms defined.
3. **Interfaces.** The data structures and calls, after the mechanism.
4. **Trade-offs.** What the design gives up, and the alternative rejected.
5. **Verification.** How a reader confirms the design works.
6. **Rollout.** Stages, if the reader must act on them.

Each section starts with one sentence that says what the section establishes.
That sentence is the only place where compression is free.

## Check before sending a design doc

1. Does every specialist term get a definition before its second use?
2. Does the document name the process behind each noun phrase?
3. Is any paragraph a list of sentences with no joining words?
4. Is any short sentence carrying an argument not yet made?
5. Could a reader who missed the conversation restate the mechanism from the
   text alone?
6. Does the document stay on one level of abstraction per section?

If a paragraph fails two or more, rewrite it. Do not lengthen every sentence;
add the missing relations and the missing definitions.
