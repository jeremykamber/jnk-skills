#!/usr/bin/env python3
"""Voiceprint scorer.

Open a local page that shows the user one sentence at a time, collects a
rating (1-4) or a pairwise choice, and lets the user rewrite the sentence in
their own words. When the user submits, print the answers as JSON on stdout
and exit.

    python3 score.py --file batch.json
    echo '{"mode":"rate","items":["..."]}' | python3 score.py
    python3 score.py --demo

Input (a JSON file or stdin):

    {
      "title": "Opening lines",
      "context": "Intro of the caching article",
      "mode": "rate",                      // or "compare"
      "items": [
        {"id": "s1", "text": "One sentence.", "note": "tests the no-adverb rule"}
      ]
    }

    {
      "mode": "compare",
      "items": [
        {"id": "p1", "options": ["First take.", "Second take."],
         "note": "does the sentence open on the subject?"}
      ]
    }

A bare list means rate mode. A bare string item means {"text": ...}. An item
that is a list means {"options": [...]} in compare mode.

Output on stdout is one JSON object:

    {
      "skill": "voiceprint", "version": 1, "mode": "rate",
      "title": ..., "context": ...,
      "submittedAt": "2026-01-01T00:00:00Z",
      "answers": [
        {"id": "s1", "kind": "rate", "score": 3,
         "rewrite": "...", "note": "...", "text": "One sentence."},
        {"id": "p1", "kind": "compare", "winner": "b",
         "chosen": "Second take.", "rewrite": "...", "note": "..."}
      ]
    }

A skipped item keeps `score` / `winner` as null. Progress and the URL go to
stderr, so stdout stays parseable.

Exit codes: 0 submitted, 2 bad input, 3 timed out or interrupted.
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import json
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, NoReturn

SCALE_LABELS = [
    ("1", "Not me"),
    ("2", "Loose"),
    ("3", "Close"),
    ("4", "That's me"),
]

DEMO: dict[str, Any] = {
    "title": "Voiceprint demo",
    "context": "Try the controls. Nothing is recorded.",
    "mode": "rate",
    "items": [
        {
            "text": "The cache is not slow because it is a cache. It is slow because every read walks the whole map.",
            "note": "tests the two-sentence correction shape",
        },
        {
            "text": "In today's fast-moving landscape, developers must leverage caching to unlock performance.",
            "note": "slop detector: should score low",
        },
        {
            "text": "Measure first, then cache. The profile tells you which read costs the time.",
            "note": "short imperative pair",
        },
        {
            "text": "There are a number of reasons why a cache can fail to deliver the expected improvement in latency.",
            "note": "hedged, nominal: should score low",
        },
    ],
}


# --------------------------------------------------------------------------
# Input


def _fail(message: str) -> NoReturn:
    sys.stderr.write(f"score.py: {message}\n")
    raise SystemExit(2)


def _read_input(args: argparse.Namespace) -> Any:
    if args.demo:
        return DEMO
    if args.file:
        try:
            raw = Path(args.file).read_text(encoding="utf-8")
        except OSError as exc:
            _fail(f"cannot read {args.file}: {exc}")
    else:
        if sys.stdin.isatty():
            _fail("no input: pass --file PATH, pipe JSON on stdin, or use --demo")
        raw = sys.stdin.read()
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        _fail(f"input is not valid JSON: {exc}")


def _normalize(data: Any) -> dict[str, Any]:
    if isinstance(data, str):
        data = {"mode": "rate", "items": [data]}
    elif isinstance(data, list):
        data = {"mode": "rate", "items": data}
    if not isinstance(data, dict):
        _fail("input must be a JSON object or a list")

    mode = data.get("mode", "rate")
    if mode not in ("rate", "compare"):
        _fail('mode must be "rate" or "compare"')

    items_in = data.get("items")
    if not isinstance(items_in, list) or not items_in:
        _fail("items must be a non-empty list")

    items: list[dict[str, Any]] = []
    for position, entry in enumerate(items_in, start=1):
        raw: Any = entry
        if mode == "rate":
            if isinstance(raw, str):
                raw = {"text": raw}
            if not isinstance(raw, dict):
                _fail(f"item {position}: expected a string or an object")
            text = raw.get("text")
            if not isinstance(text, str) or not text.strip():
                _fail(f"item {position}: needs a non-empty text")
            item: dict[str, Any] = {
                "id": str(raw.get("id") or f"s{position}"),
                "text": text.strip(),
            }
        else:
            if isinstance(raw, list):
                raw = {"options": raw}
            if not isinstance(raw, dict):
                _fail(f"item {position}: expected an object with options")
            options_in = raw.get("options")
            if not isinstance(options_in, list) or len(options_in) < 2:
                _fail(f"item {position}: options needs at least two entries")
            options: list[dict[str, str]] = []
            for k, option in enumerate(options_in):
                choice: Any = option
                if isinstance(choice, str):
                    choice = {"text": choice}
                if not isinstance(choice, dict):
                    _fail(f"item {position}: each option is a string or an object")
                otext = choice.get("text")
                if not isinstance(otext, str) or not otext.strip():
                    _fail(f"item {position}: every option needs text")
                options.append(
                    {
                        "id": str(choice.get("id") or chr(ord("a") + k)),
                        "text": otext.strip(),
                    }
                )
            item = {"id": str(raw.get("id") or f"p{position}"), "options": options}

        note = raw.get("note")
        if isinstance(note, str) and note.strip():
            item["note"] = note.strip()
        items.append(item)

    payload: dict[str, Any] = {"mode": mode, "items": items}
    for key in ("title", "context"):
        value = data.get(key)
        if isinstance(value, str) and value.strip():
            payload[key] = value.strip()
    return payload


# --------------------------------------------------------------------------
# Page


def _html(payload: dict) -> str:
    blob = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
    labels = json.dumps(SCALE_LABELS, ensure_ascii=False)
    return (
        PAGE.replace("__PAYLOAD__", blob)
        .replace("__LABELS__", labels)
        .replace("__TITLE__", _escape(payload.get("title", "Voiceprint")))
    )


def _escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


class Handler(BaseHTTPRequestHandler):
    html: bytes = b""
    submitted: dict | None = None
    done: threading.Event
    wants_exit: bool = False

    def do_GET(self) -> None:
        if self.path in ("/", "/index.html"):
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(self.html)))
            self.end_headers()
            self.wfile.write(self.html)
            return
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        self.send_error(404)

    def do_POST(self) -> None:
        if self.path != "/submit":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict) or not isinstance(body.get("answers"), list):
                raise ValueError("submission needs an answers list")
        except (ValueError, json.JSONDecodeError) as exc:
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": False, "error": str(exc)}).encode())
            return

        Handler.submitted = body
        payload = json.dumps({"ok": True}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
        Handler.done.set()
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002 - stdlib name
        pass


# --------------------------------------------------------------------------
# Main


def _open_browser(url: str, enabled: bool) -> None:
    if not enabled:
        return
    with contextlib.suppress(OSError):  # a missing browser must not stop the wait
        webbrowser.open(url, new=2)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Score sentences in your own voice, one at a time.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Input is JSON on --file or stdin; --demo shows the interface.\n"
            "Answers are printed to stdout as JSON when the user submits."
        ),
    )
    parser.add_argument("--file", "-f", help="JSON batch to score")
    parser.add_argument("--demo", action="store_true", help="show the UI with sample sentences")
    parser.add_argument("--out", "-o", help="also write the answers to this file")
    parser.add_argument("--port", type=int, default=0, help="port to bind (default: random free)")
    parser.add_argument(
        "--timeout",
        type=int,
        default=3600,
        help="seconds to wait for a submission, 0 waits forever (default: 3600)",
    )
    parser.add_argument("--no-open", action="store_true", help="do not open a browser")
    args = parser.parse_args(argv)

    payload = _normalize(_read_input(args))

    Handler.html = _html(payload).encode("utf-8")
    Handler.done = threading.Event()
    Handler.submitted = None
    Handler.wants_exit = False

    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError as exc:
        _fail(f"cannot bind a local port: {exc}")

    host, port = server.server_address[0], server.server_address[1]
    url = f"http://{host}:{port}/"
    count = len(payload["items"])
    sys.stderr.write(f"voiceprint  {count} item(s)  {payload['mode']} mode\n")
    sys.stderr.write(f"open        {url}\n")
    sys.stderr.flush()

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    _open_browser(url, not args.no_open)

    try:
        finished = Handler.done.wait(args.timeout if args.timeout > 0 else None)
    except KeyboardInterrupt:
        server.shutdown()
        sys.stderr.write("\nvoiceprint  cancelled\n")
        return 3
    finally:
        server.shutdown()
        server.server_close()

    if not finished or Handler.submitted is None:
        sys.stderr.write("voiceprint  no submission; nothing recorded\n")
        return 3

    body = Handler.submitted
    result = {
        "skill": "voiceprint",
        "version": 1,
        "mode": payload["mode"],
        "title": payload.get("title"),
        "context": payload.get("context"),
        "submittedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "answers": _collect_answers(payload, body["answers"]),
    }

    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.out:
        try:
            with open(args.out, "w", encoding="utf-8") as fh:
                fh.write(text + "\n")
        except OSError as exc:
            sys.stderr.write(f"voiceprint  could not write {args.out}: {exc}\n")
    sys.stderr.write(f"voiceprint  {len(result['answers'])} answer(s) recorded\n")
    sys.stdout.write(text + "\n")
    sys.stdout.flush()
    return 0


def _collect_answers(payload: dict, answers: list) -> list[dict]:
    """Keep the answers in the order the user saw the items, and only those."""
    by_id = {}
    for answer in answers:
        if isinstance(answer, dict) and isinstance(answer.get("id"), str):
            by_id[answer["id"]] = answer

    out: list[dict] = []
    for item in payload["items"]:
        answer = by_id.get(item["id"], {})
        row = {"id": item["id"], "kind": payload["mode"]}
        rewrite = answer.get("rewrite")
        note = answer.get("note")
        if payload["mode"] == "rate":
            score = answer.get("score")
            row["score"] = score if score in (1, 2, 3, 4) else None
            row["rewrite"] = rewrite if isinstance(rewrite, str) and rewrite.strip() else None
            row["note"] = note if isinstance(note, str) and note.strip() else None
            row["text"] = item["text"]
        else:
            options = {o["id"]: o["text"] for o in item["options"]}
            winner = answer.get("winner")
            row["winner"] = winner if winner in options else None
            row["chosen"] = options.get(winner) if row["winner"] else None
            row["rewrite"] = rewrite if isinstance(rewrite, str) and rewrite.strip() else None
            row["note"] = note if isinstance(note, str) and note.strip() else None
        out.append(row)
    return out


# --------------------------------------------------------------------------
# The page. Edited as one file on purpose: one request, no build step.


PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>__TITLE__ · voiceprint</title>
<style>
  :root{
    --bg:#f4f0e9; --ink:#1b1916; --muted:#6e675d; --line:#e2dbcf;
    --card:#fffdf9; --accent:#a9442a; --accent-soft:#f6e6dd;
    --serif:ui-serif,"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;
    --sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif;
  }
  *,*::before,*::after{box-sizing:border-box}
  html,body{height:100%}
  body{
    margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans);
    -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
    background-image:radial-gradient(1100px 480px at 50% -12%,#fffaf1 0%,rgba(255,250,241,0) 62%);
  }
  .top{position:sticky;top:0;z-index:10;background:rgba(244,240,233,.86);backdrop-filter:blur(12px)}
  .top-in{max-width:880px;margin:0 auto;padding:20px 24px 0;display:flex;align-items:center;justify-content:space-between;gap:16px}
  .brand{font:600 11px/1 var(--sans);letter-spacing:.2em;text-transform:uppercase;color:var(--muted)}
  .ctx{font-size:12.5px;color:var(--muted);text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:60%}
  .bar{height:2px;background:var(--line);margin-top:16px}
  .bar i{display:block;height:100%;width:0;background:var(--accent);transition:width .35s cubic-bezier(.4,0,.2,1)}
  main{max-width:880px;margin:0 auto;padding:clamp(22px,5vw,52px) 24px 88px}
  .stage{animation:rise .32s cubic-bezier(.2,.7,.3,1) both}
  @keyframes rise{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.stage{animation:none}*{transition:none!important}}
  .kicker{display:flex;align-items:center;gap:10px;font:600 11px/1 var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 18px}
  .kicker .dot{width:5px;height:5px;border-radius:50%;background:var(--accent);flex:none}
  .kicker .note{text-transform:none;letter-spacing:0;font-weight:400;font-size:12.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .card{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:clamp(24px,4vw,42px);box-shadow:0 30px 60px -42px rgba(45,33,16,.5),0 2px 5px -3px rgba(45,33,16,.12)}
  .prompt{font:400 clamp(22px,3.3vw,31px)/1.42 var(--serif);letter-spacing:-.012em;margin:0;text-wrap:pretty}
  .scale{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:30px}
  .rate{appearance:none;border:1px solid var(--line);background:#fff;border-radius:14px;padding:13px 12px;display:flex;flex-direction:column;gap:7px;cursor:pointer;text-align:left;font-family:inherit;color:inherit;transition:transform .15s,border-color .15s,box-shadow .15s,background .15s}
  .rate:hover{border-color:#cdbfa9;transform:translateY(-1px);box-shadow:0 12px 20px -18px rgba(45,33,16,.6)}
  .rate:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .rate .k{font:600 10.5px/1 var(--sans);letter-spacing:.14em;color:var(--muted)}
  .rate .n{font:600 14.5px/1.2 var(--sans)}
  .rate[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#fff;box-shadow:0 14px 26px -16px rgba(169,68,42,.75)}
  .rate[aria-pressed="true"] .k{color:rgba(255,255,255,.72)}
  .options{display:grid;grid-template-columns:minmax(0,1fr);gap:11px;margin-top:28px}
  .option{appearance:none;min-width:0;text-align:left;background:#fff;border:1.5px solid var(--line);border-radius:16px;padding:17px 19px;cursor:pointer;font:400 clamp(17px,2.4vw,21px)/1.45 var(--serif);color:inherit;display:flex;gap:14px;align-items:flex-start;transition:transform .15s,border-color .15s,box-shadow .15s,background .15s}
  .option:hover{border-color:#cdbfa9;transform:translateY(-1px)}
  .option:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .option .badge{flex:none;width:24px;height:24px;border-radius:7px;border:1px solid var(--line);display:grid;place-items:center;font:600 11px/1 var(--sans);color:var(--muted);margin-top:2px;transition:.15s}
  .option[aria-pressed="true"]{border-color:var(--accent);background:#fff8f4;box-shadow:0 0 0 3px rgba(169,68,42,.1)}
  .option[aria-pressed="true"] .badge{background:var(--accent);border-color:var(--accent);color:#fff}
  .ties{display:flex;gap:8px;margin-top:12px}
  .tie{appearance:none;background:none;border:1px solid var(--line);border-radius:999px;padding:8px 14px;font:500 12.5px var(--sans);color:var(--muted);cursor:pointer;transition:.15s}
  .tie:hover{color:var(--ink);border-color:#cdbfa9}
  .tie[aria-pressed="true"]{background:var(--ink);border-color:var(--ink);color:#fff}
  .panel{margin-top:20px;border-top:1px dashed var(--line);padding-top:14px}
  .toggle{appearance:none;background:none;border:0;padding:4px 0;color:var(--muted);font:500 13px var(--sans);cursor:pointer;display:inline-flex;align-items:center;gap:8px}
  .toggle:hover{color:var(--ink)}
  .toggle .chev{transition:transform .2s;font-size:10px;color:var(--accent)}
  .panel.open .toggle .chev{transform:rotate(90deg)}
  .panel-body{display:none;margin-top:12px}
  .panel.open .panel-body{display:block;animation:rise .22s ease both}
  .panel-body label{display:block;font:600 11px/1 var(--sans);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0 0 8px}
  textarea,input[type="text"]{width:100%;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;font:400 16.5px/1.5 var(--serif);color:var(--ink);outline:none;transition:border-color .15s,box-shadow .15s}
  textarea{resize:vertical;min-height:92px}
  input[type="text"]{font:400 14px/1.4 var(--sans);padding:10px 13px}
  textarea:focus,input[type="text"]:focus{border-color:#c9b49b;box-shadow:0 0 0 3px rgba(169,68,42,.12)}
  textarea::placeholder,input::placeholder{color:#a79f92}
  .field+.field{margin-top:12px}
  .nav{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:28px}
  .nav-right{display:flex;align-items:center;gap:14px}
  .hint{font:400 12px var(--sans);color:var(--muted);font-variant-numeric:tabular-nums}
  kbd{font:600 10.5px/1 var(--sans);border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;padding:2px 5px;color:var(--muted);background:#fff}
  .btn{appearance:none;border:0;border-radius:12px;padding:12px 20px;font:600 14px var(--sans);cursor:pointer;transition:.15s;white-space:nowrap}
  .btn.primary{background:var(--ink);color:#fff}
  .btn.primary:hover{background:#000}
  .btn.primary:disabled{opacity:.25;cursor:not-allowed}
  .btn.ghost{background:transparent;color:var(--muted);border:1px solid var(--line)}
  .btn.ghost:hover{color:var(--ink);border-color:#cdbfa9;background:#fff}
  .btn.ghost:disabled{opacity:.35;cursor:not-allowed;background:transparent}
  .btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  .review{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;margin-top:22px}
  .row{display:grid;grid-template-columns:38px minmax(0,1fr);gap:14px;align-items:start;padding:14px 16px;background:var(--card);border:1px solid var(--line);border-radius:14px}
  .pill{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;font:700 13px var(--sans);background:var(--accent-soft);color:var(--accent)}
  .pill.muted{background:#efebe2;color:var(--muted)}
  .row .t{font:400 15px/1.5 var(--serif);color:var(--ink)}
  .row .sub{font:400 12.5px/1.5 var(--sans);color:var(--muted);margin-top:5px}
  .row .sub b{font-weight:600;color:var(--ink)}
  .lead{font:400 clamp(18px,2.4vw,21px)/1.5 var(--serif);color:var(--ink);margin:0 0 4px}
  .muted{color:var(--muted)}
  .done{text-align:center;padding:52px 0}
  .done .mark{width:62px;height:62px;margin:0 auto 22px;border-radius:50%;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:26px}
  .done h1{font:400 clamp(24px,3.4vw,32px)/1.25 var(--serif);margin:0 0 8px}
  .done p{margin:0;color:var(--muted);font-size:14px}
  @media (max-width:560px){
    .scale{grid-template-columns:repeat(2,minmax(0,1fr))}
    .top-in{padding:16px 18px 0}
    main{padding:22px 18px 72px}
    .ctx{display:none}
  }
</style>
</head>
<body>
<header class="top">
  <div class="top-in">
    <div class="brand">voiceprint</div>
    <div class="ctx" id="ctx"></div>
  </div>
  <div class="bar"><i id="fill"></i></div>
</header>
<main id="app"></main>
<noscript><p style="padding:24px">This page needs JavaScript.</p></noscript>
<script>
const PAYLOAD = __PAYLOAD__;
const LABELS = __LABELS__;
</script>
<script>
(function () {
  "use strict";

  const P = PAYLOAD;
  const mode = P.mode === "compare" ? "compare" : "rate";
  const items = P.items || [];
  const answers = items.map(function (item) {
    return { id: item.id, kind: mode, score: null, winner: null, rewrite: "", note: "" };
  });
  const openPanels = new Set();
  let index = 0;
  let screen = "card";
  let advanceTimer = null;
  let sending = false;

  const app = document.getElementById("app");
  const fill = document.getElementById("fill");
  const ctx = document.getElementById("ctx");

  if (P.context) ctx.textContent = P.context;
  document.title = (P.title ? P.title + " · " : "") + "voiceprint";

  function el(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : String(value));
      });
    }
    for (let i = 2; i < arguments.length; i++) {
      const kid = arguments[i];
      if (kid === null || kid === undefined || kid === false) continue;
      if (Array.isArray(kid)) kid.forEach(function (k) { if (k) node.appendChild(k); });
      else node.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    }
    return node;
  }

  function mount(stage) {
    app.textContent = "";
    app.appendChild(stage);
  }

  function progress(value) {
    fill.style.width = Math.max(0, Math.min(1, value)) * 100 + "%";
  }

  function grow(el) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }

  function cancelAdvance() {
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; }
  }

  function scheduleAdvance() {
    cancelAdvance();
    if (openPanels.has(index)) return;
    advanceTimer = setTimeout(function () {
      advanceTimer = null;
      next();
    }, 480);
  }

  function panelFor(answer) {
    const open = openPanels.has(index);
    const panel = el("div", { class: "panel" + (open ? " open" : "") });

    const toggle = el("button", {
      class: "toggle",
      type: "button",
      "aria-expanded": open ? "true" : "false",
    },
      el("span", { class: "chev", text: "\u25B6" }),
      "Rewrite it your way"
    );

    const rewrite = el("textarea", {
      placeholder: "Type the sentence the way you would have written it.",
      "aria-label": "Your rewrite",
      spellcheck: "true",
    });
    rewrite.value = answer.rewrite;
    rewrite.addEventListener("input", function () {
      answer.rewrite = rewrite.value;
      cancelAdvance();
      grow(rewrite);
    });

    const note = el("input", {
      type: "text",
      placeholder: "Why? Optional, one line.",
      "aria-label": "Note for the agent",
    });
    note.value = answer.note;
    note.addEventListener("input", function () {
      answer.note = note.value;
      cancelAdvance();
    });

    const body = el("div", { class: "panel-body" },
      el("div", { class: "field" },
        el("label", { text: "Your version" }),
        rewrite
      ),
      el("div", { class: "field" },
        el("label", { text: "Note" }),
        note
      )
    );

    toggle.addEventListener("click", function () {
      const isOpen = panel.classList.toggle("open");
      toggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
      if (isOpen) {
        openPanels.add(index);
        cancelAdvance();
        setTimeout(function () { grow(rewrite); rewrite.focus(); }, 30);
      } else {
        openPanels.delete(index);
      }
    });

    panel.appendChild(toggle);
    panel.appendChild(body);
    return { node: panel, rewrite: rewrite };
  }

  function navFor(onNext, canNext, hint) {
    const nextBtn = el("button", {
      class: "btn primary",
      type: "button",
      onclick: onNext,
      disabled: !canNext,
    }, index === items.length - 1 ? "Review" : "Next");

    const backBtn = el("button", {
      class: "btn ghost",
      type: "button",
      onclick: back,
      disabled: index === 0,
    }, "Back");

    return el("div", { class: "nav" },
      backBtn,
      el("div", { class: "nav-right" },
        hint ? el("span", { class: "hint" }, hint) : null,
        nextBtn
      )
    );
  }

  function selectScore(score) {
    answers[index].score = score;
    const buttons = document.querySelectorAll(".rate");
    buttons.forEach(function (button) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.score) === score));
    });
    const nextBtn = document.querySelector(".nav .btn.primary");
    if (nextBtn) nextBtn.disabled = false;
    if (score <= 2) {
      const panel = document.querySelector(".panel");
      if (panel && !panel.classList.contains("open")) {
        panel.querySelector(".toggle").click();
      }
      cancelAdvance();
    } else {
      scheduleAdvance();
    }
  }

  function renderCard() {
    screen = "card";
    cancelAdvance();
    const item = items[index];
    const answer = answers[index];
    progress((index + 1) / items.length);

    const stage = el("div", { class: "stage" });
    const card = el("div", { class: "card" });

    const kicker = el("div", { class: "kicker" },
      el("span", { class: "dot" }),
      el("span", null, "Sentence " + (index + 1) + " of " + items.length),
      item.note ? el("span", { class: "note", text: "\u00B7  " + item.note }) : null
    );

    if (mode === "rate") {
      card.appendChild(kicker);
      card.appendChild(el("p", { class: "prompt", text: item.text }));

      const scale = el("div", { class: "scale", role: "group", "aria-label": "How much is this you?" });
      LABELS.forEach(function (pair) {
        const score = Number(pair[0]);
        const button = el("button", {
          class: "rate",
          type: "button",
          "data-score": score,
          "aria-pressed": String(answer.score === score),
          onclick: function () { selectScore(score); },
        },
          el("span", { class: "k", text: "PRESS " + pair[0] }),
          el("span", { class: "n", text: pair[1] })
        );
        scale.appendChild(button);
      });
      card.appendChild(scale);

      const panel = panelFor(answer);
      card.appendChild(panel.node);
      card.appendChild(navFor(next, answer.score !== null, "1\u20134 to rate"));

      stage.appendChild(card);
      mount(stage);

      if (openPanels.has(index)) {
        setTimeout(function () { grow(panel.rewrite); }, 10);
      }
      return;
    }

    // compare
    card.appendChild(kicker);
    const options = el("div", { class: "options", role: "group", "aria-label": "Which is better?" });
    item.options.forEach(function (option, k) {
      const button = el("button", {
        class: "option",
        type: "button",
        "data-option": option.id,
        "aria-pressed": String(answer.winner === option.id),
        onclick: function () { pick(option.id); },
      },
        el("span", { class: "badge", text: String.fromCharCode(65 + k) }),
        el("span", { text: option.text })
      );
      options.appendChild(button);
    });
    card.appendChild(options);

    const ties = el("div", { class: "ties" });
    [["tie", "Too close"], ["neither", "Neither"]].forEach(function (pair) {
      ties.appendChild(el("button", {
        class: "tie",
        type: "button",
        "data-tie": pair[0],
        "aria-pressed": String(answer.winner === pair[0]),
        onclick: function () { pick(pair[0]); },
      }, pair[1]));
    });
    card.appendChild(ties);

    const panel = panelFor(answer);
    card.appendChild(panel.node);
    card.appendChild(navFor(next, answer.winner !== null, "A / B to choose"));

    stage.appendChild(card);
    mount(stage);

    if (openPanels.has(index)) {
      setTimeout(function () { grow(panel.rewrite); }, 10);
    }
  }

  function pick(winner) {
    answers[index].winner = winner;
    document.querySelectorAll(".option").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.option === winner));
    });
    document.querySelectorAll(".tie").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.tie === winner));
    });
    const nextBtn = document.querySelector(".nav .btn.primary");
    if (nextBtn) nextBtn.disabled = false;
    scheduleAdvance();
  }

  function next() {
    cancelAdvance();
    if (index < items.length - 1) {
      index += 1;
      renderCard();
    } else {
      renderReview();
    }
  }

  function back() {
    cancelAdvance();
    if (screen === "review") {
      index = items.length - 1;
      renderCard();
      return;
    }
    if (index > 0) {
      index -= 1;
      renderCard();
    }
  }

  function pillFor(answer) {
    if (mode === "rate") {
      return answer.score === null
        ? el("div", { class: "pill muted", text: "\u2013" })
        : el("div", { class: "pill", text: String(answer.score) });
    }
    if (answer.winner === null) return el("div", { class: "pill muted", text: "\u2013" });
    if (answer.winner === "tie") return el("div", { class: "pill muted", text: "=" });
    if (answer.winner === "neither") return el("div", { class: "pill muted", text: "\u00D7" });
    return el("div", { class: "pill", text: answer.winner.toUpperCase() });
  }

  function summaryFor(answer, item) {
    if (mode === "compare") {
      if (answer.winner === null) return "Skipped";
      const chosen = item.options.filter(function (o) { return o.id === answer.winner; })[0];
      if (chosen) return chosen.text;
      return answer.winner === "tie" ? "Too close to call" : "Neither";
    }
    return null;
  }

  function renderReview() {
    screen = "review";
    cancelAdvance();
    progress(1);

    const stage = el("div", { class: "stage" });
    stage.appendChild(el("p", { class: "lead" }, "Check the answers before they go back to the agent."));
    stage.appendChild(el("p", { class: "muted", style: "margin:0;font-size:13px" },
      "Every score, rewrite and note is sent. Back returns to the sentences."));

    const list = el("div", { class: "review" });
    items.forEach(function (item, k) {
      const answer = answers[k];
      const body = el("div", null,
        el("div", { class: "t", text: mode === "rate" ? item.text : "Which reads better?" })
      );
      const summary = summaryFor(answer, item);
      if (summary) body.appendChild(el("div", { class: "t", style: "margin-top:6px;color:var(--muted)", text: summary }));
      if (answer.rewrite.trim()) {
        body.appendChild(el("div", { class: "sub" }, el("b", null, "Your rewrite: "), answer.rewrite.trim()));
      }
      if (answer.note.trim()) {
        body.appendChild(el("div", { class: "sub" }, el("b", null, "Note: "), answer.note.trim()));
      }
      list.appendChild(el("div", { class: "row" },
        pillFor(answer),
        body
      ));
    });
    stage.appendChild(list);

    const submit = el("button", { class: "btn primary", type: "button", onclick: send }, "Submit answers");
    stage.appendChild(el("div", { class: "nav" },
      el("button", { class: "btn ghost", type: "button", onclick: back }, "Back"),
      el("div", { class: "nav-right" },
        el("span", { class: "hint" }, "Enter to submit"),
        submit
      )
    ));

    mount(stage);
  }

  function renderDone(count) {
    screen = "done";
    progress(1);
    mount(el("div", { class: "stage done" },
      el("div", { class: "mark", text: "\u2713" }),
      el("h1", null, "Sent to the agent."),
      el("p", null, count + " answer" + (count === 1 ? "" : "s") + " recorded. You can close this tab.")
    ));
  }

  function send() {
    if (sending) return;
    sending = true;
    const submit = document.querySelector(".nav .btn.primary");
    if (submit) { submit.disabled = true; submit.textContent = "Sending\u2026"; }

    const body = {
      mode: mode,
      title: P.title || null,
      context: P.context || null,
      answers: answers.map(function (answer, k) {
        const item = items[k];
        return {
          id: answer.id,
          score: answer.score,
          winner: answer.winner,
          rewrite: answer.rewrite.trim(),
          note: answer.note.trim(),
          text: mode === "rate" ? item.text : undefined
        };
      })
    };

    fetch("/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function () { renderDone(body.answers.length); })
      .catch(function (error) {
        sending = false;
        if (submit) { submit.disabled = false; submit.textContent = "Submit answers"; }
        alert("Could not send the answers: " + error.message);
      });
  }

  document.addEventListener("keydown", function (event) {
    const active = document.activeElement;
    const typing = active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT");
    if (typing) {
      if (event.key === "Escape") active.blur();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (screen === "card") {
      if (mode === "rate" && "1234".indexOf(event.key) !== -1) {
        event.preventDefault();
        selectScore(Number(event.key));
        return;
      }
      if (mode === "compare") {
        const key = event.key.toLowerCase();
        if (key === "a" || key === "1") { event.preventDefault(); pick(items[index].options[0].id); return; }
        if (key === "b" || key === "2") { event.preventDefault(); pick(items[index].options[1].id); return; }
        if (key === "t") { event.preventDefault(); pick("tie"); return; }
      }
      if (event.key === "ArrowLeft") { event.preventDefault(); back(); return; }
      if (event.key === "Enter" || event.key === "ArrowRight") {
        event.preventDefault();
        const nextBtn = document.querySelector(".nav .btn.primary");
        if (nextBtn && !nextBtn.disabled) next();
        return;
      }
    }

    if (screen === "review" && event.key === "Enter") {
      event.preventDefault();
      send();
    }
  });

  if (!items.length) {
    app.textContent = "No sentences in this batch.";
  } else {
    renderCard();
  }
})();
</script>
</body>
</html>
"""


if __name__ == "__main__":
    raise SystemExit(main())
