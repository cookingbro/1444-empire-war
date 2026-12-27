# Project: 《1444：王冠與陰影》 — Quality Elevation & Multi-Agent Specialist Workflow

## Architecture

### System Overview
《1444：王冠與陰影》 is a zero-dependency standalone HTML Crusader Kings-style real-time grand strategy web game set in Europe 1444 (106 contiguous vector provinces, 57 historical realms, 31 Renaissance oil portraits).

```
[1444 Reference PNG] ──▶ scripts/build_map.py ──▶ data/map_geometry.json
[Portrait Sources]   ──▶ scripts/build_portraits.py ──▶ data/portraits.json
                                                            │
src/history_data.js ──▶ src/engine.js ──▶ src/ui_app.js ────┼──▶ scripts/build_bundle.py
src/styles.css ─────────────────────────▶ src/template.html ┘         │
                                                                      ▼
                                                           index.html + artifact HTML
```

### Multi-Agent Specialist Workflow Topology
To solve the hardest technical, gameplay, and visual bottlenecks without cross-module regressions, work is distributed across 5 specialized domain tracks coordinated by the Project Orchestrator:

1. **Track M1 — Cartography & Map Pipeline Specialist** (`sub_orch_m1`): Fixes 1444 landmass/island fidelity, adds edge-aware historical border snapping, completes maritime sea lanes, and exports topological shared borders, coastline silhouette, rivers, mountains, and visual label centers.
2. **Track M2 — Crusader Kings Simulation & Historical Depth Specialist** (`sub_orch_m2`): Fixes all 10 verified engine/balance bugs, wires dead trait/terrain/council mechanics, builds multi-army warfare & smart AI, adds CK depth (Lifestyles, Feudal Contracts, real Civil Wars, Hooks/Schemes, HRE, Papacy, Personal Unions), expands to 35+ 1444 historical event chains, and exposes clean UI query/command/revision contracts.
3. **Track M3 — Renaissance UI/UX & 60fps Map Renderer Specialist** (`sub_orch_m3`, after M1+M2): Eliminates per-tick DOM/SVG thrashing and heavy SVG filters, renders topological realm/internal borders, rivers, relief, largest-component realm labels, heraldic SVG shields, radial siege rings, Battle HUD, CK3 Issues/Alerts banner, proactive validation/breakdown tooltips, Renaissance illuminated-manuscript polish, and rebuilds the standalone HTML bundle.
4. **Track M4 — Opaque-Box E2E QA & Browser Automation Specialist** (`sub_orch_m4`, parallel with M1+M2): Builds a requirement-driven 4-tier E2E test suite (Node.js headless engine tests + Python Playwright Chrome browser tests) and publishes `TEST_INFRA.md` and `TEST_READY.md`.
5. **Track M5 — Final Integration & Tier 5 Adversarial Hardening** (`sub_orch_m5`, after M3+M4): Runs Tiers 1–4 E2E to 100% pass, then executes Tier 5 white-box adversarial gap hunting, whole-project Forensic Audit, and final standalone bundle/artifact verification.

Each implementation milestone executes a strict **Explorer → Worker → Parallel Verification Wave (2 Reviewers + 2 Challengers + Forensic Auditor) → Gate** loop with a binary Integrity Veto.

---

## Feature Inventory

Every finding from the 3 Survey Explorers is assigned to a milestone (zero unassigned):

