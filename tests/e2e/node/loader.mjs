/**
 * Shared Node.js v22 ESM loader, engine factory, seeded PRNG, and test runner
 * for CK1444 Layer A (Headless Simulation & Data) E2E tests.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as HistoryData from '../../../src/history_data.js';
import { CK1444Engine } from '../../../src/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

let _cachedAssets = null;

export function loadProjectAssets() {
  if (!_cachedAssets) {
    const mapGeoPath = path.join(REPO_ROOT, 'data', 'map_geometry.json');
    const portraitsPath = path.join(REPO_ROOT, 'data', 'portraits.json');
    const indexHtmlPath = path.join(REPO_ROOT, 'index.html');

    const mapGeo = JSON.parse(fs.readFileSync(mapGeoPath, 'utf8'));
    const portraits = JSON.parse(fs.readFileSync(portraitsPath, 'utf8'));
    const indexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : '';

    _cachedAssets = {
      mapGeo,
      portraits,
      indexHtml,
      historyData: HistoryData,
      CK1444Engine,
    };
  }
  return _cachedAssets;
}

export function cloneMapGeo() {
  const { mapGeo } = loadProjectAssets();
  return JSON.parse(JSON.stringify(mapGeo));
}

export function createEngine(playerRealmId = 'TUR') {
  const geo = cloneMapGeo();
  const engine = new CK1444Engine(geo);
  const state = engine.newGame(playerRealmId);
  return { engine, state, mapGeo: geo };
}

export function advanceDays(engine, n, { autoResolveEvents = true } = {}) {
  if (typeof engine.setPaused === 'function') {
    engine.setPaused(false);
  } else {
    engine.state.paused = false;
  }
  let eventsResolved = 0;
  for (let i = 0; i < n; i++) {
    if (engine.state.pendingEvent && autoResolveEvents) {
      engine.resolveEventChoice(0);
      eventsResolved++;
      if (typeof engine.setPaused === 'function') {
        engine.setPaused(false);
      } else {
        engine.state.paused = false;
      }
    }
    engine.tickDay();
    if (engine.state.pendingEvent && autoResolveEvents) {
      engine.resolveEventChoice(0);
      eventsResolved++;
      if (typeof engine.setPaused === 'function') {
        engine.setPaused(false);
      } else {
        engine.state.paused = false;
      }
    }
  }
  return { eventsResolved };
}

/**
 * Deterministic Mulberry32 PRNG wrapper around Math.random.
 * Always restores original Math.random in finally.
 */
export function withSeededRandom(seed, fn) {
  const origRandom = Math.random;
  let s = (seed >>> 0) || 1;
  Math.random = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = origRandom;
  }
}

export function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

export function createSuiteRunner(tier) {
  const results = [];
  const suiteStart = Date.now();
  const args = new Set(process.argv.slice(2));
  const asJson = args.has('--json');
  const verbose = args.has('--verbose');

  function test(id, feature, name, fn) {
    const t0 = Date.now();
    try {
      fn();
      results.push({
        id,
        feature,
        name,
        status: 'pass',
        durationMs: Date.now() - t0,
        error: null,
      });
    } catch (err) {
      const msg = err && err.message ? String(err.message) : String(err);
      results.push({
        id,
        feature,
        name,
        status: 'fail',
        durationMs: Date.now() - t0,
        error: msg,
      });
    }
  }

  function finish() {
    const durationMs = Date.now() - suiteStart;
    const passed = results.filter((r) => r.status === 'pass').length;
    const failed = results.length - passed;
    const report = {
      tier,
      layer: 'node',
      durationMs,
      passed,
      failed,
      total: results.length,
      results,
    };

    if (asJson) {
      process.stdout.write(`${JSON.stringify(report)}\n`);
    } else {
      console.log(`\n=== Tier ${tier} (Node) — ${passed}/${results.length} passed (${(durationMs / 1000).toFixed(2)}s) ===`);
      for (const r of results) {
        if (verbose || r.status !== 'pass') {
          const tag = r.status === 'pass' ? 'PASS' : 'FAIL';
          console.log(`  [${tag}] ${r.id} (${r.feature}) ${r.name}${r.error ? `: ${r.error}` : ''}`);
        }
      }
    }
    process.exit(failed === 0 ? 0 : 1);
  }

  return { test, finish };
}
