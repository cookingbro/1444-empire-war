/**
 * Tier 3 — Cross-Feature Combinations (Layer A: Node.js Headless)
 * Tests pairwise interactions between warfare, diplomacy, vassals, intrigue, and lifestyles.
 */

import assert from 'node:assert/strict';
import {
  loadProjectAssets,
  createEngine,
  advanceDays,
  withSeededRandom,
  createSuiteRunner,
} from './loader.mjs';

const suite = createSuiteRunner(3);
const { historyData } = loadProjectAssets();

// --- N3.1 (F5+F7+F10): Allied war + siege + peace treaty + _rev counters ---
suite.test('N3.1', 'F5+F7+F10', 'Allied war (FRA+SCO vs ENG) -> siege normandy -> enforce peace -> transfer & truce & _rev', () => {
  withSeededRandom(3001, () => {
    const { engine, state } = createEngine('FRA');
    assert.ok(state._rev && typeof state._rev === 'object', 'F10: state._rev missing');
    const mapRev0 = state._rev.map;
    const warsRev0 = state._rev.wars;

    state.realms.FRA.gold = 1500;
    const w = engine.declareWar('FRA', 'ENG', 'claim', 'normandy');
    assert.equal(w.ok, true, `declareWar failed: ${w.msg}`);
    assert.ok(w.war.attackers.includes('SCO'), 'SCO ally should join FRA');
    assert.ok(state._rev.wars > warsRev0, 'F10: state._rev.wars should increment on declareWar');

    // Raise FRA army and march to normandy
    const aFra = engine.raiseArmy('FRA', 'paris');
    assert.equal(aFra.ok, true);
    const mv = engine.orderArmyMove(aFra.army.id, 'normandy');
    assert.equal(mv.ok, true);

    // Clear ENG armies in normandy to focus on siege -> peace combination
    state.armies = state.armies.filter((a) => a.realmId !== 'ENG' || a.provinceId !== 'normandy');

    // Run until normandy is occupied by FRA/ally (up to 240 days)
    for (let d = 0; d < 240; d++) {
      advanceDays(engine, 1);
      if (state.provinces.normandy.controller !== 'ENG') break;
    }
    assert.notEqual(
      state.provinces.normandy.controller,
      'ENG',
      'FRA failed to march and occupy normandy within 240 days'
    );

    // Ensure sufficient warscore and enforce peace taking normandy
    w.war.warscore = Math.max(w.war.warscore, 60);
    const pRes = engine.negotiatePeace(w.war.id, 'FRA', 'enforce', ['normandy']);
    assert.equal(pRes.ok, true, `negotiatePeace enforce failed: ${pRes.msg}`);

    assert.equal(state.provinces.normandy.owner, 'FRA', 'normandy ownership did not transfer to FRA');
    assert.equal(state.provinces.normandy.controller, 'FRA', 'normandy controller should match new owner');
    assert.equal(state.provinces.normandy.siege, null, 'normandy siege should clear after peace');
    assert.equal(engine.hasTruce('FRA', 'ENG'), true, 'truce should be set after peace');
    assert.ok(state._rev.map > mapRev0, 'F10: state._rev.map should increment on province transfer');
  });
});

// --- N3.2 (F8): Vassal contract + faction discontent + civil war rebellion ---
suite.test('N3.2', 'F8', 'Harsh vassal contract + high Crown Authority -> faction ultimatum -> map-based civil war', () => {
  withSeededRandom(3002, () => {
    const { engine, state } = createEngine('FRA');
    assert.equal(typeof engine.setVassalContract, 'function', 'F8: engine.setVassalContract missing');

    const r = state.realms.FRA;
    r.prestige = 2000;
    // Push crown authority up and set harsh vassal contracts
    engine.changeLaw('FRA', 'crownAuth', 2);
    engine.changeLaw('FRA', 'crownAuth', 3);
    for (const v of r.vassals) {
      const cRes = engine.setVassalContract('FRA', v.id, 'high', 'high');
      assert.equal(cRes.ok, true, `F8: setVassalContract failed: ${cRes.msg}`);
      v.opinion = -80;
    }
    r.factionDiscontent = 95;

    // Advance up to 90 days until faction ultimatum fires
    let ultimatum = null;
    for (let d = 0; d < 90; d++) {
      state.paused = false;
      engine.tickDay();
      if (state.pendingEvent && /ultimatum|faction|rebel|叛亂|最後通牒|派系/i.test(`${state.pendingEvent.id || ''} ${state.pendingEvent.title || ''}`)) {
        ultimatum = state.pendingEvent;
        break;
      }
      if (state.pendingEvent) {
        engine.resolveEventChoice(0);
      }
    }
    assert.ok(ultimatum, 'F8: harsh contracts + low opinion + 95% discontent did not trigger faction ultimatum');

    // Pick the "refuse / fight civil war" choice (usually choice 0 or choice mentioning war/refuse)
    const fightIdx = Math.max(
      0,
      (ultimatum.choices || []).findIndex((c) => /拒絕|鎮壓|開戰|內戰|fight|refuse/i.test(`${c.label || ''} ${c.effectText || ''}`))
    );
    const warsBefore = state.wars.length;
    const armiesBefore = state.armies.length;
    engine.resolveEventChoice(fightIdx);

    const spawnedRebels = state.wars.length > warsBefore || state.armies.length > armiesBefore;
    assert.ok(
      spawnedRebels,
      'F8: refusing faction ultimatum must spawn a real map-based civil war/rebel army'
    );
  });
});