| # | Feature | Description | Milestone | Source |
|---|---|---|---|---|
| F1 | Reference-Guided Map & Island Fidelity | Fix Mallorca→`ARA`, Faroe/Shetland→`NOR`, real Rhodes→`KNI` (remove synthetic blob), Tlemcen hole, Caspian/Aral artifacts, off-viewport Canary Islands; add image-gradient edge cost in `build_map.py`. | M1 | survey_1 |
| F2 | Complete Maritime Sea Links | Add missing historical sea links (`constantinople`↔`morea`, `venice`↔`crete`, `dalmatia`↔`crete`, `dalmatia`↔`apulia`, `genoa`↔`crimea`, `naples`↔`tunis`, `flanders`/`holland`↔`london`/`york`, `denmark`↔`prussia`); preserve Jutland–Holstein land border. | M1 | survey_1 |
| F3 | Topological Borders, Coastline, Rivers & Relief Export | Export backward-compatible `coastlinePath`, shared `borders[]`, `rivers[]`, `mountains[]`, and per-province `labelPos` in `data/map_geometry.json`. | M1 | survey_1 |
| F4 | Realm Count & Asset Consistency | Fix "51 國" → "57 國" text discrepancy across `history_data.js`, `template.html`, `ui_app.js`; verify all 57 realm portrait mappings exist in `portraits.json`. | M1, M2, M3 | survey_1, survey_2 |
| F5 | P0 Engine Correctness & Anti-Exploit Fixes | Fix allied siege deadlock, JSON-safe `pendingEvent` serialization (`eventId`+`payload`), pre-validation alliance break in `declareWar`, dead-realm cleanup (`allies`/`wars`/`schemes`), war-leader peace rules, ally defender terrain bonus, `raiseArmy` 200-levy exploit, active Crown Authority `+10` opinion exploit, yearly health death ternary, and month-accurate truces. | M2 | survey_2, survey_3 |
| F6 | Dead Data Wiring & Day-1 Economic Solvency | Wire all 6 unused `TRAITS` keys (`morale`, `vassalOp`, `schemePow`, `dreadBonus`, `defenseScheme`, `devMod`), `TERRAIN_INFO.supply`, `chancellor:'relations'`, `spymaster:'disrupt'`; rebalance Day-1 negative income (`TEU/LIV/BOS/KAZ/NOG`); add bankruptcy penalties; make event bonus levies finite. | M2 | survey_2 |
| F7 | Multi-Army Warfare, Counters & Smart AI | Allow up to 3 armies/realm, multi-army battle joining, non-teleport retreats to safe neighbors, MAA rock-paper-scissors counters (`pikemen > knights > archers > pikemen`), supply attrition, war exhaustion; upgrade AI with white-peace/surrender, multi-province building, reactive defense, and trait-driven diplomacy/schemes. | M2 | survey_2 |
| F8 | Deep CK Systems (Lifestyles, Contracts, Civil Wars, Hooks, HRE, Papacy, Succession) | Add 5 Lifestyle Focuses with perks; Feudal Vassal Contracts (tax/levy levels); real map-based Civil War rebel armies on faction ultimatum; Hooks/Sway/Blackmail schemes; HRE Emperor/Elector mechanics; Papal actions (Excommunicate, Crusade, Claim); Personal Union & Elective/Partition succession effects. | M2 | survey_2 |
| F9 | 1444 Historical Event Chains (35+ Events) | Expand `EVENTS_POOL` to 35+ events with dedicated 1444 chains for Ottomans/Byzantium, France/England, Castile/Aragon/Granada, Poland/Lithuania/Teutonic Order, Venice/Florence/Papal States, Wallachia/Albania/Hungary, Scotland, and Burgundy. | M2 | survey_2 |
| F10 | Engine Selector, Validation & Revision API | Add `canDeclareWar`, `canArrangeMarriage`, `getEconomyBreakdown`, `getPlayerAlerts`, `getBattleSnapshot`, `getMarchPreview`, `getBuildingCost`, `getDevelopCost`, `setCouncilTask`, `setPaused`, `setSpeed`, `setLifestyle`, `setVassalContract`, and `state._rev` counters. | M2 | survey_2, survey_3 |
| F11 | 60fps Smooth Pan/Zoom & Zero-Thrash Incremental Rendering | Remove double `feDropShadow` from `#layer-provinces`; use `rAF`-throttled smooth zoom/pan, `vector-effect="non-scaling-stroke"`, dirty-flagged SVG layers, incremental DOM patching on ticks (zero `innerHTML` teardown at Speed 5), and non-rebuilding Title Free-Pick selection. | M3 | survey_1, survey_3 |
| F12 | Cartographic Map Rendering Upgrade | Render distinct outer realm borders vs faint internal borders, coastline halo/bathymetry, rivers, mountain hachures, largest-contiguous-component realm labels (fixing 7 ocean-floating labels), localized Traditional Chinese sea titles, capital SVG heraldic shields, animated march paths, radial SVG siege progress rings with ETA, and Map Mode Legend. | M3 | survey_1, survey_3 |
| F13 | CK3-Style UX, Discoverability & Modal Reliability | Add Issues/Alerts banner, proactive disabled states + "why not" tooltips, rich hover breakdowns (economy, opinion, battle, siege), floating Battle HUD, right-click-to-march with hover ETA & strait warning, auto-pausing/refreshing Peace modal with clamped `maxTake`, modal-aware shortcuts (`Esc`, uppercase WASD), `escapeHtml()`, and `<=860px` HUD fallback. | M3 | survey_3 |
| F14 | Renaissance Illuminated-Manuscript Craft & New Mechanic UI | Replace raw emojis with inline SVG icons, add Renaissance gilt/vellum styling & wax-seal accents, brass portrait medallions with health/stress rings, unique inline SVG heraldic shields for all 57 realms, and UI controls for Lifestyles, Feudal Contracts, Hooks/Sway, HRE/Papacy, and multi-army management. | M3 | survey_1, survey_3 |
| F15 | Standalone Bundle & Artifact Rebuild | Rebuild `/home/antigravity/ck1444/index.html` and brain artifact `crusader_kings_1444.html` cleanly with zero unreplaced placeholders; keep background music deferred. | M3, M5 | original_request, survey_1, survey_3 |
| F16 | 4-Tier Opaque-Box E2E Suite & Tier 5 Adversarial Hardening | Build `TEST_INFRA.md`, automated Node + Playwright E2E tests (Tiers 1–4), publish `TEST_READY.md`, achieve 100% pass, and complete Tier 5 white-box adversarial hardening. | M4, M5 | project_pattern, survey_3 |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|---|---|---|---|
| M1 | Cartography & Map Pipeline | F1, F2, F3, F4 (map) — `scripts/build_map.py`, `data/map_geometry.json` | none | IN_PROGRESS (`c79c36733126611b64516650e5090f4d`) |
| M2 | CK Simulation Engine, AI & 1444 Depth | F4 (data), F5, F6, F7, F8, F9, F10 — `src/history_data.js`, `src/engine.js` | none | IN_PROGRESS (`f116cdaf95aa1970f48d55e03318d22f`) |
| M3 | Renaissance UI/UX, 60fps Renderer & Bundle | F4 (UI), F11, F12, F13, F14, F15 — `src/template.html`, `src/styles.css`, `src/ui_app.js`, `scripts/build_bundle.py` | M1, M2 | PLANNED |
| M4 | E2E Testing Track (Tiers 1–4) | F16 (suite) — `tests/e2e/**`, `TEST_INFRA.md`, `TEST_READY.md` | none (parallel) | IN_PROGRESS (`c5372c545818e249233a936af42b6fa1`) |
| M5 | Final Milestone: E2E Pass & Tier 5 Hardening | F15, F16 (execution) — Tiers 1–4 pass + Tier 5 adversarial loop + whole-project audit + final bundle | M3, M4 | PLANNED |

