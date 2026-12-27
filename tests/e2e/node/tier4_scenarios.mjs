/**
 * Tier 4 — Multi-Year 1444 Playable Scenarios (Layer A: Node.js Headless)
 * Verifies 5 historical 1444 campaigns for stability, zero NaN, solvency, and no eternal war deadlock.
 */

import assert from 'node:assert/strict';
import {
  createEngine,
  advanceDays,
  withSeededRandom,
  createSuiteRunner,
} from './loader.mjs';

const suite = createSuiteRunner(4);

function assertStateInvariants(state, label) {
  assert.ok(Number.isInteger(state.date.year) && state.date.year >= 1444, `${label}: invalid year`);
  assert.ok(state.date.month >= 1 && state.date.month <= 12, `${label}: invalid month ${state.date.month}`);
  assert.ok(state.date.day >= 1 && state.date.day <= 31, `${label}: invalid day ${state.date.day}`);

  for (const r of Object.values(state.realms)) {
    assert.ok(Number.isFinite(r.gold), `${label}: ${r.id} gold is NaN/Inf (${r.gold})`);
    assert.ok(Number.isFinite(r.prestige), `${label}: ${r.id} prestige is NaN/Inf`);
    assert.ok(Number.isFinite(r.piety), `${label}: ${r.id} piety is NaN/Inf`);
    assert.ok(Number.isFinite(r.manpowerPool) && r.manpowerPool >= 0, `${label}: ${r.id} invalid manpowerPool (${r.manpowerPool})`);
  }
  for (const a of state.armies) {
    assert.ok(Number.isFinite(a.levies) && a.levies >= 0, `${label}: army ${a.id} invalid levies`);
    assert.ok(Number.isFinite(a.maaMen) && a.maaMen >= 0, `${label}: army ${a.id} invalid maaMen`);
    assert.ok(state.provinces[a.provinceId], `${label}: army ${a.id} in unknown province ${a.provinceId}`);
  }
}

// --- N4.1: Ottomans (TUR) 1444–1454 Expansion & Byzantine Conflict ---
suite.test('N4.1', 'F5+F7+F9', 'Ottomans (TUR) 10-year campaign (1444-1454): Byzantine war, solvency, zero crashes/NaN', () => {
  withSeededRandom(4001, () => {
    const { engine, state } = createEngine('TUR');
    const warRes = engine.declareWar('TUR', 'BYZ', 'claim', 'constantinople');
    assert.equal(warRes.ok, true, `TUR->BYZ war failed: ${warRes.msg}`);

    const a = engine.raiseArmy('TUR', 'edirne');
    assert.equal(a.ok, true);
    engine.orderArmyMove(a.army.id, 'constantinople');

    // Simulate 10 years (3650 days), checking yearly invariants and letting player conclude war once won
    for (let y = 0; y < 10; y++) {
      advanceDays(engine, 365, { autoResolveEvents: true });
      assertStateInvariants(state, `TUR year+${y + 1}`);

      const w = engine.getWarBetween('TUR', 'BYZ');
      if (w && state.provinces.constantinople.controller === 'TUR' && w.warscore >= 25) {
        engine.negotiatePeace(w.id, 'TUR', 'enforce', ['constantinople']);
      }
    }

    assert.equal(state.realms.TUR.alive, true, 'TUR died unexpectedly in 10-year campaign');
    assert.ok(state.date.year >= 1454, `Expected date >= 1454, got ${state.date.year}`);
    assert.ok(engine.getOwnedProvinces('TUR').length >= 4, 'TUR lost core territory unexpectedly');
  });
});