// --- N3.3 (F8): Intrigue hook/sway + marriage/alliance ---
suite.test('N3.3', 'F8', 'Intrigue sway/hook scheme + useHook enables reluctant diplomatic marriage/alliance', () => {
  withSeededRandom(3003, () => {
    const { engine, state } = createEngine('FLO');
    assert.equal(typeof engine.useHook, 'function', 'F8: engine.useHook missing');
    assert.equal(typeof engine.canArrangeMarriage, 'function', 'F10: engine.canArrangeMarriage missing');

    // Pick a Catholic neighbor not yet allied with FLO (e.g. VEN)
    const target = 'VEN';
    assert.ok(!state.realms.FLO.allies.includes(target), 'Precondition: FLO and VEN not initially allied');
    // Compute an opinion strictly below marriage threshold regardless of ruler diplomacy bonuses
    const initialCheck = engine.canArrangeMarriage('FLO', target);
    const lowOpinion = Math.min(-60, (initialCheck.requiredOpinion ?? 0) - 20);
    state.realms.VEN.opinions.FLO = lowOpinion;
    state.realms.FLO.opinions.VEN = lowOpinion;

    const beforeCheck = engine.canArrangeMarriage('FLO', target);
    assert.equal(
      beforeCheck.ok,
      false,
      `Precondition: VEN should initially refuse marriage at ${lowOpinion} opinion (required=${beforeCheck.requiredOpinion})`
    );

    // Start a sway or hook scheme against VEN
    const schRes = engine.startScheme('FLO', 'sway', target).ok
      ? { ok: true }
      : engine.startScheme('FLO', 'hook', target);
    assert.equal(schRes.ok, true, 'F8: startScheme(sway/hook) failed');

    // Grant/simulate strong hook and invoke useHook for force_alliance/diplomacy
    const r = state.realms.FLO;
    if (Array.isArray(r.hooks)) {
      r.hooks.push({ targetId: target, type: 'strong', expiresYear: 1460 });
    } else if (r.hooks && typeof r.hooks === 'object') {
      r.hooks[target] = { type: 'strong', expiresYear: 1460 };
    }
    let hookRes = engine.useHook('FLO', target, 'force_alliance');
    if (!hookRes.ok) {
      hookRes = engine.useHook('FLO', target, 'diplomacy');
    }
    if (!hookRes.ok) {
      hookRes = engine.useHook('FLO', target, 'marriage');
    }
    assert.equal(hookRes.ok, true, `F8: useHook('FLO', '${target}', 'force_alliance') failed: ${hookRes.msg}`);

    const marriedOrAllied =
      state.realms.FLO.allies.includes(target) ||
      state.realms.FLO.marriages.includes(target) ||
      engine.canArrangeMarriage('FLO', target).ok;
    assert.ok(marriedOrAllied, 'F8: using hook did not enable or complete marriage/alliance with VEN');
  });
});

// --- N3.4 (F8+F10): Lifestyle perks + economy/warfare ---
suite.test('N3.4', 'F8+F10', 'Setting Stewardship lifestyle & unlocking perk measurably boosts economy breakdown', () => {
  const { engine, state } = createEngine('VEN');
  assert.ok(historyData.LIFESTYLES && typeof historyData.LIFESTYLES === 'object', 'F8: LIFESTYLES export missing');
  assert.equal(typeof engine.setLifestyle, 'function', 'F8: engine.setLifestyle missing');
  assert.equal(typeof engine.unlockLifestylePerk, 'function', 'F8: engine.unlockLifestylePerk missing');
  assert.equal(typeof engine.getEconomyBreakdown, 'function', 'F10: engine.getEconomyBreakdown missing');

  const econBefore = engine.getEconomyBreakdown('VEN');
  const focusKeys = Object.keys(historyData.LIFESTYLES);
  const steKey = focusKeys.find((k) => /steward|econ|wealth|admin/i.test(k)) || focusKeys[0];
  const lsRes = engine.setLifestyle('VEN', steKey);
  assert.equal(lsRes.ok, true, `F8: setLifestyle(${steKey}) failed: ${lsRes.msg}`);

  // Give enough lifestyle XP to unlock a perk
  const r = state.realms.VEN;
  if (r.lifestyle && typeof r.lifestyle === 'object') {
    r.lifestyle.xp = 9999;
    r.lifestyle.points = Math.max(r.lifestyle.points || 0, 5);
  }
  const focusDef = historyData.LIFESTYLES[steKey];
  const perkList = Array.isArray(focusDef.perks) ? focusDef.perks : Object.keys(focusDef.perks || {});
  assert.ok(perkList.length > 0, `F8: lifestyle ${steKey} has no perks defined`);
  const perkId = typeof perkList[0] === 'string' ? perkList[0] : perkList[0].id;

  const unlockRes = engine.unlockLifestylePerk('VEN', perkId);
  assert.equal(unlockRes.ok, true, `F8: unlockLifestylePerk(${perkId}) failed: ${unlockRes.msg}`);

  const econAfter = engine.getEconomyBreakdown('VEN');
  assert.ok(
    econAfter.tax > econBefore.tax || econAfter.taxModifiers.length > econBefore.taxModifiers.length,
    `F8: unlocking lifestyle perk ${perkId} had no measurable effect on economy (before: tax=${econBefore.tax}, mods=${econBefore.taxModifiers.length}; after: tax=${econAfter.tax}, mods=${econAfter.taxModifiers.length})`
  );
});

suite.finish();
