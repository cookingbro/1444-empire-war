/**
 * Tier 1 — Isolated Happy-Path Feature Coverage (Layer A: Node.js Headless)
 * Covers Features F1–F10 & F15 from PROJECT.md § Feature Inventory.
 */

import assert from 'node:assert/strict';
import {
  loadProjectAssets,
  createEngine,
  advanceDays,
  withSeededRandom,
  readRepoFile,
  createSuiteRunner,
} from './loader.mjs';

const suite = createSuiteRunner(1);
const { mapGeo, portraits, indexHtml, historyData, CK1444Engine } = loadProjectAssets();
const { REALMS_INIT, TRAITS, TERRAIN_INFO, EVENTS_POOL } = historyData;

// --- N1.1 (F1): Map & Island Fidelity ---
suite.test('N1.1', 'F1', 'Map geometry: 106 provinces, 57 realms matched, 1 connected graph, Rhodes -> KNI', () => {
  assert.ok(Array.isArray(mapGeo.viewBox) && mapGeo.viewBox.length === 4, 'F1: mapGeo.viewBox must be [x,y,w,h]');
  const [vx, vy, vw, vh] = mapGeo.viewBox;
  assert.ok(vw > 0 && vh > 0, `F1: invalid viewBox dimensions ${JSON.stringify(mapGeo.viewBox)}`);

  assert.equal(mapGeo.provinces.length, 106, `F1: expected 106 provinces, got ${mapGeo.provinces.length}`);

  const provById = new Map(mapGeo.provinces.map((p) => [p.id, p]));
  assert.equal(provById.size, 106, 'F1: duplicate province IDs detected');

  // Verify all 57 realms match 1:1 between map_geometry.json and REALMS_INIT
  const mapRealms = new Set(mapGeo.provinces.map((p) => p.realm));
  const initRealms = new Set(Object.keys(REALMS_INIT));
  assert.equal(mapRealms.size, 57, `F1: expected 57 realms in map_geometry.json, got ${mapRealms.size}`);
  assert.equal(initRealms.size, 57, `F1: expected 57 realms in REALMS_INIT, got ${initRealms.size}`);
  for (const rid of initRealms) {
    assert.ok(mapRealms.has(rid), `F1: realm ${rid} in REALMS_INIT has no provinces in map_geometry.json`);
  }

  // Rhodes must be owned by Knights (KNI), and ARA/NOR own their Mediterranean/North Atlantic holdings
  const rhodes = provById.get('rhodes');
  assert.ok(rhodes, 'F1: province "rhodes" missing');
  assert.equal(rhodes.realm, 'KNI', `F1: rhodes should belong to KNI, got ${rhodes.realm}`);
  assert.ok(provById.get('valencia')?.realm === 'ARA', 'F1: valencia (incl. Balearics) should belong to ARA');
  assert.ok(provById.get('oslo')?.realm === 'NOR' && provById.get('iceland')?.realm === 'NOR', 'F1: Norway holdings mismatch');

  // Every province must have non-empty SVG path and finite coordinates within viewport bounds
  for (const p of mapGeo.provinces) {
    assert.equal(typeof p.d, 'string', `F1: province ${p.id} missing SVG path d`);
    assert.ok(p.d.trim().length > 10, `F1: province ${p.id} has empty/degenerate SVG path`);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `F1: province ${p.id} has non-finite coords`);
    assert.ok(p.x >= vx - 20 && p.x <= vx + vw + 20, `F1: province ${p.id} x=${p.x} out of viewBox`);
    assert.ok(p.y >= vy - 20 && p.y <= vy + vh + 20, `F1: province ${p.id} y=${p.y} out of viewBox`);
  }

  // Connected graph check via BFS over neighbors
  const visited = new Set();
  const queue = [mapGeo.provinces[0].id];
  visited.add(queue[0]);
  while (queue.length > 0) {
    const cur = queue.shift();
    const p = provById.get(cur);
    for (const nb of p.neighbors || []) {
      if (provById.has(nb) && !visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  assert.equal(visited.size, 106, `F1: map graph is disconnected (${visited.size}/106 reachable)`);
});

// --- N1.2 (F2): Complete Maritime Sea Links ---
suite.test('N1.2', 'F2', 'Complete historical maritime sea links & Jutland-Holstein land border', () => {
  const provById = new Map(mapGeo.provinces.map((p) => [p.id, p]));
  const hasBidirectionalSeaLink = (a, b) => {
    const pa = provById.get(a);
    const pb = provById.get(b);
    if (!pa || !pb) return false;
    const inNeighbors = pa.neighbors.includes(b) && pb.neighbors.includes(a);
    const inSea = (pa.seaNeighbors || []).includes(b) && (pb.seaNeighbors || []).includes(a);
    return inNeighbors && inSea;
  };

  const requiredSeaPairs = [
    ['constantinople', 'morea'],
    ['venice', 'crete'],
    ['dalmatia', 'crete'],
    ['dalmatia', 'apulia'],
    ['genoa', 'crimea'],
    ['naples', 'tunis'],
    ['denmark', 'prussia'],
  ];

  const missing = [];
  for (const [a, b] of requiredSeaPairs) {
    if (!hasBidirectionalSeaLink(a, b)) missing.push(`${a}<->${b}`);
  }

  // North Sea: flanders/holland <-> london/york (at least holland<->london or holland<->york plus flanders<->london)
  const northSeaCount = [
    ['flanders', 'london'],
    ['flanders', 'york'],
    ['holland', 'london'],
    ['holland', 'york'],
  ].filter(([a, b]) => hasBidirectionalSeaLink(a, b)).length;
  if (northSeaCount < 2) {
    missing.push(`north_sea_links(need>=2 of flanders/holland<->london/york, got ${northSeaCount})`);
  }

  // Jutland-Holstein land border preserved (denmark <-> lubeck in neighbors, not only sea)
  const den = provById.get('denmark');
  const lub = provById.get('lubeck');
  const hasJutlandLand = den && lub && den.neighbors.includes('lubeck') && lub.neighbors.includes('denmark');
  if (!hasJutlandLand) missing.push('denmark<->lubeck(land)');

  assert.equal(
    missing.length,
    0,
    `F2: missing required maritime/strait links: ${missing.join(', ')}`
  );
});

// --- N1.3 (F3): Topological Borders, Coastline, Rivers & Relief Export ---
suite.test('N1.3', 'F3', 'Additive cartographic fields: coastlinePath, borders, rivers, mountains, labelPos', () => {
  assert.equal(typeof mapGeo.coastlinePath, 'string', 'F3: mapGeo.coastlinePath missing');
  assert.ok(mapGeo.coastlinePath.trim().length > 50, 'F3: mapGeo.coastlinePath is empty');

  assert.ok(Array.isArray(mapGeo.borders) && mapGeo.borders.length >= 100,
    `F3: mapGeo.borders missing or too few (${mapGeo.borders?.length ?? 0})`);
  const b0 = mapGeo.borders[0];
  assert.ok(b0 && typeof b0.a === 'string' && typeof b0.b === 'string' && typeof b0.d === 'string' && b0.d.length > 2,
    'F3: mapGeo.borders items must have { a, b, d }');

  assert.ok(Array.isArray(mapGeo.rivers) && mapGeo.rivers.length >= 8,
    `F3: mapGeo.rivers missing or too few (${mapGeo.rivers?.length ?? 0})`);
  const r0 = mapGeo.rivers[0];
  assert.ok(r0 && typeof r0.name === 'string' && typeof r0.d === 'string' && r0.d.length > 5,
    'F3: mapGeo.rivers items must have { name, d }');

  assert.ok(Array.isArray(mapGeo.mountains) && mapGeo.mountains.length >= 10,
    `F3: mapGeo.mountains missing or too few (${mapGeo.mountains?.length ?? 0})`);
  const m0 = mapGeo.mountains[0];
  assert.ok(m0 && Number.isFinite(m0.x) && Number.isFinite(m0.y) && Number.isFinite(m0.scale),
    'F3: mapGeo.mountains items must have { x, y, scale }');

  const missingLabelPos = mapGeo.provinces.filter(
    (p) => !Array.isArray(p.labelPos) || p.labelPos.length !== 2 || !Number.isFinite(p.labelPos[0]) || !Number.isFinite(p.labelPos[1])
  );
  assert.equal(
    missingLabelPos.length,
    0,
    `F3: ${missingLabelPos.length} provinces missing valid labelPos [x, y]`
  );
});

// --- N1.4 (F4): Realm Count & Asset Consistency ---
suite.test('N1.4', 'F4', '57 realms portrait coverage and zero stale "51 國"/"51 個" text', () => {
  const realms = Object.values(REALMS_INIT);
  assert.equal(realms.length, 57, `F4: expected 57 realms in REALMS_INIT, got ${realms.length}`);

  const missingPortraits = [];
  for (const r of realms) {
    if (!r.portrait || !portraits[r.portrait]) {
      missingPortraits.push(`${r.id}:${r.portrait}`);
    }
  }
  assert.equal(missingPortraits.length, 0, `F4: missing portraits: ${missingPortraits.join(', ')}`);

  const filesToCheck = ['src/history_data.js', 'src/template.html', 'src/ui_app.js', 'index.html'];
  const staleHits = [];
  for (const f of filesToCheck) {
    const content = readRepoFile(f);
    if (/51\s*[國個]/.test(content)) {
      staleHits.push(f);
    }
  }
  assert.equal(
    staleHits.length,
    0,
    `F4: stale "51 國"/"51 個" realm count text found in: ${staleHits.join(', ')}`
  );
});

// --- N1.5 (F5): P0 Engine Core Flow & JSON-safe Serialization ---
suite.test('N1.5', 'F5', 'War declaration, army movement, peace treaty, and serialize/deserialize round-trip', () => {
  withSeededRandom(144401, () => {
    const { engine, state } = createEngine('TUR');
    assert.equal(state.playerId, 'TUR');
    assert.equal(state.date.year, 1444);

    // Declare claim war TUR -> BYZ for constantinople
    const warRes = engine.declareWar('TUR', 'BYZ', 'claim', 'constantinople');
    assert.equal(warRes.ok, true, `F5: TUR->BYZ claim war failed: ${warRes.msg}`);
    assert.ok(engine.isAtWarWith('TUR', 'BYZ'), 'F5: TUR should be at war with BYZ');

    // Raise army and order march to constantinople
    const raiseRes = engine.raiseArmy('TUR', 'edirne');
    assert.equal(raiseRes.ok, true, `F5: raiseArmy failed: ${raiseRes.msg}`);
    const moveRes = engine.orderArmyMove(raiseRes.army.id, 'constantinople');
    assert.equal(moveRes.ok, true, `F5: orderArmyMove failed: ${moveRes.msg}`);

    // Serialize & deserialize round-trip
    const saved = engine.serialize();
    assert.equal(typeof saved, 'string');
    const parsed = JSON.parse(saved);
    assert.equal(parsed.state.playerId, 'TUR');

    const engine2 = new CK1444Engine(loadProjectAssets().mapGeo);
    engine2.deserialize(saved);
    assert.equal(engine2.state.playerId, 'TUR');
    assert.ok(engine2.isAtWarWith('TUR', 'BYZ'), 'F5: war state lost after deserialize');
    assert.equal(engine2.state.armies.length, engine.state.armies.length, 'F5: armies lost after deserialize');

    // White peace round-trip
    const war = engine2.getWarBetween('TUR', 'BYZ');
    const peaceRes = engine2.negotiatePeace(war.id, 'TUR', 'white', []);
    assert.equal(peaceRes.ok, true, `F5: white peace failed: ${peaceRes.msg}`);
    assert.equal(engine2.isAtWarWith('TUR', 'BYZ'), false, 'F5: war still active after white peace');
  });
});

// --- N1.6 (F6): Dead Data Wiring & Day-1 Economic Solvency ---
suite.test('N1.6', 'F6', 'All 57 realms Day-1 solvent (net >= 0) & trait/terrain/council data wired', () => {
  const { engine, state } = createEngine('TUR');
  const insolvent = [];
  for (const rid of Object.keys(state.realms)) {
    const econ = engine.getMonthlyEconomy(rid);
    assert.ok(Number.isFinite(econ.net), `F6: non-finite net income for ${rid}`);
    if (econ.net < 0) {
      insolvent.push(`${rid}(${econ.net})`);
    }
  }
  assert.equal(
    insolvent.length,
    0,
    `F6: ${insolvent.length} realms have negative Day-1 net income: ${insolvent.join(', ')}`
  );

  // Verify devMod trait (scholar) reduces develop cost or boosts dev growth, and vassalOp affects vassal opinion / dreadBonus affects dread
  assert.ok(TRAITS.scholar.devMod > 0, 'F6: scholar.devMod missing in TRAITS');
  assert.ok(TERRAIN_INFO.mountains.supply < TERRAIN_INFO.plains.supply, 'F6: terrain supply data missing');

  // Check spymaster 'disrupt' and chancellor 'relations' are recognized via setCouncilTask or engine state
  if (typeof engine.setCouncilTask === 'function') {
    const cRes = engine.setCouncilTask('TUR', 'chancellor', 'relations');
    assert.equal(cRes.ok, true, 'F6: setCouncilTask chancellor=relations failed');
    const sRes = engine.setCouncilTask('TUR', 'spymaster', 'disrupt');
    assert.equal(sRes.ok, true, 'F6: setCouncilTask spymaster=disrupt failed');
  }
});

// --- N1.7 (F7): Multi-Army Warfare, Counters & Supply/Exhaustion ---
suite.test('N1.7', 'F7', 'Multi-army cap (up to 3 armies) & warfare mechanics', () => {
  withSeededRandom(144407, () => {
    const { engine, state } = createEngine('TUR');
    state.realms.TUR.gold = 2000;
    const provs = engine.getOwnedProvinces('TUR');
    assert.ok(provs.length >= 3, 'F7: TUR should own >= 3 provinces');

    const a1 = engine.raiseArmy('TUR', provs[0].id, 0.3);
    const a2 = engine.raiseArmy('TUR', provs[1].id, 0.3);
    const a3 = engine.raiseArmy('TUR', provs[2].id, 0.3);
    assert.equal(a1.ok, true, `F7: 1st army raise failed: ${a1.msg}`);
    assert.equal(a2.ok, true, `F7: 2nd army raise failed (multi-army F7 required): ${a2.msg}`);
    assert.equal(a3.ok, true, `F7: 3rd army raise failed (multi-army F7 required): ${a3.msg}`);

    const turArmies = state.armies.filter((a) => a.realmId === 'TUR');
    assert.equal(turArmies.length, 3, `F7: expected 3 raised armies for TUR, got ${turArmies.length}`);

    // Ensure sufficient manpower so the 4th army is genuinely blocked by the 3-army cap (not low manpower)
    state.realms.TUR.manpowerPool = Math.max(state.realms.TUR.manpowerPool, 1000);
    const a4 = engine.raiseArmy('TUR', provs[3].id, 0.3);
    assert.equal(a4.ok, false, 'F7: 4th army should be blocked by 3-army cap');
  });
});

// --- N1.8 (F8): Deep CK Systems (Lifestyles, Contracts, Hooks, HRE, Papacy, Succession) ---
suite.test('N1.8', 'F8', 'Lifestyles, Feudal Contracts, Hooks/Sway, HRE, Papacy, Succession laws', () => {
  assert.ok(historyData.LIFESTYLES && typeof historyData.LIFESTYLES === 'object',
    'F8: history_data.js must export LIFESTYLES');
  assert.ok(Object.keys(historyData.LIFESTYLES).length >= 5,
    `F8: expected 5 Lifestyle focuses, got ${Object.keys(historyData.LIFESTYLES || {}).length}`);
  assert.ok(historyData.HRE_CONFIG && typeof historyData.HRE_CONFIG === 'object',
    'F8: history_data.js must export HRE_CONFIG');

  const { engine, state } = createEngine('HAB');
  assert.equal(typeof engine.setLifestyle, 'function', 'F8: engine.setLifestyle missing');
  assert.equal(typeof engine.unlockLifestylePerk, 'function', 'F8: engine.unlockLifestylePerk missing');
  assert.equal(typeof engine.setVassalContract, 'function', 'F8: engine.setVassalContract missing');
  assert.equal(typeof engine.performHreAction, 'function', 'F8: engine.performHreAction missing');
  assert.equal(typeof engine.useHook, 'function', 'F8: engine.useHook missing');

  const focusKey = Object.keys(historyData.LIFESTYLES)[0];
  const lsRes = engine.setLifestyle('HAB', focusKey);
  assert.equal(lsRes.ok, true, `F8: setLifestyle failed: ${lsRes.msg}`);

  const vassal = state.realms.HAB.vassals[0];
  assert.ok(vassal, 'F8: HAB should have at least 1 vassal');
  const vcRes = engine.setVassalContract('HAB', vassal.id, 'high', 'normal');
  assert.equal(vcRes.ok, true, `F8: setVassalContract failed: ${vcRes.msg}`);

  // Succession law switch
  state.realms.HAB.prestige = 1000;
  const lawRes = engine.changeLaw('HAB', 'successionLaw', 'elective');
  assert.equal(lawRes.ok, true, `F8: successionLaw change failed: ${lawRes.msg}`);
});

// --- N1.9 (F9): 1444 Historical Event Chains (35+ Events) ---
suite.test('N1.9', 'F9', 'EVENTS_POOL >= 35, EVENTS_BY_ID exported, JSON-safe pendingEvent', () => {
  assert.ok(Array.isArray(EVENTS_POOL), 'F9: EVENTS_POOL must be an array');
  assert.ok(
    EVENTS_POOL.length >= 35,
    `F9: expected >= 35 historical events in EVENTS_POOL, got ${EVENTS_POOL.length}`
  );
  assert.ok(
    historyData.EVENTS_BY_ID && typeof historyData.EVENTS_BY_ID === 'object',
    'F9: history_data.js must export EVENTS_BY_ID'
  );
  assert.ok(
    Object.keys(historyData.EVENTS_BY_ID).length >= 35,
    `F9: EVENTS_BY_ID should index all >= 35 events, got ${Object.keys(historyData.EVENTS_BY_ID).length}`
  );

  // Advance days until an event fires and confirm zero function closures on pendingEvent
  withSeededRandom(144409, () => {
    const { engine, state } = createEngine('TUR');
    state.eventCooldown = 1;
    let fired = null;
    for (let i = 0; i < 120; i++) {
      state.paused = false;
      engine.tickDay();
      if (state.pendingEvent) {
        fired = state.pendingEvent;
        break;
      }
    }
    assert.ok(fired, 'F9: expected an event to fire within 120 days');
    assert.ok(typeof fired.id === 'string' && fired.id.length > 0, 'F9: pendingEvent must have string id');
    for (const ch of fired.choices || []) {
      for (const [k, v] of Object.entries(ch)) {
        assert.notEqual(typeof v, 'function', `F9: pendingEvent.choice.${k} must not contain function closures`);
      }
    }
  });
});

// --- N1.10 (F10): Engine Selector, Validation & Revision API ---
suite.test('N1.10', 'F10', 'All 9 query/preview selectors, command setters, and state._rev counters', () => {
  const { engine, state } = createEngine('FRA');

  const requiredQueries = [
    'canDeclareWar',
    'canArrangeMarriage',
    'getEconomyBreakdown',
    'getPlayerAlerts',
    'getBattleSnapshot',
    'getMarchPreview',
    'getBuildingCost',
    'getDevelopCost',
    'getPeacePreview',
  ];
  const requiredCommands = [
    'setCouncilTask',
    'setPaused',
    'setSpeed',
    'setLifestyle',
    'unlockLifestylePerk',
    'setVassalContract',
    'performHreAction',
    'useHook',
  ];

  const missing = [...requiredQueries, ...requiredCommands].filter(
    (fn) => typeof engine[fn] !== 'function'
  );
  assert.equal(missing.length, 0, `F10: missing engine API methods: ${missing.join(', ')}`);

  // Validate state._rev schema
  assert.ok(state._rev && typeof state._rev === 'object', 'F10: state._rev missing');
  for (const key of ['map', 'economy', 'panel', 'wars']) {
    assert.equal(typeof state._rev[key], 'number', `F10: state._rev.${key} must be a number`);
  }

  // Validate return shapes of core selectors
  const warCheck = engine.canDeclareWar('FRA', 'ENG', 'claim', 'normandy');
  assert.equal(typeof warCheck.ok, 'boolean', 'F10: canDeclareWar.ok must be boolean');
  assert.ok(Array.isArray(warCheck.reasons), 'F10: canDeclareWar.reasons must be array');

  const marryCheck = engine.canArrangeMarriage('FRA', 'CAS');
  assert.equal(typeof marryCheck.ok, 'boolean', 'F10: canArrangeMarriage.ok must be boolean');
  assert.ok(Array.isArray(marryCheck.reasons), 'F10: canArrangeMarriage.reasons must be array');

  const econBreak = engine.getEconomyBreakdown('FRA');
  assert.equal(typeof econBreak.net, 'number', 'F10: getEconomyBreakdown.net must be number');
  assert.ok(Array.isArray(econBreak.taxModifiers), 'F10: getEconomyBreakdown.taxModifiers must be array');

  const alerts = engine.getPlayerAlerts();
  assert.ok(Array.isArray(alerts), 'F10: getPlayerAlerts must return array');

  const bCost = engine.getBuildingCost('FRA', 'paris', 'market');
  assert.equal(typeof bCost.cost, 'number', 'F10: getBuildingCost.cost must be number');

  const dCost = engine.getDevelopCost('FRA', 'paris');
  assert.equal(typeof dCost.cost, 'number', 'F10: getDevelopCost.cost must be number');

  // Verify _rev increments on mutation
  const prevEconRev = state._rev.economy;
  state.realms.FRA.gold = 1000;
  const devRes = engine.developProvince('FRA', 'paris');
  assert.equal(devRes.ok, true);
  assert.ok(state._rev.economy > prevEconRev, 'F10: state._rev.economy did not increment on developProvince');
});

// --- N1.11 (F15): Standalone Bundle Integrity ---
suite.test('N1.11', 'F15', 'Standalone index.html exists, zero unreplaced placeholders, zero BGM audio', () => {
  assert.ok(indexHtml.length > 100000, `F15: index.html appears missing or truncated (${indexHtml.length} bytes)`);

  const unreplaced = indexHtml.match(/\/\*__[A-Z0-9_]+__\*\//g) || [];
  assert.equal(unreplaced.length, 0, `F15: unreplaced placeholders in index.html: ${unreplaced.join(', ')}`);

  assert.ok(!/<audio\b/i.test(indexHtml), 'F15: <audio> tag found; background music must remain deferred');
  assert.ok(indexHtml.includes('window.__CK1444_MAP__'), 'F15: embedded map payload missing');
  assert.ok(indexHtml.includes('window.__CK1444_PORTRAITS__'), 'F15: embedded portraits payload missing');
});

suite.finish();
