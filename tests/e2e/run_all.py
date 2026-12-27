#!/usr/bin/env python3
"""Unified 4-Tier Opaque-Box E2E Test Runner for 《1444：王冠與陰影》.

Usage:
  python3 tests/e2e/run_all.py --tier 1|2|3|4|all [--layer node|browser|all] [--json] [--verbose]

Exit codes:
  0 = All executed tests passed
  1 = One or more test assertion failures
  2 = Harness, CLI, or subprocess crash
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.e2e.lib.runner_utils import (
    SuiteReport,
    TESTS_DIR,
    format_summary_table,
    run_json_suite,
)

NODE_SUITES = {
    1: TESTS_DIR / "node" / "tier1_features.mjs",
    2: TESTS_DIR / "node" / "tier2_boundaries.mjs",
    3: TESTS_DIR / "node" / "tier3_combinations.mjs",
    4: TESTS_DIR / "node" / "tier4_scenarios.mjs",
}

BROWSER_SUITES = {
    1: TESTS_DIR / "browser" / "test_tier1_browser.py",
    2: TESTS_DIR / "browser" / "test_tier2_browser.py",
    3: TESTS_DIR / "browser" / "test_tier3_browser.py",
    4: TESTS_DIR / "browser" / "test_tier4_browser.py",
}


def parse_args(argv: List[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run CK1444 opaque-box E2E tests (Node Layer A + Playwright Layer B)."
    )
    parser.add_argument(
        "--tier",
        required=True,
        choices=["1", "2", "3", "4", "all"],
        help="Tier to execute (1, 2, 3, 4, or all)",
    )
    parser.add_argument(
        "--layer",
        default="all",
        choices=["node", "browser", "all"],
        help="Layer to execute (node, browser, or all; default: all)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output machine-readable JSON report to stdout",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Show all test cases and extended error details",
    )
    return parser.parse_args(argv)


def main(argv: List[str] | None = None) -> int:
    try:
        args = parse_args(sys.argv[1:] if argv is None else argv)
    except SystemExit as exc:
        return 2 if exc.code != 0 else 0

    tiers = [1, 2, 3, 4] if args.tier == "all" else [int(args.tier)]
    layers = ["node", "browser"] if args.layer == "all" else [args.layer]

    reports: List[SuiteReport] = []
    any_harness_error = False

    for tier in tiers:
        if "node" in layers:
            script = NODE_SUITES[tier]
            rep, is_harness_err = run_json_suite(
                ["node", str(script), "--json"],
                tier=tier,
                layer="node",
                timeout_s=90,
            )
            reports.append(rep)
            any_harness_error = any_harness_error or is_harness_err

        if "browser" in layers:
            script = BROWSER_SUITES[tier]
            rep, is_harness_err = run_json_suite(
                [sys.executable, str(script), "--json"],
                tier=tier,
                layer="browser",
                timeout_s=120,
            )
            reports.append(rep)
            any_harness_error = any_harness_error or is_harness_err

    total_passed = sum(r.passed for r in reports)
    total_failed = sum(r.failed for r in reports)
    total_tests = sum(r.total for r in reports)
    total_ms = sum(r.durationMs for r in reports)

    if any_harness_error:
        exit_code = 2
    elif total_failed > 0:
        exit_code = 1
    else:
        exit_code = 0

    if args.json:
        payload = {
            "exitCode": exit_code,
            "summary": {
                "passed": total_passed,
                "failed": total_failed,
                "total": total_tests,
                "durationMs": total_ms,
                "harnessError": any_harness_error,
            },
            "suites": [r.to_dict() for r in reports],
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print(format_summary_table(reports, verbose=args.verbose))

    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