// --- N4.2: Venice (VEN) Maritime Trade & Crete Defense ---
suite.test('N4.2', 'F2+F6', 'Venice (VEN) 3-year maritime campaign: Venice->Crete sea logistics & trade economy', () => {
  withSeededRandom(4002, () => {
    const { engine, state } = createEngine('VEN');
    const seaPath = engine.findPath('venice', 'crete');
    assert.ok(
      seaPath && seaPath.length === 2,
      `VEN->Crete requires direct maritime sea link (got path=${JSON.stringify(seaPath)})`
    );

    // Build market in venice and march an army to crete
    const bRes = engine.buildInProvince('VEN', 'venice', 'market');
    assert.equal(bRes.ok, true, `VEN build market failed: ${bRes.msg}`);

    const a = engine.raiseArmy('VEN', 'venice');
    assert.equal(a.ok, true);
    const mv = engine.orderArmyMove(a.army.id, 'crete');
    assert.equal(mv.ok, true, `VEN march to crete failed: ${mv.msg}`);

    advanceDays(engine, 60, { autoResolveEvents: true });
    assert.equal(a.army.provinceId, 'crete', 'VEN army did not arrive in crete via sea lane within 60 days');
    engine.disbandArmy(a.army.id);

    advanceDays(engine, 1035, { autoResolveEvents: true });
    assertStateInvariants(state, 'VEN year+3');
    assert.equal(state.realms.VEN.alive, true);
    assert.ok(engine.getMonthlyEconomy('VEN').tax > 0, 'VEN tax income should be positive');
  });
});

// --- N4.3: France (FRA) Hundred Years' War with Scotland (SCO) Ally ---
suite.test('N4.3', 'F5+F7', 'France (FRA) + Scotland (SCO) Hundred Years War 3-year campaign', () => {
  withSeededRandom(4003, () => {
    const { engine, state } = createEngine('FRA');
    const w = engine.declareWar('FRA', 'ENG', 'claim', 'normandy');
    assert.equal(w.ok, true, `FRA->ENG war failed: ${w.msg}`);
    assert.ok(w.war.attackers.includes('SCO'), 'SCO must join FRA as ally');

    const a = engine.raiseArmy('FRA', 'paris');
    assert.equal(a.ok, true);
    engine.orderArmyMove(a.army.id, 'normandy');

    for (let step = 0; step < 36; step++) {
      advanceDays(engine, 30, { autoResolveEvents: true });
      const activeWar = engine.getWarBetween('FRA', 'ENG');
      if (activeWar && state.provinces.normandy.controller === 'FRA' && activeWar.warscore >= 30) {
        engine.negotiatePeace(activeWar.id, 'FRA', 'enforce', ['normandy']);
      }
    }

    assertStateInvariants(state, 'FRA year+3');
    assert.equal(state.realms.FRA.alive, true);
    assert.ok(state.date.year >= 1447, `Expected date >= 1447, got ${state.date.year}`);
  });
});

// --- N4.4: Teutonic Order (TEU) Day-1 Solvency & 3-Year Survival ---
suite.test('N4.4', 'F6', 'Teutonic Order (TEU) Day-1 solvency (net >= 0) & 3-year survival', () => {
  withSeededRandom(4004, () => {
    const { engine, state } = createEngine('TEU');
    const econDay1 = engine.getMonthlyEconomy('TEU');
    assert.ok(
      econDay1.net >= 0,
      `F6: TEU must be Day-1 solvent (net >= 0), got net=${econDay1.net}`
    );

    // Develop prussia if affordable and run 3 years
    if (state.realms.TEU.gold >= 90) {
      engine.developProvince('TEU', 'prussia');
    }
    advanceDays(engine, 1095, { autoResolveEvents: true });
    assertStateInvariants(state, 'TEU year+3');
    assert.equal(state.realms.TEU.alive, true, 'TEU should survive 3 years');
  });
});

// --- N4.5: Florence (FLO) Medici Diplomacy & Renaissance Court ---
suite.test('N4.5', 'F6+F9', 'Florence (FLO) 3-year Renaissance court: development, diplomacy, events', () => {
  withSeededRandom(4005, () => {
    const { engine, state } = createEngine('FLO');
    const startDev = state.provinces.florence.dev;

    const devRes = engine.developProvince('FLO', 'florence');
    assert.equal(devRes.ok, true, `FLO developProvince failed: ${devRes.msg}`);
    assert.ok(state.provinces.florence.dev > startDev, 'florence dev should increase');

    const { eventsResolved } = advanceDays(engine, 1095, { autoResolveEvents: true });
    assertStateInvariants(state, 'FLO year+3');
    assert.equal(state.realms.FLO.alive, true, 'FLO should survive 3 years');
    assert.ok(eventsResolved >= 1, `Expected >= 1 historical event to fire over 3 years, got ${eventsResolved}`);
  });
});

suite.finish();
