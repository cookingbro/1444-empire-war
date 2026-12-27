# 《1444：王冠與陰影》 — E2E Testing Infrastructure (`TEST_INFRA.md`)

This document defines the requirement-driven, opaque-box 4-tier End-to-End (E2E) testing architecture for **《1444：王冠與陰影》** (Feature **F16**, Milestone **M4**).

---

## 1. Two-Layer Opaque-Box Architecture

All tests derive strictly from `ORIGINAL_REQUEST.md` and `PROJECT.md § Feature Inventory` & `§ Interface Contracts` without mocking or stubbing the real game engine or UI bundle.

```
                     python3 tests/e2e/run_all.py --tier 1|2|3|4|all
                                          │
                 ┌────────────────────────┴────────────────────────┐
                 ▼                                                 ▼
┌────────────────────────────────────────┐      ┌────────────────────────────────────────┐
│ Layer A — Node.js v22 ESM Headless     │      │ Layer B — Python Playwright Real-DOM   │
│ tests/e2e/node/                        │      │ tests/e2e/browser/                     │
│                                        │      │                                        │
│ • Imports src/history_data.js (ESM)    │      │ • Launches /usr/bin/google-chrome      │
│ • Imports src/engine.js (ESM)          │      │   (headless, --no-sandbox)             │
│ • Reads data/map_geometry.json,        │      │ • Opens file:///.../index.html         │
│   data/portraits.json, index.html      │      │   (standalone offline bundle)          │
│ • Fresh deep-cloned engine per test    │      │ • Isolated browser.new_context() per   │
│ • Deterministic Mulberry32 PRNG        │      │   test + automatic pageerror &         │
│ • Emits structured JSON report         │      │   console.error failure capture        │
└────────────────────────────────────────┘      └────────────────────────────────────────┘
```

### Directory Layout
```
tests/e2e/
├── run_all.py                    # Unified CLI runner (--tier, --layer, --json, --verbose)
├── lib/
│   ├── runner_utils.py           # Result schema, subprocess JSON parser, ASCII summary table
│   └── browser_harness.py        # Shared Playwright Chrome launcher, isolated contexts, helpers
├── node/                         # Layer A: Node.js v22 ESM headless engine & data tests
│   ├── loader.mjs                # Asset loader, createEngine(), advanceDays(), withSeededRandom()
│   ├── tier1_features.mjs        # N1.1–N1.11 (F1–F10, F15)
│   ├── tier2_boundaries.mjs      # N2.1–N2.10 (anti-exploit & corner cases)
│   ├── tier3_combinations.mjs    # N3.1–N3.4  (cross-feature interactions)
│   └── tier4_scenarios.mjs       # N4.1–N4.5  (5 multi-year 1444 campaigns)
└── browser/                      # Layer B: Python Playwright real-browser tests
    ├── test_tier1_browser.py     # B1.1–B1.9  (bundle integrity, title, map, LOD, modes, UI)
    ├── test_tier2_browser.py     # B2.1–B2.6  (<=860px, shortcuts, WASD, zoom clamp, Event save, XSS)
    ├── test_tier3_browser.py     # B3.1–B3.3  (modes+LOD+march, war+peace modal, dev+build+HUD)
    └── test_tier4_browser.py     # B4.1       (5-realm live Speed-5 smoke scenarios)
```

---

## 2. Requirement-Driven Feature Inventory (1:1 Mapping to `PROJECT.md`)

Every feature **F1–F16** from `PROJECT.md § Feature Inventory` is mapped to explicit opaque-box test IDs across Tiers 1–4:

