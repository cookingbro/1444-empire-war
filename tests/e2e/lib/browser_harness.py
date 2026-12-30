"""Shared Playwright real-browser harness for CK1444 Layer B E2E tests."""

from __future__ import annotations

import argparse
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterator, List, Optional, Tuple

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

from tests.e2e.lib.runner_utils import (
    INDEX_HTML,
    SuiteReport,
    TestCaseResult,
    emit_suite_report,
)

def _detect_chrome() -> Optional[str]:
    candidates = [
        "/usr/bin/google-chrome",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for p in candidates:
        if Path(p).exists():
            return p
    return None

CHROME_EXECUTABLE = _detect_chrome()
CHROME_ARGS = ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"]
DEFAULT_VIEWPORT = {"width": 1440, "height": 900}


def index_file_url(skip_intro: bool = True) -> str:
    base = INDEX_HTML.resolve().as_uri()
    return f"{base}?skipIntro=1" if skip_intro else base


class BrowserSuite:
    """Manages a single Chrome instance per tier with isolated contexts per test."""

    def __init__(self, tier: int):
        self.tier = tier
        self.results: List[TestCaseResult] = []
        self._start_ts = time.monotonic()
        self._pw = None
        self.browser: Optional[Browser] = None

    def __enter__(self) -> "BrowserSuite":
        self._pw = sync_playwright().start()
        try:
            launch_kw = {"headless": True, "args": CHROME_ARGS}
            if CHROME_EXECUTABLE:
                launch_kw["executable_path"] = CHROME_EXECUTABLE
            self.browser = self._pw.chromium.launch(**launch_kw)
        except Exception:
            try:
                self._pw.stop()
            except Exception:
                pass
            self._pw = None
            raise
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        if self.browser is not None:
            try:
                self.browser.close()
            except Exception:
                pass
        if self._pw is not None:
            try:
                self._pw.stop()
            except Exception:
                pass

    @contextmanager
    def new_page(
        self,
        viewport: Optional[dict] = None,
        open_index: bool = True,
    ) -> Iterator[Tuple[Page, List[str]]]:
        """Yield an isolated (page, errors) pair with automatic pageerror/console.error capture."""
        assert self.browser is not None, "BrowserSuite must be entered via context manager"
        ctx: BrowserContext = self.browser.new_context(
            viewport=viewport or DEFAULT_VIEWPORT
        )
        page = ctx.new_page()
        page.set_default_timeout(10000)
        errors: List[str] = []

        def on_pageerror(err) -> None:
            errors.append(f"pageerror: {err}")

        def on_console(msg) -> None:
            if msg.type == "error":
                errors.append(f"console.error: {msg.text}")

        page.on("pageerror", on_pageerror)
        page.on("console", on_console)

        try:
            if open_index:
                page.goto(index_file_url(), wait_until="load")
                page.wait_for_selector("#title-screen", timeout=8000)
            yield page, errors
        finally:
            try:
                ctx.close()
            except Exception:
                pass

    def run_test(
        self,
        test_id: str,
        feature: str,
        name: str,
        fn: Callable[[], None],
    ) -> None:
        t0 = time.monotonic()
        try:
            fn()
            dur = int((time.monotonic() - t0) * 1000)
            self.results.append(
                TestCaseResult(
                    id=test_id,
                    feature=feature,
                    name=name,
                    status="pass",
                    durationMs=dur,
                    error=None,
                )
            )
        except AssertionError as exc:
            dur = int((time.monotonic() - t0) * 1000)
            self.results.append(
                TestCaseResult(
                    id=test_id,
                    feature=feature,
                    name=name,
                    status="fail",
                    durationMs=dur,
                    error=str(exc) or "Assertion failed",
                )
            )
        except Exception as exc:
            dur = int((time.monotonic() - t0) * 1000)
            self.results.append(
                TestCaseResult(
                    id=test_id,
                    feature=feature,
                    name=name,
                    status="fail",
                    durationMs=dur,
                    error=f"{type(exc).__name__}: {exc}",
                )
            )

    def build_report(self) -> SuiteReport:
        dur = int((time.monotonic() - self._start_ts) * 1000)
        passed = sum(1 for r in self.results if r.status == "pass")
        failed = sum(1 for r in self.results if r.status != "pass")
        return SuiteReport(
            tier=self.tier,
            layer="browser",
            durationMs=dur,
            passed=passed,
            failed=failed,
            total=len(self.results),
            results=self.results,
        )


def assert_no_browser_errors(errors: List[str], context: str = "") -> None:
    if errors:
        prefix = f"[{context}] " if context else ""
        raise AssertionError(f"{prefix}Uncaught browser errors: " + " | ".join(errors[:5]))


def start_campaign(page: Page, realm_id: str = "VEN") -> None:
    """Pick a realm on the title screen (via featured card or Free-Pick) and start campaign."""
    card = page.locator(f'.scenario-card[data-pick="{realm_id}"]')
    if card.count() > 0:
        card.first.click()
    else:
        page.click("#tab-freepick")
        page.wait_for_selector("#fp-provs path", timeout=5000)
        # Click the first province belonging to realm_id via data-pid or province index
        clicked = page.evaluate(
            """(rid) => {
                const map = window.__CK1444_MAP__;
                if (!map || !map.provinces) return false;
                const idx = map.provinces.findIndex(p => p.realm === rid);
                if (idx < 0) return false;
                const prov = map.provinces[idx];
                const el = document.querySelector(`#fp-provs path[data-pid="${prov.id}"]`)
                    || document.querySelectorAll('#fp-provs path')[idx];
                if (el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; }
                return false;
            }""",
            realm_id,
        )
        assert clicked, f"Could not select realm {realm_id} on Free-Pick map"

    page.click("#btn-start-game")
    page.wait_for_selector("#game-root.active", timeout=8000)
    page.wait_for_function(
        "() => document.querySelectorAll('#layer-provinces path[data-pid]').length >= 106",
        timeout=8000,
    )


def get_camera_transform(page: Page) -> str:
    return page.locator("#map-camera").get_attribute("transform") or ""


def get_zoom_pct(page: Page) -> int:
    txt = (page.locator("#zoom-pct").inner_text() or "").strip().replace("%", "")
    return int(float(txt))


def is_paused(page: Page) -> bool:
    """Resiliently detect whether simulation is paused (independent of emoji rendering)."""
    return bool(
        page.evaluate(
            """() => {
                const btn = document.getElementById('btn-pause');
                if (btn) {
                    const cls = btn.className || '';
                    if (/\\b(active|paused)\\b/.test(cls)) return true;
                    if (btn.getAttribute('aria-pressed') === 'true') return true;
                }
                const dateEl = document.getElementById('hud-date');
                const txt = dateEl ? (dateEl.textContent || '') : '';
                if (txt.includes('⏸') || txt.includes('暫停')) return true;
                return false;
            }"""
        )
    )


def parse_cli_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--json", action="store_true", help="Emit JSON report")
    parser.add_argument("--verbose", action="store_true", help="Verbose output")
    return parser.parse_args()


def finalize_browser_suite(suite: BrowserSuite, args: argparse.Namespace) -> int:
    return emit_suite_report(suite.build_report(), as_json=args.json, verbose=args.verbose)
