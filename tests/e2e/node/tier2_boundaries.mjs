/**
 * Tier 2 — Boundary & Anti-Exploit Corner Cases (Layer A: Node.js Headless)
 * Covers all 10 boundary/anti-exploit tests from PROJECT.md & explorer_1_handoff.md.
 */

import assert from 'node:assert/strict';
import {
  loadProjectAssets,
  cloneMapGeo,
  createEngine,
  advanceDays,
  withSeededRandom,
  createSuiteRunner,
} from './loader.mjs';

const suite = createSuiteRunner(2);
const { CK1444Engine } = loadProjectAssets();

// --- N2.1 (F5): Allied siege progress (no deadlock) ---
suite.test('N2.1', 'F5', 'Allied siege progress advances monotonically to 100% without deadlock', () => {
  withSeededRandom(2001, () => {
    const { engine, state } = createEngine('FRA');
    state.realms.FRA.gold = 2000;
    state.realms.SCO.gold = 2000;

    // Declare war FRA -> ENG (SCO joins as ally)
    const w = engine.declareWar('FRA', 'ENG', 'claim', 'normandy');
    assert.equal(w.ok, true, `declareWar failed: ${w.msg}`);

    // Raise FRA and SCO armies and place both in normandy to co-siege
    const aFra = engine.raiseArmy('FRA', 'paris');
    const aSco = engine.raiseArmy('SCO', 'edinburgh');
    assert.equal(aFra.ok, true);
    assert.equal(aSco.ok, true);

    // Move both armies directly to normandy and clear any ENG defenders there for clean siege test
    state.armies = state.armies.filter((a) => a.realmId !== 'ENG');
    aFra.army.provinceId = 'normandy';
    aFra.army.path = [];
    aSco.army.provinceId = 'normandy';
    aSco.army.path = [];

    let maxProgress = 0;
    let resets = 0;
    let prevProgress = 0;
    for (let d = 0; d < 220; d++) {
      state.paused = false;
      engine.tickDay();
      const norm = state.provinces.normandy;
      if (norm.controller !== 'ENG') break;
      const cur = norm.siege ? norm.siege.progress : 0;
      if (cur > maxProgress) maxProgress = cur;
      if (prevProgress > 5 && cur === 0) resets++;
      prevProgress = cur;
    }

    assert.equal(resets, 0, `F5: allied siege progress reset ${resets} times (allied siege deadlock bug)`);
    assert.notEqual(
      state.provinces.normandy.controller,
      'ENG',
      `F5: normandy was not captured by allied co-siege within 220 days (maxProgress=${maxProgress.toFixed(1)})`
    );
  });
});

// --- N2.2 (F5): Active Crown Authority click blocked ---
suite.test('N2.2', 'F5', 'Clicking already-active Crown Authority is blocked and gives no +10 vassal opinion', () => {
  const { engine, state } = createEngine('FRA');
  const r = state.realms.FRA;
  r.prestige = 1000;
  const currentAuth = r.crownAuth;
  const beforeOps = r.vassals.map((v) => v.opinion);

  const res = engine.changeLaw('FRA', 'crownAuth', currentAuth);
  const afterOps = r.vassals.map((v) => v.opinion);

  assert.equal(res.ok, false, 'F5: changeLaw to already-active crownAuth must return { ok: false }');
  assert.deepEqual(
    afterOps,
    beforeOps,
    'F5: clicking already-active crownAuth must not modify vassal opinions (+10 exploit)'
  );
});

// --- N2.3 (F5): Infinite 200-levy exploit blocked ---
suite.test('N2.3', 'F5', 'Raising & disbanding with manpowerPool < 200 cannot create free levies', () => {
  const { engine, state } = createEngine('FLO');
  const r = state.realms.FLO;
  r.gold = 2000;
  r.manpowerPool = 50;

  let createdFreeMen = false;
  for (let i = 0; i < 5; i++) {
    const beforePool = r.manpowerPool;
    const res = engine.raiseArmy('FLO', 'florence');
    if (res.ok) {
      assert.ok(
        res.army.levies <= beforePool,
        `F5: raised ${res.army.levies} levies when manpowerPool was only ${beforePool}`
      );
      engine.disbandArmy(res.army.id);
      if (r.manpowerPool > beforePool + 1) {
        createdFreeMen = true;
      }
    }
  }
  assert.equal(createdFreeMen, false, 'F5: raise/disband cycle created free manpower out of thin air');
  assert.ok(r.manpowerPool <= 50, `F5: manpowerPool inflated from 50 to ${r.manpowerPool}`);
});

