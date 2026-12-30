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
                page.keyboard.press("3")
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

        def test_b2_7():
            with suite.new_page() as (page, errors):
                start_campaign(page, "FRA")
                # 1. Economy breakdown popover
                page.click("#res-gold-pill", timeout=3000)
                page.wait_for_selector("#eco-popover.open", timeout=3000)
                eco_txt = page.locator("#eco-popover").inner_text()
                assert "國庫月度收支明細" in eco_txt and "每月淨結餘" in eco_txt, "Economy popover missing breakdown text"

                # 2. Council task in ruler tab
                page.click('[data-c="steward"][data-t="dev"]', timeout=3000)
                assert page.locator('[data-c="steward"][data-t="dev"].active').count() == 1, "Council task did not activate"

                # 3. Raise army -> split -> merge
                page.click('.dock-tab[data-tab="military"]', timeout=3000)
                page.click("#btn-raise-army", timeout=3000)
                page.wait_for_selector("#btn-split-army", state="visible", timeout=3000)
                page.click("#btn-split-army", timeout=3000)
                page.wait_for_selector("#btn-merge-army", state="visible", timeout=3000)
                assert page.locator("[data-focus-army]").count() == 2, "Split army did not produce 2 armies"
                page.click("#btn-merge-army", timeout=3000)
                page.wait_for_timeout(120)
                assert page.locator("[data-focus-army]").count() == 1, "Merge armies did not consolidate back to 1"

                # 4. March preview in province tooltip while army is selected
                page.locator(".prov-path").first.dispatch_event("mouseenter")
                page.wait_for_timeout(100)
                assert page.locator("#map-tooltip .march-preview-box").count() == 1, "March preview missing in tooltip"

                # 5. Hooks card in intrigue tab
                page.click('.dock-tab[data-tab="intrigue"]', timeout=3000)
                intrigue_txt = page.locator("#dock-body").inner_text()
                assert "掌握的把柄" in intrigue_txt, "Hooks card missing in intrigue tab"

                assert_no_browser_errors(errors, "B2.7")

        suite.run_test(
            "B2.7",
            "UI-P1",
            "Phase 1 UI upgrade: economy popover, council task, split/merge armies, march preview, hooks",
            test_b2_7,
        )

        def test_b2_8():
            with suite.new_page() as (page, errors):
                start_campaign(page, "FRA")
                page.click('.dock-tab[data-tab="military"]', timeout=3000)
                page.click("#btn-raise-army", timeout=3000)
                page.wait_for_selector("#army-banner.show", timeout=3000)

                # Reset perf counters after army raise
                page.evaluate("() => { window.__ckPerf.previewCalcCount = 0; window.__ckPerf.previewRedraws = 0; }")

                # Pick two distinct non-capital provinces (e.g. normandy and lyon)
                prov1 = page.locator('.prov-path[data-pid="normandy"]')
                prov2 = page.locator('.prov-path[data-pid="lyon"]')

                # Hover prov1 and move mouse multiple times inside the same province
                prov1.dispatch_event("mouseenter")
                for i in range(6):
                    prov1.dispatch_event("mousemove", {"clientX": 400 + i * 2, "clientY": 350 + i})
                prov1.dispatch_event("mouseenter")
                page.wait_for_timeout(80)

                perf1 = page.evaluate("() => ({ ...window.__ckPerf })")
                assert perf1["previewCalcCount"] == 1, f"Expected 1 previewCalcCount on same province, got {perf1}"
                assert perf1["previewRedraws"] == 1, f"Expected 1 previewRedraws on same province, got {perf1}"
                tt1 = page.locator("#map-tooltip .march-preview-box").inner_text()
                assert "預計" in tt1 and "天" in tt1 and "站" in tt1, f"Tooltip missing march preview details: {tt1}"

                # Move to a second province -> should trigger exactly 1 more calc & redraw
                prov2.dispatch_event("mouseenter")
                prov2.dispatch_event("mousemove", {"clientX": 460, "clientY": 420})
                page.wait_for_timeout(80)

                perf2 = page.evaluate("() => ({ ...window.__ckPerf })")
                assert perf2["previewCalcCount"] == 2, f"Expected 2 previewCalcCount after moving province, got {perf2}"
                assert perf2["previewRedraws"] == 2, f"Expected 2 previewRedraws after moving province, got {perf2}"
                assert page.locator("#layer-march-preview .march-preview-line").count() == 1, "Preview dashed line missing"
                assert_no_browser_errors(errors, "B2.8")

        suite.run_test(
            "B2.8",
            "P2B",
            "March preview dirty-check caches same-province hover and redraws only on province change",
            test_b2_8,
        )

        def test_b2_9():
            with suite.new_page() as (page, errors):
                # 1. Initial load: no errors, AudioDirector locked & idle
                page.wait_for_selector("#title-screen", timeout=4000)
                st0 = page.evaluate("() => window.__ckAudio.getState()")
                assert st0["unlocked"] is False, f"Expected unlocked=False before gesture, got {st0}"

                # 2. First user click unlocks AudioDirector & switches culture region
                page.click('[data-pick="BYZ"]', timeout=3000)
                st_byz = page.evaluate("() => window.__ckAudio.getState()")
                assert st_byz["unlocked"] is True, f"Expected unlocked=True after click, got {st_byz}"
                assert st_byz["activeRegion"] == "byzantine", f"Expected byzantine for BYZ, got {st_byz}"

                page.click('[data-pick="TUR"]', timeout=3000)
                st_tur = page.evaluate("() => window.__ckAudio.getState()")
                assert st_tur["activeRegion"] == "turkic_steppe", f"Expected turkic_steppe for TUR, got {st_tur}"

                # 3. Start campaign as FRA -> western_europe, then test mute/volume persistence
                page.click('[data-pick="FRA"]', timeout=3000)
                page.click("#btn-start-game", timeout=3000)
                page.wait_for_selector("#game-root.active", timeout=4000)
                st_fra = page.evaluate("() => window.__ckAudio.getState()")
                assert st_fra["activeRegion"] == "western_europe", f"Expected western_europe for FRA, got {st_fra}"

                # Set volume=0.72 and mute=True, then reload and verify persistence
                page.evaluate("() => { window.__ckAudio.setVolume(0.72); window.__ckAudio.setMuted(true); }")
                page.reload(wait_until="domcontentloaded")
                page.wait_for_selector("#title-screen", timeout=4000)
                st_reload = page.evaluate("() => window.__ckAudio.getState()")
                assert st_reload["muted"] is True, f"Expected muted=True after reload, got {st_reload}"
                assert abs(st_reload["volume"] - 0.72) < 0.02, f"Expected volume~0.72 after reload, got {st_reload}"

                # 4. Simulate track ended -> enters silence gap
                page.evaluate("() => { window.__ckAudio.setMuted(false); window.__ckAudio.unlock(); }")
                st_gap = page.evaluate("() => window.__ckAudio.simulateTrackEnded()")
                assert st_gap["inSilenceGap"] is True and st_gap["state"] == "silence", f"Expected silence gap, got {st_gap}"

                assert_no_browser_errors(errors, "B2.9")

        suite.run_test(
            "B2.9",
            "P2C",
            "AudioDirector: autoplay unlock, culture region switching, localStorage persistence, silence gap",
            test_b2_9,
        )

        def test_b2_10():
            with suite.new_page() as (page, errors):
                start_campaign(page, "FRA")
                # 1. March preview cleanup on cancel & SVG mouseleave
                page.click('.dock-tab[data-tab="military"]', timeout=3000)
                page.click("#btn-raise-army", timeout=3000)
                page.wait_for_selector("#army-banner.show", timeout=3000)
                page.locator('.prov-path[data-pid="lyon"]').dispatch_event("mouseenter")
                page.wait_for_timeout(80)
                assert page.locator("#layer-march-preview .march-preview-line").count() == 1, "Preview line not drawn"
                page.locator("#world-svg").dispatch_event("mouseleave")
                page.wait_for_timeout(60)
                assert page.locator("#layer-march-preview .march-preview-line").count() == 0, "Preview ghost remained after mouseleave"

                page.locator('.prov-path[data-pid="lyon"]').dispatch_event("mouseenter")
                page.wait_for_timeout(80)
                assert page.locator("#layer-march-preview .march-preview-line").count() == 1, "Preview line not redrawn"
                page.keyboard.press("Escape")
                page.wait_for_timeout(60)
                assert page.locator("#layer-march-preview .march-preview-line").count() == 0, "Preview ghost remained after Escape"

                # Re-select army to verify cancel button & edge tooltip viewport clamping
                page.click("#btn-select-army", timeout=3000)
                page.locator('.prov-path[data-pid="lyon"]').dispatch_event("mouseenter")
                page.locator('.prov-path[data-pid="lyon"]').dispatch_event("mousemove", {"clientX": 1435, "clientY": 895})
                page.wait_for_timeout(80)
                tt_box = page.locator("#map-tooltip").bounding_box()
                assert tt_box is not None, "Tooltip bounding box missing"
                assert tt_box["x"] >= 0 and tt_box["y"] >= 0, f"Tooltip clipped top/left: {tt_box}"
                assert tt_box["x"] + tt_box["width"] <= 1440 and tt_box["y"] + tt_box["height"] <= 900, f"Tooltip overflowed viewport: {tt_box}"

                page.click("#btn-cancel-army", timeout=3000)
                page.wait_for_timeout(60)
                assert page.locator("#layer-march-preview .march-preview-line").count() == 0, "Preview ghost remained after cancel army"

                # 2. Hook strong/weak distinction & consequence preview in intrigue tab
                page.click('.dock-tab[data-tab="intrigue"]', timeout=3000)
                intrigue_txt = page.locator("#dock-body").inner_text()
                assert "弱把柄" in intrigue_txt and "強把柄" in intrigue_txt, f"Hook distinction missing: {intrigue_txt}"

                # 3. Battle receipt persists until manually closed with X
                page.evaluate("() => window.__ckBattleReceipt.showMockReceipt('巴黎')")
                page.wait_for_timeout(250)
                assert page.evaluate("() => window.__ckBattleReceipt.isOpen() && window.__ckBattleReceipt.isReceipt()"), "Battle receipt vanished automatically"
                assert "戰果回執" in page.locator("#battle-panel").inner_text(), "Battle receipt text missing"
                page.click("#btn-close-battle", timeout=3000)
                page.wait_for_timeout(60)
                assert not page.evaluate("() => window.__ckBattleReceipt.isOpen()"), "Battle receipt failed to close on X"

                assert_no_browser_errors(errors, "B2.10")

        suite.run_test(
            "B2.10",
            "P2.5A",
            "UX polish: march preview ghost cleanup, hook strong/weak cues, battle outcome receipt persistence",
            test_b2_10,
        )

        def test_b2_11():
            with suite.new_page() as (page, errors):
                start_campaign(page, "FRA")

                # 1. Trigger Act 1
                res1 = page.evaluate("() => window.__ckEvents.triggerEventById('evt_ledger_act1_whisper')")
                assert res1["ok"], f"Failed to trigger act 1: {res1}"
                page.wait_for_selector("#event-modal.open", timeout=3000)

                title1 = page.locator("#ce-title").inner_text()
                body1 = page.locator("#ce-body").inner_text()
                assert title1 == "帳房裡的兩本花名冊", f"Unexpected act1 title: {title1}"
                assert "{{actor." not in body1 and "{{realm." not in body1, f"Unresolved template token in body: {body1}"
                assert "⏸" in page.locator("#hud-date").inner_text(), "Game did not auto-pause on event modal"

                hook_btn = page.locator('[data-ce-opt="opt_leverage_existing_hook"]')
                assert hook_btn.count() == 1 and hook_btn.is_disabled(), "opt_leverage_existing_hook should be locked/disabled"
                assert "把柄" in hook_btn.inner_text(), "Locked hint missing on hook option"

                # 2. Choose opt_investigate_quietly (-25 gold)
                gold_before = int(page.locator("#res-gold-pill .res-val").inner_text())
                act1_steward = page.evaluate("() => window.__ckEvents.getState().activeEvent.actors.steward.id")
                page.click('[data-ce-opt="opt_investigate_quietly"]', timeout=3000)
                page.wait_for_timeout(80)
                assert page.locator("#event-modal.open").count() == 0, "Act 1 modal did not close"
                gold_after = int(page.locator("#res-gold-pill .res-val").inner_text())
                assert gold_before - gold_after == 25, f"Expected -25 gold, got {gold_before} -> {gold_after}"
                st1 = page.evaluate("() => window.__ckEvents.getState()")
                assert "flag_ledger_active" in st1["flags"], f"flag_ledger_active missing: {st1}"
                assert any(x["eventId"] == "evt_ledger_act2_confrontation" for x in st1["scheduledEvents"]), "Act 2 not scheduled"

                # 3. Flush scheduled -> Act 2
                page.evaluate("() => window.__ckEvents.flushScheduledEvents()")
                page.wait_for_selector("#event-modal.open", timeout=3000)
                act2_steward = page.evaluate("() => window.__ckEvents.getState().activeEvent.actors.steward.id")
                assert act2_steward == act1_steward, f"Inherited steward mismatch: {act2_steward} != {act1_steward}"
                rep_btn = page.locator('[data-ce-opt="opt_double_reparation"]')
                assert rep_btn.count() == 1 and rep_btn.is_disabled(), "opt_double_reparation should be locked without hard evidence"

                page.click('[data-ce-opt="opt_seize_strong_hook"]', timeout=3000)
                page.wait_for_timeout(80)
                st2 = page.evaluate("() => window.__ckEvents.getState()")
                assert any(x["eventId"] == "evt_ledger_act3_reckoning" for x in st2["scheduledEvents"]), "Act 3 not scheduled"

                # 4. Flush scheduled -> Act 3
                page.evaluate("() => window.__ckEvents.flushScheduledEvents()")
                page.wait_for_selector("#event-modal.open", timeout=3000)
                reform_btn = page.locator('[data-ce-opt="opt_deploy_strong_hook_reforms"]')
                assert reform_btn.count() == 1 and not reform_btn.is_disabled(), "opt_deploy_strong_hook_reforms should be unlocked with strong hook"
                reform_btn.click(timeout=3000)
                page.wait_for_timeout(80)

                st3 = page.evaluate("() => window.__ckEvents.getState()")
                assert "flag_ledger_active" not in st3["flags"] and "flag_ledger_resolved" in st3["flags"], f"Final flags invalid: {st3['flags']}"

                # Verify tax modifier appears in #eco-popover
                page.click("#res-gold-pill", timeout=3000)
                page.wait_for_selector("#eco-popover.open", timeout=3000)
                eco_txt = page.locator("#eco-popover").inner_text()
                assert "王室清丈核稅" in eco_txt, f"Expected 王室清丈核稅 in economy popover, got: {eco_txt}"

                assert_no_browser_errors(errors, "B2.11")

        suite.run_test(
            "B2.11",
            "P3A",
            "Data-driven 3-act Double Ledger event chain, actor inheritance, hooks & economy modifier",
            test_b2_11,
        )

        def test_b2_12():
            with suite.new_page() as (page, errors):
                page.wait_for_selector('[data-pick="ENG"]', timeout=4000)
                page.click('[data-pick="ENG"]', timeout=3000)
                page.click("#btn-start-game", timeout=3000)
                page.wait_for_selector("#game-root.active", timeout=4000)

                assert "英格蘭王國" in page.locator("#hud-realm-name").inner_text(), "HUD realm name missing 英格蘭王國"
                assert "亨利六世" in page.locator("#hud-ruler-sub").inner_text(), "HUD ruler missing 亨利六世"
                assert page.locator('#layer-provinces path[data-pid="london"].player-own').count() == 1, "London not rendered as player-own"
                nat_w = page.evaluate("() => document.getElementById('hud-portrait-img')?.naturalWidth || 0")
                assert nat_w > 0, f"Henry VI portrait failed to load (naturalWidth={nat_w})"
                assert_no_browser_errors(errors, "B2.12")

        suite.run_test(
            "B2.12",
            "ENG",
            "1444 Kingdom of England featured start, London territory, Henry VI portrait loaded cleanly",
            test_b2_12,
        )

        def test_b2_13():
            with suite.new_page() as (page, errors):
                # Load without ?skipIntro=1 to test full intro overlay flow
                raw_url = page.url.split("?")[0]
                page.goto(raw_url, wait_until="domcontentloaded")
                page.wait_for_selector("#intro-overlay:not(.hidden)", timeout=4000)

                # (a) Skip intro via gate link -> fades out and reveals title screen
                page.click("#btn-skip-gate", timeout=3000)
                page.wait_for_selector("#intro-overlay.hidden", state="hidden", timeout=4000)
                assert page.locator("#title-screen").is_visible(), "Title screen not visible after skip"

                # (c) Replay intro from title screen -> press Escape to skip back
                page.click("#btn-replay-intro", timeout=3000)
                page.wait_for_selector("#intro-overlay:not(.hidden)", timeout=4000)
                page.keyboard.press("Escape")
                page.wait_for_selector("#intro-overlay.hidden", state="hidden", timeout=4000)

                # (b) Simulate missing video error -> safely closes overlay with zero uncaught errors
                page.click("#btn-replay-intro", timeout=3000)
                page.wait_for_selector("#intro-overlay:not(.hidden)", timeout=4000)
                page.locator("#intro-video").dispatch_event("error")
                page.wait_for_selector("#intro-overlay.hidden", state="hidden", timeout=3000)
                assert_no_browser_errors(errors, "B2.13")

        suite.run_test(
            "B2.13",
            "INTRO",
            "Intro video overlay: gate skip, replay + Escape skip, missing-file error fallback",
            test_b2_13,
        )

        def test_b2_14():
            with suite.new_page() as (page, errors):
                start_campaign(page, "VEN")
                gold_before = int(page.locator("#res-gold-pill .res-val").inner_text())
                gov_btn = page.locator('[data-gov-act="grand_council_trade"]')
                assert gov_btn.count() == 1 and not gov_btn.is_disabled(), "Republic gov action missing or disabled"
                gov_btn.click(timeout=3000)
                page.wait_for_timeout(80)
                gold_after = int(page.locator("#res-gold-pill .res-val").inner_text())
                assert gold_after - gold_before == 95, f"Expected +95 gold from republic gov action, got {gold_before} -> {gold_after}"
                assert page.locator('[data-gov-act="grand_council_trade"]').is_disabled(), "Gov action should enter cooldown"

                page.click("#res-gold-pill", timeout=3000)
                page.wait_for_selector("#eco-popover.open", timeout=3000)
                assert "大議會特許航運" in page.locator("#eco-popover").inner_text(), "Gov tax modifier missing in economy popover"

                res = page.evaluate("() => window.__ckEvents.triggerEventById('evt_byz_act1_walls')")
                assert res["ok"], f"Failed to trigger Constantinople pack: {res}"
                page.wait_for_selector("#event-modal.open", timeout=3000)
                assert "黃金之城的最後鐘聲" in page.locator("#ce-title").inner_text()
                assert_no_browser_errors(errors, "B2.14")

        suite.run_test(
            "B2.14",
            "P3B",
            "Phase 3B government unique actions, economy modifier & new Europe 1444 event packs",
            test_b2_14,
        )

    return finalize_browser_suite(suite, args)


if __name__ == "__main__":
    raise SystemExit(main())
