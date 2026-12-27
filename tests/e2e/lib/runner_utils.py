"""Shared result schema, subprocess helpers, and report formatters for CK1444 E2E."""

from __future__ import annotations

import json
import subprocess
import sys
import time
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any, List, Optional


REPO_ROOT = Path(__file__).resolve().parents[3]
TESTS_DIR = REPO_ROOT / "tests" / "e2e"
INDEX_HTML = REPO_ROOT / "index.html"


@dataclass
class TestCaseResult:
    id: str
    feature: str
    name: str
    status: str  # "pass" | "fail"
    durationMs: int
    error: Optional[str] = None


@dataclass
class SuiteReport:
    tier: int
    layer: str  # "node" | "browser"
    durationMs: int
    passed: int
    failed: int
    total: int
    results: List[TestCaseResult] = field(default_factory=list)
    harnessError: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "tier": self.tier,
            "layer": self.layer,
            "durationMs": self.durationMs,
            "passed": self.passed,
            "failed": self.failed,
            "total": self.total,
            "results": [asdict(r) for r in self.results],
            **({"harnessError": self.harnessError} if self.harnessError else {}),
        }


def run_json_suite(
    cmd: List[str],
    tier: int,
    layer: str,
    timeout_s: int = 120,
) -> tuple[SuiteReport, bool]:
    """Execute a layer test script emitting JSON on stdout.

    Returns (SuiteReport, is_harness_error).
    """
    t0 = time.monotonic()
    try:
        proc = subprocess.run(
            cmd,
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            timeout=timeout_s,
        )
    except subprocess.TimeoutExpired:
        dur = int((time.monotonic() - t0) * 1000)
        return (
            SuiteReport(
                tier=tier,
                layer=layer,
                durationMs=dur,
                passed=0,
                failed=1,
                total=1,
                results=[],
                harnessError=f"Subprocess timed out after {timeout_s}s: {' '.join(cmd)}",
            ),
            True,
        )
    except Exception as exc:
        dur = int((time.monotonic() - t0) * 1000)
        return (
            SuiteReport(
                tier=tier,
                layer=layer,
                durationMs=dur,
                passed=0,
                failed=1,
                total=1,
                results=[],
                harnessError=f"Failed to launch subprocess: {exc}",
            ),
            True,
        )

    dur = int((time.monotonic() - t0) * 1000)
    raw = proc.stdout.strip()
    parsed = None
    if raw:
        # Try direct parse first, then fallback to last JSON object line
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            for line in reversed(raw.splitlines()):
                line = line.strip()
                if line.startswith("{") and line.endswith("}"):
                    try:
                        parsed = json.loads(line)
                        break
                    except json.JSONDecodeError:
                        continue

    if not isinstance(parsed, dict) or "results" not in parsed:
        err_detail = (proc.stderr or proc.stdout or f"exit code {proc.returncode}").strip()
        if len(err_detail) > 600:
            err_detail = err_detail[:600] + "..."
        return (
            SuiteReport(
                tier=tier,
                layer=layer,
                durationMs=dur,
                passed=0,
                failed=1,
                total=1,
                results=[],
                harnessError=f"Invalid JSON report (rc={proc.returncode}): {err_detail}",
            ),
            True,
        )

    results = [
        TestCaseResult(
            id=str(item.get("id", "?")),
            feature=str(item.get("feature", "")),
            name=str(item.get("name", "")),
            status=str(item.get("status", "fail")),
            durationMs=int(item.get("durationMs", 0)),
            error=item.get("error"),
        )
        for item in parsed.get("results", [])
    ]
    passed = sum(1 for r in results if r.status == "pass")
    failed = sum(1 for r in results if r.status != "pass")
    is_harness_err = proc.returncode == 2 or bool(parsed.get("harnessError"))

    report = SuiteReport(
        tier=int(parsed.get("tier", tier)),
        layer=str(parsed.get("layer", layer)),
        durationMs=int(parsed.get("durationMs", dur)),
        passed=passed,
        failed=failed,
        total=len(results),
        results=results,
        harnessError=parsed.get("harnessError"),
    )
    return report, is_harness_err


def format_summary_table(reports: List[SuiteReport], verbose: bool = False) -> str:
    """Format an ASCII summary table and concise failure diagnostics."""
    lines: List[str] = []
    header = f"{'Tier':<8} | {'Layer':<8} | {'Passed':>6} | {'Failed':>6} | {'Total':>6} | {'Duration':>9}"
    sep = "-" * len(header)
    lines.append("")
    lines.append("=== CK1444 E2E Test Summary ===")
    lines.append(header)
    lines.append(sep)

    tot_pass = 0
    tot_fail = 0
    tot_all = 0
    tot_ms = 0

    for rep in reports:
        tot_pass += rep.passed
        tot_fail += rep.failed
        tot_all += rep.total
        tot_ms += rep.durationMs
        dur_s = f"{rep.durationMs / 1000.0:.2f}s"
        lines.append(
            f"Tier {rep.tier:<3} | {rep.layer:<8} | {rep.passed:>6} | {rep.failed:>6} | {rep.total:>6} | {dur_s:>9}"
        )

    lines.append(sep)
    lines.append(
        f"{'TOTAL':<8} | {'all':<8} | {tot_pass:>6} | {tot_fail:>6} | {tot_all:>6} | {tot_ms / 1000.0:>8.2f}s"
    )

    if verbose:
        lines.append("")
        lines.append("--- All Test Cases ---")
        for rep in reports:
            for r in rep.results:
                tag = "PASS" if r.status == "pass" else "FAIL"
                lines.append(
                    f"[{tag}] T{rep.tier}/{rep.layer} {r.id} ({r.feature}) {r.name} ({r.durationMs}ms)"
                )

    failures = []
    for rep in reports:
        if rep.harnessError:
            failures.append((rep.tier, rep.layer, "HARNESS", "HARNESS", "Suite crashed", rep.harnessError))
        for r in rep.results:
            if r.status != "pass":
                failures.append((rep.tier, rep.layer, r.id, r.feature, r.name, r.error or "Assertion failed"))

    if failures:
        lines.append("")
        lines.append(f"--- Failure Diagnostics ({len(failures)}) ---")
        for tier, layer, tid, feat, name, err in failures:
            first_line = str(err).strip().splitlines()[0] if err else "Unknown error"
            lines.append(f"  [T{tier}/{layer}] {tid} ({feat}) {name}: {first_line}")
            if verbose and err and "\n" in str(err):
                for extra in str(err).strip().splitlines()[1:6]:
                    lines.append(f"      {extra}")

    return "\n".join(lines)


def emit_suite_report(report: SuiteReport, as_json: bool = False, verbose: bool = False) -> int:
    """Print suite report in JSON or text mode and return appropriate exit code."""
    if as_json:
        print(json.dumps(report.to_dict(), ensure_ascii=False))
    else:
        print(format_summary_table([report], verbose=verbose))
    if report.harnessError:
        return 2
    return 0 if report.failed == 0 else 1