// --- N2.4 (F5): Save/Load during active pendingEvent ---
suite.test('N2.4', 'F5', 'Serialize/deserialize during active pendingEvent preserves choice execution', () => {
  withSeededRandom(2004, () => {
    const { engine, state } = createEngine('TUR');
    state.eventCooldown = 1;
    for (let i = 0; i < 120 && !state.pendingEvent; i++) {
      state.paused = false;
      engine.tickDay();
    }
    assert.ok(state.pendingEvent, 'F5: could not trigger pendingEvent within 120 days');

    const json = engine.serialize();
    const engine2 = new CK1444Engine(cloneMapGeo());
    engine2.deserialize(json);

    assert.ok(engine2.state.pendingEvent, 'F5: pendingEvent lost after deserialize');
    const evBefore = engine2.state.pendingEvent;
    assert.ok(Array.isArray(evBefore.choices) && evBefore.choices.length > 0, 'F5: pendingEvent choices missing');

    // Must not throw and must clear pendingEvent
    engine2.resolveEventChoice(0);
    assert.equal(engine2.state.pendingEvent, null, 'F5: pendingEvent was not cleared after resolveEventChoice(0)');

    // Verify the event had a serializable ID (not relying on lost closure functions)
    assert.ok(
      typeof evBefore.id === 'string' && evBefore.id.length > 0,
      'F5: pendingEvent lacks string id for closure-free deserialized resolution'
    );
  });
});

// --- N2.5 (F5): declareWar invalid CB preserves alliance ---
suite.test('N2.5', 'F5', 'declareWar with invalid CB returns ok:false AND preserves existing alliance', () => {
  const { engine, state } = createEngine('FRA');
  assert.ok(state.realms.FRA.allies.includes('SCO'), 'Precondition: FRA and SCO start allied');
  assert.ok(!state.realms.FRA.claims.includes('edinburgh'), 'Precondition: FRA has no claim on edinburgh');

  const res = engine.declareWar('FRA', 'SCO', 'claim', 'edinburgh');
  assert.equal(res.ok, false, 'F5: claim war without claim must fail');
  assert.ok(
    state.realms.FRA.allies.includes('SCO') && state.realms.SCO.allies.includes('FRA'),
    'F5: failed declareWar broke FRA-SCO alliance before CB validation!'
  );
  assert.equal(engine.isAtWarWith('FRA', 'SCO'), false, 'F5: war should not start on invalid CB');
});

// --- N2.6 (F5): Dead-realm cleanup ---
suite.test('N2.6', 'F5', 'Annexing 1-province realm marks alive:false and cleans allies, wars, schemes', () => {
  withSeededRandom(2006, () => {
    const { engine, state } = createEngine('CAS');
    // Precondition: GRA has allies MOR, TUN and 1 province 'granada'
    assert.equal(engine.getOwnedProvinces('GRA').length, 1);
    assert.ok(state.realms.MOR.allies.includes('GRA'), 'Precondition: MOR allied to GRA');

    // Start a scheme targeting GRA from CAS
    state.realms.CAS.gold = 2000;
    engine.startScheme('CAS', 'murder', 'GRA');

    // Declare war CAS -> GRA, occupy granada, set warscore 100, enforce annexation
    const w = engine.declareWar('CAS', 'GRA', 'claim', 'granada');
    assert.equal(w.ok, true, `declareWar failed: ${w.msg}`);
    state.provinces.granada.controller = 'CAS';
    w.war.warscore = 100;

    const peace = engine.negotiatePeace(w.war.id, 'CAS', 'enforce', ['granada']);
    assert.equal(peace.ok, true, `negotiatePeace failed: ${peace.msg}`);

    assert.equal(state.realms.GRA.alive, false, 'F5: annexed GRA should have alive === false');

    // Verify no living realm still lists GRA in allies
    const staleAllies = Object.values(state.realms)
      .filter((r) => r.alive && r.allies.includes('GRA'))
      .map((r) => r.id);
    assert.equal(staleAllies.length, 0, `F5: dead realm GRA still in allies of: ${staleAllies.join(', ')}`);

    // Verify no active war still references GRA
    const staleWars = state.wars.filter((wr) => wr.attackers.includes('GRA') || wr.defenders.includes('GRA'));
    assert.equal(staleWars.length, 0, 'F5: dead realm GRA still in active wars');

    // Verify no active scheme still targets GRA
    const staleSchemes = Object.values(state.realms)
      .flatMap((r) => r.schemes || [])
      .filter((s) => s.targetId === 'GRA');
    assert.equal(staleSchemes.length, 0, 'F5: dead realm GRA still targeted by active schemes');
  });
});

