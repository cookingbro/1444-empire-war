"""Tier 3 — Real-Browser Cross-Feature Combinations (Layer B: Python Playwright + Chrome).

Covers B3.1 through B3.3:
- B3.1: Map mode switching + Zoom LOD + Army raise & march order
- B3.2: Foreign inspector war declaration + Wars tab + Peace modal flow
- B3.3: Province development + building construction + top HUD economy update
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.e2e.lib.browser_harness import (
    BrowserSuite,
    assert_no_browser_errors,
    finalize_browser_suite,
    is_paused,
    parse_cli_args,
    start_campaign,
)


def main() -> int:
    args = parse_cli_args()
    with BrowserSuite(tier=3) as suite:

        # B3.1: Map mode switching + Zoom LOD + Army raise & march order
        def test_b3_1() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "FRA")

                # Open Military tab and raise army
                page.click('.dock-tab[data-tab="military"]')
                page.wait_for_selector("#btn-raise-army", timeout=3000)
                page.click("#btn-raise-army")

                # Wait for army token on map and army banner
                page.wait_for_selector("#layer-armies .army-token", timeout=3000)
                page.wait_for_selector("#army-banner.show", timeout=3000)

                # Switch map modes while army is selected
                for mode in ["diplomacy", "terrain", "political"]:
                    page.click(f'.mode-btn[data-mode="{mode}"]')

                # Zoom out & back to capital
                page.click("#btn-zoom-reset")
                page.click("#btn-zoom-cap")

                # Issue march order to adjacent owned province (orleans)
                page.locator('#layer-provinces path[data-pid="orleans"]').dispatch_event("click")
                page.wait_for_selector("#layer-armies .march-line", timeout=3000)

                # Advance time briefly at Speed 5 to verify army movement runs without errors
                page.click('.speed-num[data-spd="5"]')
                if is_paused(page):
                    page.click("#btn-pause")
                page.wait_for_function(
                    "() => !document.getElementById('hud-date').textContent.includes('1444年11月11日')",
                    timeout=5000,
                )
                page.click("#btn-pause")
                assert_no_browser_errors(errors, "B3.1")

        suite.run_test(
            "B3.1",
            "F11+F12+F13",
            "Map mode switching + Zoom LOD + Army raise & march order flow",
            test_b3_1,
        )

        # B3.2: Foreign inspector war declaration + Wars tab + Peace modal flow
        def test_b3_2() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "TUR")

                # Click Byzantine Constantinople to open foreign inspector
                page.locator('#layer-provinces path[data-pid="constantinople"]').dispatch_event("click")
                page.wait_for_selector("#right-inspector.open", timeout=3000)
                page.wait_for_selector("#btn-war-claim", timeout=3000)
                page.click("#btn-war-claim")

                # Switch to Wars tab and verify war entry + Peace button appear
                page.click('.dock-tab[data-tab="wars"]')
                page.wait_for_selector("[data-peace]", timeout=3000)
                page.click("[data-peace]")

                # Verify Peace modal opens with enforce / white / surrender buttons
                page.wait_for_selector("#peace-modal-bd.open", timeout=3000)
                assert page.locator("#btn-peace-white").count() == 1, "Peace modal missing #btn-peace-white"
                assert page.locator("#btn-peace-enforce").count() == 1, "Peace modal missing #btn-peace-enforce"
                assert page.locator("#btn-peace-surrender").count() == 1, "Peace modal missing #btn-peace-surrender"

                # Sign White Peace to verify full modal resolution
                page.click("#btn-peace-white")
                page.wait_for_function(
                    "() => !document.getElementById('peace-modal-bd').classList.contains('open')",
                    timeout=3000,
                )
                assert_no_browser_errors(errors, "B3.2")

        suite.run_test(
            "B3.2",
            "F5+F13",
            "Foreign inspector war declaration -> Wars tab -> Peace modal white-peace resolution",
            test_b3_2,
        )

        # B3.3: Province development + building construction + top HUD economy update
        def test_b3_3() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")

                def read_gold() -> int:
                    txt = page.locator("#top-resources .res-pill").first.inner_text()
                    m = re.search(r"-?\d+", txt)
                    assert m, f"Could not parse gold from pill text: {txt!r}"
                    return int(m.group(0))

                gold_before = read_gold()

                # Open Venice capital inspector
                page.locator('#layer-provinces path[data-pid="venice"]').dispatch_event("click")
                page.wait_for_selector("#right-inspector.open", timeout=3000)

                # Develop province
                page.click("#btn-dev-prov")
                gold_after_dev = read_gold()
                assert gold_after_dev < gold_before, (
                    f"Gold did not decrease after developing Venice ({gold_before} -> {gold_after_dev})"
                )

                # Construct an affordable building (church Lv0->1 costs 90g)
                build_btn = page.locator('#right-inspector [data-build="church"]')
                assert build_btn.count() == 1, 'No [data-build="church"] button found in own province inspector'
                build_btn.click()
                gold_after_build = read_gold()
                assert gold_after_build < gold_after_dev, (
                    f"Gold did not decrease after building in Venice ({gold_after_dev} -> {gold_after_build})"
                )
                assert_no_browser_errors(errors, "B3.3")

        suite.run_test(
            "B3.3",
            "F6+F13",
            "Province development + building construction update inspector and top HUD treasury",
            test_b3_3,
        )

    return finalize_browser_suite(suite, args)


if __name__ == "__main__":
    raise SystemExit(main())
