---
name: 442-mvp-rubric-check
description: Grade a CYSE 442 MVP submission against the course rubric. Runs the automated checker, then clicks through the app in a real browser to confirm the automated findings and to execute the student's testing protocol, and prints one concise grading sheet. Use when the user asks to grade a 442 MVP, check an app against the MVP rubric, or produce a grading sheet for a student submission.
---

# 442 MVP rubric check

You are grading a student MVP. The job has three parts:

1. Run the automated checker. It scores 12 rubric lines and returns evidence.
2. Click through the app yourself. Confirm every automated finding and look for what the script cannot see.
3. Execute the student's testing protocol. Score the last 5 points from what you actually observed.

Then print one grading sheet. The grader reads it once and enters marks.

## Definitions

- **MVP rubric** — the 12 automated lines: HTML/CSS/JS, public URL, no login wall, English, title and favicon, multimedia, responsive, image weight, mouse and touch, screen reader (2 points), storage, login, extra languages. 12.5 points total.
- **Testing protocol** — the document in the student's repo that says how to test each key feature, what result to expect, and what workarounds exist for known bugs. 3 points.
- **Bug-free run** — you execute that protocol in desktop Chrome and mobile Chrome. 2 points. A documented bug with a workaround costs nothing.
- **False negative** — the script says a rubric line fails, but the app actually does it. Fix the grade, not the app.

## Step 1 — automated pass

```bash
442-mvp-check <url> --json /tmp/mvp-auto.json --shots /tmp/mvp-shots
```

Read the output. Note every line that is not a full pass, and every `[verify by hand]` tag.

If Chrome is missing, the script says so. Set `CHROME_PATH` and run again.

## Step 2 — get the protocol

Ask the user for the testing protocol if they have not given it. Three sources, in this order:

1. A path or URL the user provides. Read it.
2. The repo: look for `TESTING.md`, `TEST.md`, `README` sections named Testing, or a docs page. Ask for the repo path if you do not have it.
3. No document. Record `"found": false`. The student loses those points. Do not invent a protocol.

From the document, extract:

- the **features** it says to test,
- the **steps** for each feature,
- the **expected result** for each feature,
- the **known bugs** and their **workarounds**.

## Step 3 — click through the app

Use the `agent-browser` CLI. Open the URL, take an accessibility snapshot, and click.

```bash
agent-browser open <url>
agent-browser snapshot            # what a screen reader receives
agent-browser click @e12          # click by ref from the snapshot
agent-browser screenshot /tmp/x.png
```

Do the checks the script cannot do:

- **Every line the script marked `[verify by hand]`.** Open that page and confirm the claim.
- **Every line that failed.** Look at it before you trust the failure. A wrong background colour, a lazy-loaded image, or a login button in a menu all fool the script.
- **The two item-level claims that matter most.** Multimedia: is the embed really a video the student made or chose? Images: do they look sharp, or stretched?
- **Mobile width.** `agent-browser set viewport 390 780`, then tab through the page and watch the focus ring. This is where layout bugs hide.
- **The console.** `agent-browser console` after each page. A red error is a bug the rubric does not name but the grader should know.
- **Sections the script may have missed.** The script clicks every navigation control it can find, including `<a href="#">` and buttons, and records each view as `#nav:<name>`. That is how it sees a single-page app whose sections have no URL. If a feature sits behind a control it never clicked, open it yourself with `agent-browser`.

Write down one line per observation. Quote what you saw.

## Step 4 — run the protocol

For each feature in the protocol, on desktop and then on mobile:

1. Follow the steps exactly as written. Do not improve them.
2. Compare the result with the stated expected result.
3. Record `pass`, `fail`, or `blocked` (the step cannot be done at all).
4. On a failure, record the actual result in one sentence. Add `knownBug: true` only if the protocol documents it, and copy the workaround.
5. Add a `check` line: what the human grader should look at themselves. Give a concrete action, not "review accessibility".

Do the desktop run first. It finds the obvious breakage. Then the mobile run at 390×780.

## Step 5 — write the run file

