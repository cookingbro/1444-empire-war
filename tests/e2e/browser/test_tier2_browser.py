"""Tier 2 — Real-Browser Boundary & Corner Cases (Layer B: Python Playwright + Chrome).

Covers B2.1 through B2.6: narrow viewport <=860px, modal-aware shortcuts, uppercase WASD,
zoom clamps, save/load during active Event modal, and XSS/HTML escaping.
"""

from __future__ import annotations

import json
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
    get_camera_transform,
    get_zoom_pct,
    is_paused,
    parse_cli_args,
    start_campaign,
)


def main() -> int:
    args = parse_cli_args()
    with BrowserSuite(tier=2) as suite:

        # B2.1: Narrow viewport 800x700 (<=860px) keeps resources visible
        def test_b2_1() -> None:
            with suite.new_page(viewport={"width": 800, "height": 700}) as (page, errors):
                start_campaign(page, "VEN")
                res_visible = page.locator("#top-resources").is_visible()
                assert res_visible, (
                    "F13: #top-resources is hidden (display:none) at 800x700 viewport (<=860px)"
                )
                pill_count = page.locator("#top-resources .res-pill").count()
                assert pill_count >= 4, f"F13: expected >= 4 resource pills visible at 800x700, got {pill_count}"
                assert_no_browser_errors(errors, "B2.1")

        suite.run_test(
            "B2.1",
            "F13",
            "Narrow viewport (800x700, <=860px) keeps #top-resources visible",
            test_b2_1,
        )

        # B2.2: Modal-aware keyboard shortcuts (Space/1-5 blocked while modal open, Escape closes modal)
        def test_b2_2() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                # Ensure game is paused
                if not is_paused(page):
                    page.click("#btn-pause")

                page.click("#btn-save-open")
                page.wait_for_selector("#save-modal-bd.open", timeout=3000)

                # Pressing Space or '5' while modal is open must NOT unpause the game
                page.keyboard.press("Space")
                page.keyboard.press("5")
                date_txt = page.locator("#hud-date").inner_text() or ""
                assert is_paused(page), (
                    f"F13: Space or '5' shortcut unpaused game while Save modal was open (date='{date_txt}')"
                )

                # Pressing Escape must close the open Save modal
                page.keyboard.press("Escape")
                is_still_open = "open" in (page.locator("#save-modal-bd").get_attribute("class") or "")
                assert not is_still_open, "F13: Escape key did not close #save-modal-bd"
                assert_no_browser_errors(errors, "B2.2")

        suite.run_test(
            "B2.2",
            "F13",
            "Modal-aware shortcuts: Space/5 blocked during Save modal, Escape closes modal",
            test_b2_2,
        )

        # B2.3: Uppercase W/A/S/D panning
        def test_b2_3() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                t_before = get_camera_transform(page)
                # Send uppercase 'W' (Shift+W / CapsLock W)
                page.keyboard.press("Shift+KeyW")
                page.keyboard.press("Shift+KeyD")
                page.wait_for_timeout(120)
                t_after = get_camera_transform(page)
                assert t_after != t_before, (
                    f"F13: uppercase W/D camera panning did not update #map-camera transform ({t_before})"
                )
                assert_no_browser_errors(errors, "B2.3")

        suite.run_test(
            "B2.3",
            "F13",
            "Uppercase W/A/S/D keys pan map camera",
            test_b2_3,
        )

        # B2.4: Zoom clamp boundaries (85% - 650%)
        def test_b2_4() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                for _ in range(20):
                    page.click("#btn-zoom-in")
                z_max = get_zoom_pct(page)
                assert z_max <= 650 and z_max >= 500, f"Zoom-in clamp unexpected: {z_max}%"

                for _ in range(25):
                    page.click("#btn-zoom-out")
                z_min = get_zoom_pct(page)
                assert z_min >= 85 and z_min <= 110, f"Zoom-out clamp unexpected: {z_min}%"

                t_now = get_camera_transform(page)
                assert "NaN" not in t_now, f"NaN found in camera transform: {t_now}"
                assert_no_browser_errors(errors, "B2.4")

        suite.run_test(
            "B2.4",
            "F11",
            "Zoom clamp boundaries enforced cleanly (85%..650%) with zero NaN transforms",
            test_b2_4,
        )

        # B2.5: Save/Load during active Event modal via localStorage + real UI load
        def test_b2_5() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                # Save a clean slot 1 first via real UI
                page.click("#btn-save-open")
                page.wait_for_selector("#save-modal-bd.open", timeout=3000)
                page.click('[data-save-slot="1"]')

                # Inject a documented built-in JSON-safe pendingEvent (vassal_ultimatum)
                # whose choice 0 ('compromise') deterministically deducts 120 gold & 80 prestige
                injected = page.evaluate(
                    """() => {
                        const raw = localStorage.getItem('ck1444_slot_1');
                        if (!raw) return false;
                        const slot = JSON.parse(raw);
                        const stateObj = slot.state || slot;
                        stateObj.pendingEvent = {
                            id: 'vassal_ultimatum',
                            category: '封臣派系最後通牒',
                            title: '封臣派系最後通牒：減稅請願',
                            text: '不滿的貴族威脅起兵叛亂，除非你做出讓步。',
                            params: {},
                            choices: [
                                {
                                    label: '妥協讓步',
                                    effectText: '王權 -1，金幣 -120，威望 -80，封臣好感 +32',
                                    actionKey: 'compromise'
                                },
                                {
                                    label: '堅決鎮壓',
                                    effectText: '爆發內戰',
                                    actionKey: 'crush'
                                }
                            ]
                        };
                        localStorage.setItem('ck1444_slot_1', JSON.stringify(slot));
                        return true;
                    }"""
                )
                assert injected, "Failed to inject JSON-safe vassal_ultimatum pendingEvent into ck1444_slot_1"

                # Load slot 1 through the open Save/Load UI modal
                page.click('[data-load-slot="1"]', timeout=3000)

                page.wait_for_selector("#event-modal-bd.open", timeout=4000)
                assert "最後通牒" in (page.locator("#ev-title").inner_text() or ""), (
                    "Event modal title did not render after loading save with pendingEvent"
                )

                def read_gold() -> int:
                    txt = page.locator("#top-resources .res-pill").first.inner_text()
                    m = re.search(r"-?\d+", txt)
                    assert m, f"Could not parse gold from #top-resources pill: {txt!r}"
                    return int(m.group(0))

                gold_before = read_gold()

                # Click choice 0 ('compromise') and verify BOTH modal closure AND real state mutation
                page.click('.pm-choice[data-ev-c="0"]')
                page.wait_for_function(
                    "() => !document.getElementById('event-modal-bd').classList.contains('open')",
                    timeout=3000,
                )
                gold_after = read_gold()
                assert gold_after < gold_before, (
                    f"F5: resolving deserialized vassal_ultimatum choice 0 silently no-oped "
                    f"(treasury unchanged: {gold_before} -> {gold_after}; closure-loss bug)"
                )
                assert_no_browser_errors(errors, "B2.5")

        suite.run_test(
            "B2.5",
            "F5",
            "Save/Load during active pendingEvent restores Event modal and resolves choice cleanly",
            test_b2_5,
        )

        # B2.6: XSS / HTML escaping probe
        def test_b2_6() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                page.click("#btn-save-open")
                page.wait_for_selector("#save-modal-bd.open", timeout=3000)
                page.click('[data-save-slot="1"]')

                # Craft a malicious XSS payload in saved realm/ruler name
                payload = '<img src=x onerror="window.__xss_triggered=1">威尼斯惡意測試'
                page.evaluate(
                    """(xss) => {
                        const slot = JSON.parse(localStorage.getItem('ck1444_slot_1'));
                        const stateObj = slot.state || slot;
                        stateObj.realms.VEN.ruler = xss;
                        stateObj.realms.VEN.name = xss;
                        localStorage.setItem('ck1444_slot_1', JSON.stringify(slot));
                    }""",
                    payload,
                )

                page.click('[data-load-slot="1"]', timeout=3000)
                page.wait_for_selector("#game-root.active", timeout=4000)
                page.wait_for_timeout(150)

                triggered = page.evaluate("() => Boolean(window.__xss_triggered)")
                assert not triggered, "F13: XSS payload executed via unescaped innerHTML!"

                # Also verify no injected <img src="x"> element exists in HUD or dock
                injected_imgs = page.locator('#top-bar img[src="x"], #left-dock img[src="x"]').count()
                assert injected_imgs == 0, "F13: unescaped <img src=x> DOM node injected into UI"
                assert_no_browser_errors(errors, "B2.6")

        suite.run_test(
            "B2.6",
            "F13",
            "XSS / HTML escaping prevents script execution from crafted save data",
            test_b2_6,
        )

    return finalize_browser_suite(suite, args)


if __name__ == "__main__":
    raise SystemExit(main())
