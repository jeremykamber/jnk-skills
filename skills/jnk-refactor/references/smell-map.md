# The smell map

Read this at step 3 when a detector fires, or when you need the move that answers
a symptom. Two books, one defect, two names: the left column is what you see, the
right column is the move that pays. The routing table in the skill's step 3 sends
you to the reference that judges; this sends you to the move that fixes.

*Sources: Refactoring ch. 3 (the 22 smells); PSD ch. 4–18 (the 14 red flags).*

Use the left column when you read code; the right column when a tool or a reviewer
names the defect.

| Detector | Book | Cause | Answer |
| --- | --- | --- | --- |
| Duplicated code | Fowler | one decision, two copies | `Extract Method`, `Pull Up Method`, `Form Template Method`, `Substitute Algorithm` |
| Information leakage / repetition | PSD | one decision, two modules | merge, or extract the knowledge into one class |
| Long method | Fowler | several jobs, one signature | `Extract Method`, `Replace Temp with Query` |
| Conjoined methods | PSD | a split that did not finish | join them, or finish the split |
| Large class | Fowler | too many responsibilities | `Extract Class`, `Extract Subclass`, `Extract Interface` |
| Classitis / shallow module | PSD | interfaces cost more than they hide | `Inline Class`, `Inline Method`, `Remove Middle Man` |
| Lazy class | Fowler | the interface outlived the job | `Inline Class`, `Collapse Hierarchy` |
| Long parameter list | Fowler | caller knows too much | `Introduce Parameter Object`, `Preserve Whole Object`, `Replace Parameter with Method` |
| Overexposure / pass-through variable | PSD | rare data on the common path | defaults, context object, split the interface |
| Data clumps | Fowler | one value group travels | `Extract Class`, `Introduce Parameter Object` |
| Primitive obsession | Fowler + PSD | no type holds the concept | `Replace Data Value with Object`, `Replace Array with Object` |
| Divergent change | Fowler | one class, many reasons to change | `Extract Class` |
| Shotgun surgery | Fowler | one change, many classes | `Move Method`, `Move Field`, `Inline Class` |
| Feature envy | Fowler | behaviour away from its data | `Move Method` |
| Inappropriate intimacy | Fowler | two classes in each other's state | `Move Method`, `Extract Class`, `Hide Delegate` |
| Message chains | Fowler | client coupled to a navigation | `Hide Delegate`, `Extract Method` then `Move Method` |
| Middle man | Fowler + PSD | delegation with nothing behind it | `Remove Middle Man`, `Inline Method` |
| Switch statements | Fowler | type code selecting behaviour | `Replace Conditional with Polymorphism` |
| Parallel inheritance hierarchies | Fowler | shotgun surgery in a hierarchy | `Move Method`, `Move Field` |
| Speculative generality | Fowler | hooks nobody asked for | `Collapse Hierarchy`, `Inline Class`, `Remove Parameter` |
| Temporary field | Fowler | field valid only sometimes | `Extract Class`, `Introduce Null Object` |
| Refused bequest | Fowler | wrong parent | `Push Down Method`, `Replace Inheritance with Delegation` |
| Alternative classes, different interfaces | Fowler | consistency broken | `Rename Method`, `Extract Superclass` |
| Incomplete library class | Fowler | you cannot edit it | `Introduce Foreign Method`, `Introduce Local Extension` |
| Data class | Fowler + PSD | state with no behaviour, exposed | `Encapsulate Field`, `Move Method`, `Remove Setting Method` |
| Comment as deodorant | Fowler | code needs explaining | `Extract Method`, `Rename Method`, `Introduce Assertion` |
| Comment repeats code | PSD | comment at the code's level | delete it, or rename the thing |
| Hard to describe | PSD | interface has no short complete comment | redesign the interface |
| Hard to pick a name | PSD | the concept has no clean design | split the variable, or the class |
| Vague name | PSD | too broad to be precise | `Rename Method`, rename the field |
| Temporal decomposition | PSD | structure follows run order | merge the steps that share knowledge |
| Special-general mixture | PSD | one use lives in the mechanism | move the special case up a layer |
| Nonobvious code | PSD | missing information for the reader | rename, comment, or simplify |
| Dead code | both | nothing uses it | delete it |

Four of these are not smells at all but the absence of one: the `depth` probes
for `comment-repeats-code`, `implementation-narrative-comment`, `needless-export`
and `forwarded-parameter` report text that should not be there. Delete or rename;
they need no design.