---

## Interface Contracts

### 1. Cartography Pipeline (`scripts/build_map.py` → `data/map_geometry.json`)
- **Preserved Invariants** (consumed by `src/engine.js`):
  - `viewBox: [x, y, w, h]`
  - `provinces: Array<{ id, name, nameEn, realm, x, y, area, terrain, dev, neighbors: string[], seaNeighbors: string[], d: string }>`
  - `seaLinks: Array<[string, string]>`
  - All 106 province IDs and 57 realm IDs must remain 100% matched to `src/history_data.js`, forming 1 connected graph.
- **Additive Cartographic Fields** (consumed by `src/ui_app.js`):
  - `coastlinePath: string` — unioned land silhouette SVG path for static bathymetry/coastline halo (replaces expensive `feDropShadow`).
  - `borders: Array<{ a: string, b: string, d: string }>` — shared boundary polyline between adjacent provinces `a` and `b` so UI renders thick outer realm borders when `owner(a) !== owner(b)` and faint internal borders when `owner(a) === owner(b)`.
  - `rivers: Array<{ name: string, d: string }>` — major European rivers (Danube, Rhine, Seine, Loire, Po, Elbe, Vistula, Dnieper, Volga, Don, Nile, Tagus, Rhone).
  - `mountains: Array<{ x: number, y: number, scale: number }>` — stylized mountain hachure markers (Alps, Pyrenees, Carpathians, Balkans, Caucasus, Apennines, Atlas, Urals).
  - Per-province `labelPos: [number, number]` — visual center / pole of inaccessibility inside the province polygon.

### 2. Historical Data ↔ Simulation Engine (`src/history_data.js` ↔ `src/engine.js`)
- `src/history_data.js` is a pure immutable registry (no mutable runtime state).
- Exports: `TRAITS`, `TERRAIN_INFO`, `RELIGIONS`, `GOV_TYPES`, `MAA_TYPES`, `BUILDINGS`, `REALMS_INIT`, `VASSAL_SURNAMES`, `FIRST_NAMES`, `EVENTS_POOL`, `EVENTS_BY_ID`, `LIFESTYLES`, `HRE_CONFIG`.
- **Serializable Event Rule**: `state.pendingEvent` MUST be pure JSON (`{ id, title, category, text, params, choices: [{ label, effectText, reqTrait?, actionKey? }] }`) with **zero** function closures. `engine.resolveEventChoice(idx)` looks up handlers by `id` + `idx` from `EVENTS_BY_ID` or built-in dynamic event handlers (`vassal_ultimatum`, `stress_breakdown`, `civil_war_end`, etc.).

