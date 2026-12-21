#!/usr/bin/env python3
"""The scorer's contract: what the page sends back and when it refuses to start.

The scorer is the only place the user's judgement enters the skill, so a silent
change to its output shape corrupts the manifesto. These tests pin the public
boundary only: the CLI in, the JSON out. They never import the page script, and
they never need a browser.
"""

from __future__ import annotations

import http.client
import json
import subprocess
import sys
import unittest
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SCORE = ROOT / "skills" / "voiceprint" / "scripts" / "score.py"


class Scorer:
    """One live scorer, started the way an agent starts it."""

    def __init__(self, payload: object) -> None:
        self.proc = subprocess.Popen(
            [sys.executable, str(SCORE), "--no-open", "--timeout", "20"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps(payload))
        self.proc.stdin.close()
        self.proc.stdin = None  # communicate() must not flush a closed pipe

        self.url = ""
        assert self.proc.stderr is not None
        for line in self.proc.stderr:
            if line.startswith("open "):
                self.url = line.split()[1]
                break
        if not self.url:
            self.proc.kill()
            raise AssertionError("scorer never printed its URL")

        parts = urlsplit(self.url)
        assert parts.scheme == "http", parts.scheme
        assert parts.hostname == "127.0.0.1", parts.hostname
        self.host = parts.hostname
        self.port = parts.port or 80

    def _conn(self) -> http.client.HTTPConnection:
        return http.client.HTTPConnection(self.host, self.port, timeout=5)

    def page(self) -> str:
        conn = self._conn()
        try:
            conn.request("GET", "/")
            response = conn.getresponse()
            assert response.status == 200
            return response.read().decode("utf-8")
        finally:
            conn.close()

    def submit(self, answers: list[dict]) -> None:
        body = json.dumps({"answers": answers})
        conn = self._conn()
        try:
            conn.request(
                "POST",
                "/submit",
                body=body,
                headers={"Content-Type": "application/json"},
            )
            response = conn.getresponse()
            assert response.status == 200, response.status
            response.read()
        finally:
            conn.close()

    def finish(self) -> tuple[dict, str]:
        out, err = self.proc.communicate(timeout=10)
        assert self.proc.returncode == 0, err
        return json.loads(out), err

    def close(self) -> None:
        """Stop a scorer the test never submitted to, and close its pipes."""
        if self.proc.poll() is None:
            self.proc.kill()
        self.proc.wait()
        for stream in (self.proc.stdout, self.proc.stderr):
            if stream is not None and not stream.closed:
                stream.close()


def run_cli(payload: object, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCORE), "--no-open", *args],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )


class RateMode(unittest.TestCase):
    def test_page_carries_the_sentences_and_the_payload(self) -> None:
        scorer = Scorer({"mode": "rate", "items": ["First.", "Second."]})
        try:
            html = scorer.page()
            self.assertIn("First.", html)
            self.assertIn("Second.", html)
            self.assertIn("Rewrite it your way", html)
        finally:
            scorer.close()

    def test_answers_keep_item_order_and_skips_stay_null(self) -> None:
        scorer = Scorer({"mode": "rate", "items": ["One.", "Two.", "Three."]})
        try:
            scorer.submit(
                [
                    {"id": "s3", "score": 4},
                    {"id": "s1", "score": 2, "rewrite": "One, said plainly.", "note": "too formal"},
                ]
            )
            result, _ = scorer.finish()
        finally:
            scorer.close()

        self.assertEqual(result["skill"], "voiceprint")
        self.assertEqual([a["id"] for a in result["answers"]], ["s1", "s2", "s3"])
        first, skipped, last = result["answers"]
        self.assertEqual(first["score"], 2)
        self.assertEqual(first["rewrite"], "One, said plainly.")
        self.assertEqual(first["note"], "too formal")
        self.assertEqual(first["text"], "One.")
        self.assertIsNone(skipped["score"])
        self.assertIsNone(skipped["rewrite"])
        self.assertEqual(last["score"], 4)

    def test_an_out_of_range_score_becomes_null(self) -> None:
        scorer = Scorer({"mode": "rate", "items": ["One."]})
        try:
            scorer.submit([{"id": "s1", "score": 9}])
            result, _ = scorer.finish()
        finally:
            scorer.close()
        self.assertIsNone(result["answers"][0]["score"])

    def test_blank_rewrite_and_note_come_back_as_null(self) -> None:
        scorer = Scorer({"mode": "rate", "items": ["One."]})
        try:
            scorer.submit([{"id": "s1", "score": 3, "rewrite": "   ", "note": ""}])
            result, _ = scorer.finish()
        finally:
            scorer.close()
        self.assertIsNone(result["answers"][0]["rewrite"])
        self.assertIsNone(result["answers"][0]["note"])


class CompareMode(unittest.TestCase):
    def test_winner_comes_back_with_its_text(self) -> None:
        scorer = Scorer(
            {"mode": "compare", "items": [{"id": "p1", "options": ["Alpha.", "Beta."]}]}
        )
        try:
            scorer.submit([{"id": "p1", "winner": "b"}])
            result, _ = scorer.finish()
        finally:
            scorer.close()

        answer = result["answers"][0]
        self.assertEqual(result["mode"], "compare")
        self.assertEqual(answer["winner"], "b")
        self.assertEqual(answer["chosen"], "Beta.")
        self.assertEqual(answer["kind"], "compare")

    def test_tie_is_a_valid_answer_and_unknown_option_is_not(self) -> None:
        scorer = Scorer(
            {"mode": "compare", "items": [{"id": "p1", "options": ["Alpha.", "Beta."]}]}
        )
        try:
            scorer.submit([{"id": "p1", "winner": "zzz"}])
            result, _ = scorer.finish()
        finally:
            scorer.close()

        answer = result["answers"][0]
        self.assertIsNone(answer["winner"])
        self.assertIsNone(answer["chosen"])


class Refusals(unittest.TestCase):
    def test_empty_items_refused_before_a_page_opens(self) -> None:
        done = run_cli({"mode": "rate", "items": []})
        self.assertEqual(done.returncode, 2)
        self.assertIn("non-empty", done.stderr)
        self.assertEqual(done.stdout, "")

    def test_bad_json_refused(self) -> None:
        done = subprocess.run(
            [sys.executable, str(SCORE), "--no-open"],
            input="not json",
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        self.assertEqual(done.returncode, 2)
        self.assertIn("not valid JSON", done.stderr)

    def test_unknown_mode_refused(self) -> None:
        done = run_cli({"mode": "swipe", "items": ["One."]})
        self.assertEqual(done.returncode, 2)
        self.assertIn("rate", done.stderr)

    def test_no_submission_times_out_with_three(self) -> None:
        done = run_cli({"mode": "rate", "items": ["One."]}, "--timeout", "1")
        self.assertEqual(done.returncode, 3)
        self.assertEqual(done.stdout, "")
        self.assertIn("no submission", done.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