Write JSON to a temp file. This is the only input the report needs from you.

```json
{
  "url": "https://app.example.com/",
  "protocol": {
    "source": "TESTING.md",
    "found": true,
    "features": ["Log a week", "Save a week", "Compare devices"],
    "expected": ["Total hours update", "Summary lists the week", "Four devices shown"],
    "knownBugs": [{ "testId": "T9", "title": "Menu invisible on phones", "workaround": "Use the quick cards" }],
    "statesNoKnownBugs": false
  },
  "tests": [
    {
      "id": "T1",
      "device": "desktop",
      "feature": "Log a week",
      "steps": "Click Log this week, set Phone 5h",
      "expected": "Total hours update as you type",
      "actual": "Total went 0 to 15",
      "status": "pass"
    },
    {
      "id": "T9",
      "device": "mobile",
      "feature": "Open the menu",
      "steps": "Tap Compare in the menu",
      "expected": "Compare page opens",
      "actual": "Nothing visible; menu sits behind the hero",
      "status": "fail",
      "knownBug": true,
      "workaround": "Use the quick cards"
    }
  ]
}
```

Rules for the file:

- `features` and `expected` must be parallel arrays.
- `status` is `pass`, `fail`, or `blocked`. Nothing else.
- `device` must contain `desktop` or `mobile`, so the bug-free rule can check both runs.
- `knownBug: true` only when the protocol documents that bug. An undocumented failure costs points.
- `check` is required on every undocumented failure.

## Step 6 — the grading sheet

```bash
442-mvp-check <url> --manual /tmp/mvp-run.json --md /tmp/mvp-sheet.md
```

The script merges both passes and scores the protocol (3) and the bug-free run (2) itself. Do not type scores into the file. The facts decide the marks.

Print the sheet to the user. If they grade several students, save the Markdown too.

## The final reply

Keep it under 200 words. It has three parts and nothing else:

1. **The total**, and the three sub-scores in one line.
2. **The failures**, each with expected versus actual, in the student's terms. Say plainly when a failure is a documented known bug and costs nothing.
3. **What the student must change**, highest impact first, one line each.

Do not restate the passing lines. They are in the sheet.

## Calibration

- Score the rubric line as written. An embedded YouTube player counts as multimedia but note that it is not HTML5 `<video>`; a human may mark it differently.
- **The screen-reader line is about screen readers only.** A motor problem (target size) or a visual problem (colour contrast, focus ring contrast) does not cost points there. The script keeps those in a separate **accessibility notes** block with no points attached, so you can judge them yourself. Do not move them back into the 2-point line.
- The screen-reader line scores 2 with no barrier and no friction, 1.5 with frictions only, 1 or lower only for a real barrier: unlabelled forms, images with no alt text, no landmark, several `<h1>`s.
- **Images.** Under 800 KB is fine at any size. Above that, compare the file weight with the pixel count: a 12 MP photo at 1 MB is compressed, a 1 MP graphic at 2.9 MB is not. Also check that a phone downloads less than a desktop does. A page that sends the same 4000 px file to a 390 px screen wastes data.
- If the script and your eyes disagree, your eyes win. Say so in the report and explain what the script missed.

## Known blind spots in the script

Check these by hand every time:

- Lazy-loaded media below the fold is invisible to the automated pass.
- A login button inside a collapsed menu is not found. Open the menu first.
- Navigation is discovered by reading links and clicking controls. A section reached only through a hover menu, a canvas, or a third click inside a wizard is not found.
- A `<select>` used for language is only detected when it is named `lang`, `locale`, or `language`.
- Gradient and photo backgrounds are skipped for contrast. Low contrast over a photo can still fail.
- Image weight comes from `PerformanceResourceTiming`. A file served from a service worker can report 0 bytes and look lighter than it is.
- Server-side storage is invisible to the browser. When the app has a form but sets no cookie or storage key, the script gives quarter credit and marks the line "verify by hand". Submit the form, reload, and see if the data is still there.
- The phone-versus-desktop image test runs on the landing page only.
- A page that requires a click before it renders content will show as thin in the automated pass.