### 3. Simulation Engine ↔ UI Controller (`src/engine.js` ↔ `src/ui_app.js`)
- **Consistent Command Result**: Every mutating command returns `{ ok: boolean, msg?: string, data?: any }`.
- **No Direct State Mutation**: UI calls `setCouncilTask(rid, role, task)`, `setPaused(bool)`, `setSpeed(n)`, `setLifestyle(rid, focus)`, `unlockLifestylePerk(rid, perkId)`, `setVassalContract(rid, vassalId, taxLevel, levyLevel)`, `performHreAction(rid, action, targetId?)`, `useHook(rid, targetId, action)` instead of mutating `engine.state` directly.
- **Query & Preview Selectors**:
  - `canDeclareWar(atkId, defId, cbType, provId)` → `{ ok, reasons: string[], costs: { prestige?, piety?, ae? }, alliesJoining: { atk: string[], def: string[] } }`
  - `canArrangeMarriage(ridA, ridB)` → `{ ok, reasons: string[], currentOpinion, requiredOpinion }`
  - `getEconomyBreakdown(rid)` → `{ tax, maaUpkeep, armyUpkeep, net, taxModifiers: Array<{ label, pct }> }`
  - `getPlayerAlerts()` → `Array<{ id, severity: 'danger'|'warn'|'info', icon, title, detail, action: { tab?, provId?, warId?, realmId? } }>`
  - `getBattleSnapshot(battleId)` → `{ id, provinceId, days, sideA, sideB, terrainBonus, seaCrossing, counterSummary }`
  - `getMarchPreview(armyId, destProvId)` → `{ ok, path: string[], days: number, crossesSea: boolean, destTerrain: string, attritionRisk: boolean }`
  - `getBuildingCost(rid, provId, buildingKey)` → `{ cost, ok, reason? }`
  - `getDevelopCost(rid, provId)` → `{ cost, ok, reason? }`
  - `getPeacePreview(warId, proposerId, demandType, selectedProvIds)` → `{ ok, maxTake, myScore, reasons: string[] }`
- **State Revision Counters**: `engine.state._rev = { map: 0, economy: 0, panel: 0, wars: 0 }` incremented whenever ownership/control, economy/buildings/laws, panels, or wars structurally change.

### 4. Bundler (`scripts/build_bundle.py`)
- Outputs both:
  - `/home/antigravity/ck1444/index.html`
  - `/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/3339cdf8-8553-4588-a9e8-b1b32f2aebd6/crusader_kings_1444.html`
- Must remain zero-dependency offline standalone HTML with zero unreplaced `__*__` placeholders.
- Background music remains deferred (SFX only).

---

## Code Layout

```
/home/antigravity/ck1444/
├── PROJECT.md                    # Living project architecture, milestones, contracts
├── TEST_INFRA.md                 # E2E testing architecture & coverage thresholds (M4)
├── TEST_READY.md                 # E2E suite completion signal (M4)
├── index.html                    # Built standalone HTML (M3, M5)
├── scripts/
│   ├── build_map.py              # 1444 map extractor & topological SVG generator (M1)
│   ├── build_portraits.py        # Portrait slicer & base64 packer
│   └── build_bundle.py           # Zero-dependency HTML bundler (M3)
├── data/
│   ├── map_geometry.json         # Generated 106-province topological map data (M1)
│   ├── map_verify.png            # Visual verification render of map (M1)
│   └── portraits.json            # 31 Renaissance portraits + title backdrop
├── src/
│   ├── history_data.js           # 57 realms, traits, terrains, lifestyles, 35+ events (M2)
│   ├── engine.js                 # CK1444Engine simulation, AI, warfare, CK systems (M2)
│   ├── ui_app.js                 # 60fps SVG map renderer & CK3 UI controller (M3)
│   ├── styles.css                # Renaissance illuminated-manuscript theme (M3)
│   └── template.html             # HTML shell & layered SVG map structure (M3)
└── tests/
    └── e2e/                      # Requirement-driven Tiers 1-4 + Tier 5 E2E suite (M4, M5)
```