| # | Feature (`PROJECT.md`) | Milestone | Tier 1 (Happy Path) | Tier 2 (Boundaries) | Tier 3 (Combinations) | Tier 4 (Scenarios) |
|---|---|---|---|---|---|---|
| **F1** | Reference-Guided Map & Island Fidelity (106 provs, 57 realms, 1 graph, Rhodes→`KNI`) | M1 | `N1.1` | — | — | — |
| **F2** | Complete Maritime Sea Links (Venice↔Crete, Constantinople↔Morea, Genoa↔Crimea, etc.) | M1 | `N1.2` | `N2.10` | — | `N4.2` |
| **F3** | Topological Borders, Coastline, Rivers & Relief Export (`map_geometry.json`) | M1 | `N1.3` | — | — | — |
| **F4** | Realm Count ("57 國") & Portrait Asset Consistency | M1–M3 | `N1.4`, `B1.1`, `B1.2` | — | — | `B4.1` |
| **F5** | P0 Engine Correctness & Anti-Exploit Fixes (siege, serialization, CB, truces, dead realms) | M2 | `N1.5`, `B1.8` | `N2.1`–`N2.6`, `N2.8`, `N2.9`, `B2.5` | `N3.1`, `B3.2` | `N4.1`, `N4.3` |
| **F6** | Dead Data Wiring & Day-1 Economic Solvency (`net >= 0` for all 57 realms, bankruptcy) | M2 | `N1.6` | `N2.7` | `B3.3` | `N4.2`, `N4.4`, `N4.5` |
| **F7** | Multi-Army Warfare (cap 3), Counters & Smart AI | M2 | `N1.7` | — | `N3.1` | `N4.1`, `N4.3` |
| **F8** | Deep CK Systems (Lifestyles, Feudal Contracts, Civil Wars, Hooks, HRE, Papacy, Succession) | M2 | `N1.8` | — | `N3.2`, `N3.3`, `N3.4` | — |
| **F9** | 1444 Historical Event Chains (`EVENTS_POOL >= 35`, `EVENTS_BY_ID`, closure-free) | M2 | `N1.9` | `N2.4`, `B2.5` | — | `N4.1`, `N4.5` |
| **F10** | Engine Selector, Validation & Revision API (`canDeclareWar`, `getPlayerAlerts`, `state._rev`, etc.) | M2 | `N1.10` | — | `N3.1`, `N3.3`, `N3.4` | — |
| **F11** | 60fps Smooth Pan/Zoom & Zero-Thrash Rendering (no `feDropShadow` on `#layer-provinces`) | M3 | `B1.2`, `B1.3`, `B1.4`, `B1.7` | `B2.4` | `B3.1` | `B4.1` |
| **F12** | Cartographic Map Rendering Upgrade (Map Mode Legend, LOD, Traditional Chinese sea titles) | M3 | `B1.4`, `B1.5`, `B1.9` | — | `B3.1` | — |
| **F13** | CK3-Style UX, Discoverability & Modal Reliability (Alerts, `<=860px`, `Esc`/WASD, XSS escaping) | M3 | `B1.6`, `B1.8`, `B1.9` | `B2.1`, `B2.2`, `B2.3`, `B2.6` | `B3.1`, `B3.2`, `B3.3` | — |
| **F14** | Renaissance Craft & New Mechanic UI (Lifestyle, Feudal Contracts, HRE/Papacy UI controls) | M3 | `B1.9` | — | — | — |
| **F15** | Standalone Bundle & Artifact Integrity (zero unreplaced `/*__*__*/`, zero BGM `<audio>`) | M3, M5 | `N1.11`, `B1.1` | — | — | `B4.1` |
| **F16** | 4-Tier Opaque-Box E2E Suite & Unified Runner | M4, M5 | Entire `tests/e2e/` suite | Entire `tests/e2e/` suite | Entire `tests/e2e/` suite | Entire `tests/e2e/` suite |

---

## 3. CLI Usage & Exit Code Contract

### Commands
```bash
# Run individual tiers (both Node Layer A and Playwright Layer B)
python3 tests/e2e/run_all.py --tier 1
python3 tests/e2e/run_all.py --tier 2
python3 tests/e2e/run_all.py --tier 3
python3 tests/e2e/run_all.py --tier 4

# Run the complete 4-tier E2E suite
python3 tests/e2e/run_all.py --tier all

# Optional flags
python3 tests/e2e/run_all.py --tier all --verbose       # List every test case + multi-line failure details
python3 tests/e2e/run_all.py --tier all --json          # Emit machine-readable JSON report to stdout
python3 tests/e2e/run_all.py --tier 1 --layer node      # Run only Node.js Layer A for Tier 1
python3 tests/e2e/run_all.py --tier 1 --layer browser   # Run only Playwright Layer B for Tier 1
```

### Exit Code Contract
| Exit Code | Meaning |
|---|---|
| **`0`** | All executed test cases across all selected tiers and layers **PASSED**, with zero harness errors. |
| **`1`** | One or more test assertions **FAILED** cleanly (expected when an unimplemented M1/M2/M3 feature or regression is detected). |
| **`2`** | Harness, CLI argument, timeout, or subprocess crash (invalid JSON output or unexpected runner crash). |

---

## 4. Coverage & Quality Thresholds

1. **Zero Harness Errors**: Every tier (`1`, `2`, `3`, `4`, `all`) MUST exit `0` or `1` — never `2`. Missing M1/M2/M3 methods must fail cleanly via explicit assertions, never throwing uncaught `TypeError`s.
2. **M4 Completion Threshold**: All 49 test cases (30 Node + 19 Browser) execute deterministically with zero syntax/driver errors, zero out-of-scope file changes, and honest failure diagnostics on baseline gaps.
3. **M5 Release Gate Threshold**: **100% pass (`exit code 0`)** across `python3 tests/e2e/run_all.py --tier all` (zero failed assertions, zero browser `console.error`/`pageerror` events, total runtime under 60 seconds).
