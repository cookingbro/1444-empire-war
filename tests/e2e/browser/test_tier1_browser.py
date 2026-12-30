"""Tier 1 — Real-Browser Feature Coverage (Layer B: Python Playwright + Chrome).

Covers B1.1 through B1.9 against file:///home/antigravity/ck1444/index.html.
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
    get_camera_transform,
    get_zoom_pct,
    is_paused,
    parse_cli_args,
    start_campaign,
)
from tests.e2e.lib.runner_utils import INDEX_HTML


def main() -> int:
    args = parse_cli_args()
    with BrowserSuite(tier=1) as suite:

        # B1.1: Standalone index.html integrity
        def test_b1_1() -> None:
            html = INDEX_HTML.read_text(encoding="utf-8")
            assert len(html) > 100_000, f"F15: index.html too small ({len(html)} bytes)"

            unreplaced = re.findall(r"/\*__[A-Z0-9_]+__\*/", html)
            assert not unreplaced, f"F15: unreplaced placeholders found: {unreplaced}"

            ext_refs = re.findall(r"""(?:src|href)\s*=\s*["']https?://""", html, re.IGNORECASE)
            assert not ext_refs, f"F15: external http(s) asset dependencies found ({len(ext_refs)})"

            assert not re.search(r"<audio\b", html, re.IGNORECASE), (
                "F15: <audio> tag present; BGM must remain deferred"
            )

            stale_51 = re.findall(r"51\s*[國個]", html)
            assert not stale_51, (
                f"F4: stale '51 國'/'51 個' realm count text found in index.html ({len(stale_51)} hits)"
            )

        suite.run_test(
            "B1.1",
            "F4+F15",
            "Standalone index.html integrity: zero placeholders, zero external refs, no BGM, 57 realms",
            test_b1_1,
        )

        # B1.2: Clean boot & Title Screen + Free-Pick 57 realms
        def test_b1_2() -> None:
            with suite.new_page() as (page, errors):
                assert page.locator("#title-screen").is_visible(), "Title screen not visible on boot"
                cards = page.locator(".scenario-card[data-pick]").count()
                assert cards >= 16, f"Expected >= 16 featured scenario cards, got {cards}"

                page.click("#tab-freepick")
                page.wait_for_selector("#fp-provs path", timeout=5000)
                fp_paths = page.locator("#fp-provs path").count()
                assert fp_paths >= 106, f"Expected >=106 Free-Pick province paths, got {fp_paths}"

                realm_count = page.evaluate(
                    "() => new Set((window.__CK1444_MAP__?.provinces || []).map(p => p.realm)).size"
                )
                assert realm_count >= 57, f"Expected >=57 unique realms in Free-Pick map, got {realm_count}"

                # Interactively click a Free-Pick province path (rhodes -> Knights / 醫院騎士團)
                # and verify the DOM selection preview updates accordingly
                clicked_rhodes = page.evaluate(
                    """() => {
                        const direct = document.querySelector('#fp-provs path[data-pid="rhodes"]');
                        if (direct) {
                            direct.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                            return true;
                        }
                        const provs = window.__CK1444_MAP__?.provinces || [];
                        const idx = provs.findIndex(p => p.id === 'rhodes');
                        const paths = document.querySelectorAll('#fp-provs path');
                        if (idx >= 0 && paths[idx]) {
                            paths[idx].dispatchEvent(new MouseEvent('click', { bubbles: true }));
                            return true;
                        }
                        return false;
                    }"""
                )
                assert clicked_rhodes, "Could not locate/click Free-Pick province path for rhodes"
                picked_summary = (page.locator("#title-picked-summary").inner_text() or "").strip()
                fp_info = (page.locator(".freepick-info").inner_text() or "").strip()
                assert "醫院騎士團" in picked_summary, (
                    f"Free-Pick click on rhodes did not update #title-picked-summary: {picked_summary!r}"
                )
                assert "醫院騎士團" in fp_info, (
                    f"Free-Pick click on rhodes did not update .freepick-info: {fp_info!r}"
                )
                assert_no_browser_errors(errors, "B1.2")

        suite.run_test(
            "B1.2",
            "F4+F11",
            "Clean boot, Title Screen featured cards, Free-Pick 106 provinces / 57 realms, zero errors",
            test_b1_2,
        )

        # B1.3: Campaign start & Map rendering (incl. no feDropShadow on #layer-provinces)
        def test_b1_3() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                prov_count = page.locator("#layer-provinces path[data-pid]").count()
                assert prov_count >= 106, f"Expected >=106 rendered provinces, got {prov_count}"

                # F11: #layer-provinces must NOT use heavy filter="url(#land-shadow)"
                lp_filter = page.locator("#layer-provinces").get_attribute("filter") or ""
                assert "land-shadow" not in lp_filter, (
                    f"F11: #layer-provinces still has heavy SVG filter='{lp_filter}'"
                )

                pills = page.locator("#top-resources .res-pill").count()
                assert pills >= 5, f"Expected >= 5 resource pills in #top-resources, got {pills}"
                assert_no_browser_errors(errors, "B1.3")

        suite.run_test(
            "B1.3",
            "F11",
            "Campaign start (VEN), 106 SVG provinces, no feDropShadow on #layer-provinces, HUD pills",
            test_b1_3,
        )

        # B1.4: Smooth pan/zoom & LOD
        def test_b1_4() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                z0 = get_zoom_pct(page)
                t0 = get_camera_transform(page)
                assert 85 <= z0 <= 650, f"Initial zoom out of bounds: {z0}%"

                page.click("#btn-zoom-in")
                page.wait_for_function(
                    f"() => parseInt(document.getElementById('zoom-pct').textContent) > {z0}",
                    timeout=3000,
                )
                z_in = get_zoom_pct(page)
                assert z_in > z0, f"Zoom in failed: {z0}% -> {z_in}%"
                assert get_camera_transform(page) != t0, "Camera transform did not change on zoom-in"

                # Zoom out to trigger realm-level LOD
                page.click("#btn-zoom-reset")
                page.wait_for_function(
                    "() => parseInt(document.getElementById('zoom-pct').textContent) <= 130",
                    timeout=3000,
                )
                realm_labels = page.locator("#layer-labels .realm-label").count()
                assert realm_labels > 0, "Expected .realm-label elements when zoomed out"

                # Focus capital (>= 155% -> province-level LOD)
                page.click("#btn-zoom-cap")
                page.wait_for_function(
                    "() => parseInt(document.getElementById('zoom-pct').textContent) >= 150",
                    timeout=3000,
                )
                prov_labels = page.locator("#layer-labels .prov-label").count()
                assert prov_labels > 0, "Expected .prov-label elements when zoomed in on capital"
                assert_no_browser_errors(errors, "B1.4")

        suite.run_test(
            "B1.4",
            "F11+F12",
            "Smooth pan/zoom controls & semantic LOD (realm-label vs prov-label)",
            test_b1_4,
        )

        # B1.5: 5 map modes + Map Mode Legend
        def test_b1_5() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                modes = ["political", "diplomacy", "religion", "economy", "terrain"]
                fills_seen = set()
                for mode in modes:
                    btn = page.locator(f'.mode-btn[data-mode="{mode}"]')
                    assert btn.count() == 1, f"Missing map mode button for {mode}"
                    btn.click()
                    assert "active" in (btn.get_attribute("class") or ""), f"Mode {mode} did not become .active"
                    fill = page.locator('#layer-provinces path[data-pid="paris"]').get_attribute("fill")
                    if fill:
                        fills_seen.add(fill)

                assert len(fills_seen) >= 3, f"Map mode switching did not change province fills ({fills_seen})"

                # F12: Map Mode Legend must be present and visible
                legend = page.locator("#map-legend, #map-mode-legend, [data-map-legend], .map-legend")
                assert legend.count() > 0 and legend.first.is_visible(), (
                    "F12: visible Map Mode Legend element (#map-legend / .map-legend) missing"
                )
                assert_no_browser_errors(errors, "B1.5")

        suite.run_test(
            "B1.5",
            "F12",
            "All 5 map modes update active state & fills + visible Map Mode Legend",
            test_b1_5,
        )

        # B1.6: Left dock tabs & Right province/foreign inspector
        def test_b1_6() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                tabs = ["ruler", "military", "vassals", "intrigue", "wars", "chronicle"]
                for tab in tabs:
                    tbtn = page.locator(f'.dock-tab[data-tab="{tab}"]')
                    assert tbtn.count() == 1, f"Missing dock tab {tab}"
                    tbtn.click()
                    body_txt = (page.locator("#dock-body").inner_text() or "").strip()
                    assert len(body_txt) > 5, f"Dock body empty for tab {tab}"

                # Collapse & expand dock
                page.click("#dock-toggle-btn")
                assert "collapsed" in (page.locator("#left-dock").get_attribute("class") or "")
                page.click("#dock-toggle-btn")
                assert "collapsed" not in (page.locator("#left-dock").get_attribute("class") or "")

                # Click own province (venice) -> inspector opens with #btn-dev-prov
                page.locator('#layer-provinces path[data-pid="venice"]').dispatch_event("click")
                page.wait_for_selector("#right-inspector.open", timeout=3000)
                assert page.locator("#btn-dev-prov").count() == 1, "Own province inspector missing #btn-dev-prov"

                # Click foreign province (constantinople) -> inspector opens with war/diplomacy controls
                page.locator('#layer-provinces path[data-pid="constantinople"]').dispatch_event("click")
                page.wait_for_selector("#right-inspector.open", timeout=3000)
                assert page.locator("#btn-marry, #btn-war-claim, #btn-war-nocb, #btn-war-holy").count() >= 1, (
                    "Foreign province inspector missing diplomacy/war buttons"
                )
                assert_no_browser_errors(errors, "B1.6")

        suite.run_test(
            "B1.6",
            "F13",
            "All 6 left dock tabs, dock collapse/expand, own & foreign province inspector",
            test_b1_6,
        )

        # B1.7: Time controls & real-time ticking
        def test_b1_7() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                initial_date = (page.locator("#hud-date").inner_text() or "").strip()
                assert "1444年11月11日" in initial_date, f"Unexpected initial date: {initial_date}"

                # Select Speed 3 and unpause if still paused
                page.click('.speed-num[data-spd="3"]')
                if is_paused(page):
                    page.click("#btn-pause")

                page.wait_for_function(
                    "() => !document.getElementById('hud-date').textContent.includes('1444年11月11日')",
                    timeout=5000,
                )
                # Pause again cleanly
                page.click("#btn-pause")
                assert_no_browser_errors(errors, "B1.7")

        suite.run_test(
            "B1.7",
            "F11",
            "Time controls (Speed 5 & Pause) advance in-game date cleanly",
            test_b1_7,
        )

        # B1.8: Save / Load roundtrip via UI
        def test_b1_8() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                page.click("#btn-save-open")
                page.wait_for_selector("#save-modal-bd.open", timeout=3000)
                page.click('[data-save-slot="1"]')

                # Return to title menu & verify load button is visible
                page.click("#btn-return-menu")
                page.wait_for_selector("#title-screen", state="visible", timeout=4000)
                assert page.locator("#btn-title-load").is_visible(), "#btn-title-load not visible after saving"

                page.click("#btn-title-load")
                page.wait_for_selector("#save-modal-bd.open", timeout=3000)
                page.click('[data-load-slot="1"]', timeout=3000)
                page.wait_for_selector("#game-root.active", timeout=5000)

                realm_title = page.locator("#hud-realm-name").inner_text()
                assert "威尼斯" in realm_title, f"Loaded realm mismatch: {realm_title}"
                assert_no_browser_errors(errors, "B1.8")

        suite.run_test(
            "B1.8",
            "F5+F13",
            "Save/Load UI roundtrip restores realm and campaign state via localStorage",
            test_b1_8,
        )

        # B1.9: M3 CK UI presence (Alerts banner, Lifestyle/Contract/HRE/Papacy controls, Traditional Chinese sea titles)
        def test_b1_9() -> None:
            with suite.new_page() as (page, errors):
                start_campaign(page, "HAB")

                # 1. Alerts banner (F13)
                alerts = page.locator("#alerts-banner, #issues-banner, [data-alerts], .alerts-banner")
                assert alerts.count() > 0, "F13: CK3 Issues/Alerts banner container missing from DOM"

                # 2. Traditional Chinese sea titles on map (F12)
                svg_text = page.locator("#world-svg").text_content()
                sea_titles = ["地中海", "黑海", "波羅的海", "大西洋", "北海", "亞得里亞海"]
                found_seas = [s for s in sea_titles if s in svg_text]
                assert len(found_seas) >= 2, (
                    f"F12: Traditional Chinese sea titles missing on SVG map (found {found_seas})"
                )

                # 3. Lifestyle / Contract / HRE / Papacy UI controls (F14)
                page.click('.dock-tab[data-tab="ruler"]')
                ruler_html = page.locator("#dock-body").inner_html()
                has_lifestyle = bool(re.search(r"lifestyle|生活方式|重心|天賦|專精", ruler_html, re.IGNORECASE))
                has_hre_or_papacy = bool(re.search(r"hre|神聖羅馬|選帝侯|教廷|教宗|絕罰", ruler_html, re.IGNORECASE))

                page.click('.dock-tab[data-tab="vassals"]')
                vassals_html = page.locator("#dock-body").inner_html()
                has_contracts = bool(re.search(r"contract|契約|稅率|徵召義務", vassals_html, re.IGNORECASE))

                missing_ui = []
                if not has_lifestyle:
                    missing_ui.append("Lifestyle")
                if not has_contracts:
                    missing_ui.append("Feudal Contracts")
                if not has_hre_or_papacy:
                    missing_ui.append("HRE/Papacy")
                assert not missing_ui, f"F14: missing new CK mechanic UI controls: {', '.join(missing_ui)}"
                assert_no_browser_errors(errors, "B1.9")

        suite.run_test(
            "B1.9",
            "F12+F13+F14",
            "M3 CK UI presence: Alerts banner, Traditional Chinese sea titles, Lifestyle/Contract/HRE controls",
            test_b1_9,
        )

    return finalize_browser_suite(suite, args)


if __name__ == "__main__":
    raise SystemExit(main())
