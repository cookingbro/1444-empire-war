"""Tier 4 — Real-Browser 1444 Playable Campaign Smoke Scenarios (Layer B: Playwright + Chrome).

Covers B4.1: Multi-realm live browser smoke scenarios for VEN, TUR, FRA, TEU, FLO.
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.e2e.lib.browser_harness import (
    BrowserSuite,
    assert_no_browser_errors,
    finalize_browser_suite,
    get_camera_transform,
    is_paused,
    parse_cli_args,
    start_campaign,
)


SCENARIO_REALMS = [
    ("VEN", "威尼斯"),
    ("TUR", "鄂圖曼"),
    ("FRA", "法蘭西"),
    ("TEU", "條頓"),
    ("FLO", "佛羅倫斯"),
]


def main() -> int:
    args = parse_cli_args()
    with BrowserSuite(tier=4) as suite:

        def test_b4_1() -> None:
            for rid, expected_substr in SCENARIO_REALMS:
                with suite.new_page() as (page, errors):
                    start_campaign(page, rid)

                    # Verify realm title and portrait loaded with naturalWidth > 0
                    title_txt = page.locator("#hud-realm-name").inner_text() or ""
                    assert expected_substr in title_txt, (
                        f"{rid}: expected '{expected_substr}' in #hud-realm-name, got '{title_txt}'"
                    )
                    portrait_ok = page.evaluate(
                        """() => {
                            const img = document.getElementById('hud-portrait-img');
                            return Boolean(img && img.complete && img.naturalWidth > 0);
                        }"""
                    )
                    assert portrait_ok, f"{rid}: #hud-portrait-img failed to load (naturalWidth === 0)"

                    # Verify capital focus transform is valid
                    tf = get_camera_transform(page)
                    assert "translate(" in tf and "NaN" not in tf, f"{rid}: invalid camera transform '{tf}'"

                    # Run live at Speed 3 until at least ~10 days pass
                    page.click('.speed-num[data-spd="3"]')
                    if is_paused(page):
                        page.click("#btn-pause")

                    page.wait_for_function(
                        """() => {
                            const txt = document.getElementById('hud-date')?.textContent || '';
                            const m = txt.match(/(\\d+)年(\\d+)月(\\d+)日/);
                            if (!m) return false;
                            const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
                            return (y > 1444) || (mo > 11) || (d >= 20);
                        }""",
                        timeout=8000,
                    )

                    # Pause cleanly and verify zero console/page errors
                    if not is_paused(page):
                        page.click("#btn-pause")
                    assert_no_browser_errors(errors, f"B4.1:{rid}")

        suite.run_test(
            "B4.1",
            "F4+F11+F15",
            "Live browser campaign smoke across 5 key 1444 realms (VEN, TUR, FRA, TEU, FLO) at Speed 5",
            test_b4_1,
        )

    return finalize_browser_suite(suite, args)


if __name__ == "__main__":
    raise SystemExit(main())