// --- N2.7 (F6): Bankruptcy penalties ---
suite.test('N2.7', 'F6', 'Negative treasury triggers bankruptcy penalties (prestige/morale/flag)', () => {
  withSeededRandom(2007, () => {
    const { engine, state } = createEngine('FLO');
    const r = state.realms.FLO;
    r.gold = -250;
    const prestigeBefore = r.prestige;

    // Advance 35 days so at least 1 monthly tick runs while bankrupt
    advanceDays(engine, 35);

    const hasBankruptFlag = Boolean(r.bankrupt || r.bankruptcyMonths > 0 || r.bankruptcyUntil);
    const prestigeDropped = r.prestige < prestigeBefore;
    assert.ok(
      hasBankruptFlag || prestigeDropped,
      `F6: severe negative gold (${r.gold}) caused neither bankruptcy state nor prestige penalty (prestige ${prestigeBefore} -> ${r.prestige})`
    );
  });
});

// --- N2.8 (F5): Month-accurate truces ---
suite.test('N2.8', 'F5', 'Truce signed in Nov 1444 lasts full 5 years (still active in Jan 1449)', () => {
  withSeededRandom(2008, () => {
    const { engine, state } = createEngine('TUR');
    const w = engine.declareWar('TUR', 'BYZ', 'claim', 'constantinople');
    assert.equal(w.ok, true);
    const peace = engine.negotiatePeace(w.war.id, 'TUR', 'white', []);
    assert.equal(peace.ok, true);

    assert.equal(engine.hasTruce('TUR', 'BYZ'), true, 'F5: truce must be active immediately after peace');

    // Jump date to Jan 1449 (4 years + 2 months later — truce must STILL be active!)
    state.date = { year: 1449, month: 1, day: 15 };
    assert.equal(
      engine.hasTruce('TUR', 'BYZ'),
      true,
      'F5: 5-year truce signed Nov 1444 expired prematurely in Jan 1449 (year-only comparison bug)'
    );

    // Jump date to Dec 1449 (5 years + 1 month later — truce must now be expired)
    state.date = { year: 1449, month: 12, day: 1 };
    assert.equal(engine.hasTruce('TUR', 'BYZ'), false, 'F5: 5-year truce should expire by Dec 1449');
  });
});

// --- N2.9 (F5): War-leader peace rules ---
suite.test('N2.9', 'F5', 'Junior ally cannot enforce war-leader territorial annexation', () => {
  withSeededRandom(2009, () => {
    const { engine, state } = createEngine('FRA');
    const w = engine.declareWar('FRA', 'ENG', 'claim', 'normandy');
    assert.equal(w.ok, true);
    assert.ok(w.war.attackers.includes('SCO'), 'Precondition: SCO joined as junior attacker ally');
    assert.equal(w.war.attackers[0], 'FRA', 'Precondition: FRA is war leader');

    state.provinces.normandy.controller = 'FRA';
    w.war.warscore = 100;

    // Junior ally SCO attempts to enforce peace annexing normandy on behalf of the whole war
    const res = engine.negotiatePeace(w.war.id, 'SCO', 'enforce', ['normandy']);
    assert.equal(
      res.ok,
      false,
      'F5: junior ally SCO must not be allowed to enforce war-leader territorial peace'
    );
  });
});

// --- N2.10 (F2): Sea-strait connectivity for key maritime realms ---
suite.test('N2.10', 'F2', 'findPath connects Venice->Crete, Byzantium->Morea, Genoa->Crimea, England->LowCountries, Norway->Iceland, Denmark->Prussia', () => {
  const { engine } = createEngine('VEN');
  const routes = [
    ['venice', 'crete', 2],           // direct sea link
    ['constantinople', 'morea', 2],   // direct sea link
    ['genoa', 'crimea', 2],           // direct sea link
    ['london', 'flanders', 2],        // English Channel / North Sea
    ['oslo', 'iceland', 4],           // North Atlantic via Norway
    ['denmark', 'prussia', 2],        // Baltic sea link
  ];

  const failedRoutes = [];
  for (const [from, to, maxLen] of routes) {
    const path = engine.findPath(from, to);
    if (!path || path.length === 0 || path.length > maxLen) {
      failedRoutes.push(`${from}->${to}(len=${path ? path.length : 'null'}, expected<=${maxLen})`);
    }
  }
  assert.equal(
    failedRoutes.length,
    0,
    `F2: maritime direct sea routes missing or too indirect: ${failedRoutes.join(', ')}`
  );
});

suite.finish();
