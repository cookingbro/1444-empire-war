import {
  LIFESTYLES, TRAITS, TERRAIN_INFO, RELIGIONS, GOV_TYPES, MAA_TYPES, BUILDINGS, REALMS_INIT,
} from './history_data.js';
import { CK1444Engine } from './engine.js';


// Safe storage: sandboxed iframes / privacy modes make window.localStorage throw -> fall back to memory
const STORE = (() => {
  const mem = {};
  let ls = null;
  try { ls = window.localStorage; ls.getItem('__t'); } catch (_) { ls = null; }
  return {
    getItem: (k) => { try { return ls ? ls.getItem(k) : (k in mem ? mem[k] : null); } catch (_) { return k in mem ? mem[k] : null; } },
    setItem: (k, v) => { try { if (ls) { ls.setItem(k, v); return; } } catch (_) {} mem[k] = String(v); },
  };
})();

const MAP_GEO = window.__CK1444_MAP__;
const PORTRAITS = window.__CK1444_PORTRAITS__;

const engine = new CK1444Engine(MAP_GEO);

// UI State
const ui = {
  screen: 'title',       // title | game
  titleTab: 'featured',  // featured | freepick
  pickedRealm: 'VEN',
  leftTab: 'ruler',      // ruler | military | vassals | intrigue | wars | chronicle
  dockCollapsed: false,
  mapMode: 'political',  // political | diplomacy | religion | economy | terrain
  selectedProvId: null,
  selectedArmyId: null,
  peaceWarId: null,
  peaceSelectedProvs: new Set(),
  sfxEnabled: true,
  cam: { tx: -140, ty: -20, zoom: 1.0 },
  dragging: false,
  dragMoved: false,
  dragStart: { x: 0, y: 0, tx: 0, ty: 0 },
};

// Lightweight WebAudio medieval UI feedback (NO BGM as requested)
let audioCtx = null;
function playSfx(kind = 'click') {
  if (!ui.sfxEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (kind === 'click') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.055);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now); osc.stop(now + 0.06);
    } else if (kind === 'coin') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.setValueAtTime(1560, now + 0.05);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now); osc.stop(now + 0.18);
    } else if (kind === 'horn') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(196, now);
      osc.frequency.linearRampToValueAtTime(293.6, now + 0.25);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      osc.start(now); osc.stop(now + 0.52);
    }
  } catch (_) {}
}

function toast(msg, isErr = false) {
  const box = document.getElementById('toast-box');
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

function crestHTML(realm, size = 26) {
  const c = realm.crest || { bg: realm.color, fg: '#fff', sym: '♛' };
  return `<span class="crest-badge" style="width:${size}px;height:${Math.round(size * 1.08)}px;background:${c.bg};color:${c.fg};font-size:${Math.round(size * 0.5)}px">${c.sym}</span>`;
}

function portraitSrc(key) {
  return PORTRAITS[key] || PORTRAITS.france_charles;
}

function formatDate(d) {
  return `${d.year}年${d.month}月${d.day}日`;
}

// ================= TITLE / SCENARIO SCREEN =================

function renderTitleScreen() {
  const scr = document.getElementById('title-screen');
  scr.style.backgroundImage = `url(${PORTRAITS.title_bg})`;
  scr.style.display = 'flex';
  document.getElementById('game-root').classList.remove('active');

  const hasSave = [1, 2, 3].some(i => STORE.getItem(`ck1444_slot_${i}`));
  const featuredIds = [
    'VEN', 'FLO', 'TEU', 'WAL', 'ALB', 'SCO', 'GRA',
    'BYZ', 'TUR', 'FRA', 'HAB', 'CAS', 'BUR', 'POL', 'HUN', 'MOS',
  ];

  const tabFeatured = document.getElementById('tab-featured');
  const tabFreepick = document.getElementById('tab-freepick');
  tabFeatured.classList.toggle('active', ui.titleTab === 'featured');
  tabFreepick.classList.toggle('active', ui.titleTab === 'freepick');

  const btnLoadTitle = document.getElementById('btn-title-load');
  btnLoadTitle.style.display = hasSave ? 'inline-flex' : 'none';

  const body = document.getElementById('title-body');
  if (ui.titleTab === 'featured') {
    body.className = 'scenario-grid';
    body.innerHTML = featuredIds.map(id => {
      const r = REALMS_INIT[id];
      const provCnt = MAP_GEO.provinces.filter(p => p.realm === id).length;
      const isHard = r.difficulty === '極難' || r.difficulty === '挑戰';
      return `
        <div class="scenario-card ${ui.pickedRealm === id ? 'selected' : ''}" data-pick="${id}">
          <div class="sc-top">
            <img class="sc-portrait" src="${portraitSrc(r.portrait)}" alt="${r.name}">
            <div style="min-width:0;flex:1">
              <div class="sc-title-row">
                ${crestHTML(r, 22)}
                <span class="sc-name">${r.name}</span>
                <span class="sc-diff ${isHard ? 'hard' : ''}">${r.difficulty || '標準'}</span>
              </div>
              <div class="sc-dynasty">${r.dynasty}</div>
              <div class="sc-dynasty" style="color:#e5cfa0;margin-top:2px">${r.title}・${r.ruler}</div>
            </div>
          </div>
          <div class="sc-blurb">${r.blurb}</div>
          <div class="sc-meta">
            <span>${RELIGIONS[r.religion].icon} ${RELIGIONS[r.religion].name}</span>
            <span>領地 ${provCnt} 省</span>
            <span>軍/管/謀 ${r.stats[1]}/${r.stats[2]}/${r.stats[3]}</span>
          </div>
        </div>
      `;
    }).join('');
    body.querySelectorAll('[data-pick]').forEach(el => {
      el.onclick = () => {
        playSfx('click');
        ui.pickedRealm = el.dataset.pick;
        renderTitleScreen();
      };
      el.ondblclick = () => startCampaign(el.dataset.pick);
    });
  } else {
    body.className = 'freepick-wrap';
    const r = REALMS_INIT[ui.pickedRealm] || REALMS_INIT.VEN;
    const provCnt = MAP_GEO.provinces.filter(p => p.realm === r.id).length;
    body.innerHTML = `
      <div class="freepick-map-box">
        <svg id="freepick-svg" viewBox="140 20 1044 808" preserveAspectRatio="xMidYMid meet">
          <g id="fp-provs"></g>
        </svg>
      </div>
      <div class="freepick-info">
        <div class="sc-top">
          <img class="sc-portrait" src="${portraitSrc(r.portrait)}" alt="${r.name}" style="width:66px;height:66px">
          <div>
            <div class="sc-title-row">${crestHTML(r, 24)}<span class="sc-name" style="font-size:18px">${r.name}</span></div>
            <div class="sc-dynasty">${r.nameEn} · ${GOV_TYPES[r.gov].name}</div>
            <div class="sc-dynasty" style="color:#e5cfa0;margin-top:3px">${r.dynasty}</div>
          </div>
        </div>
        <div class="p-card">
          <div style="font-weight:700;color:var(--brass-bright);margin-bottom:4px">${r.title}：${r.ruler}（${r.age} 歲）</div>
          <div style="font-size:12px;color:var(--text-muted);font-style:italic;margin-bottom:8px">「${r.motto}」</div>
          <div class="stat-grid-5">
            ${['外交','軍事','管理','陰謀','學識'].map((lbl, i) => `
              <div class="stat-box"><div class="s-lbl">${lbl}</div><div class="s-num tabular">${r.stats[i]}</div></div>
            `).join('')}
          </div>
        </div>
        <div class="sc-blurb">${r.blurb}</div>
        <div class="sc-meta">
          <span>${RELIGIONS[r.religion].icon} ${RELIGIONS[r.religion].name}</span>
          <span>初始領地：${provCnt} 省</span>
          <span>金庫：${r.gold}</span>
        </div>
        <div style="font-size:11px;color:var(--text-muted)">提示：點擊左側 1444 地圖上的任意國家或城邦（共 57 國）即可自由扮演！</div>
      </div>
    `;
    const g = body.querySelector('#fp-provs');
    for (const p of MAP_GEO.provinces) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const ownerDef = REALMS_INIT[p.realm];
      path.setAttribute('d', p.d);
      path.setAttribute('fill', ownerDef ? ownerDef.color : '#aaa');
      path.setAttribute('class', 'prov-path' + (p.realm === ui.pickedRealm ? ' selected' : ''));
      path.addEventListener('click', () => {
        playSfx('click');
        ui.pickedRealm = p.realm;
        renderTitleScreen();
      });
      path.addEventListener('mouseenter', (e) => {
        showTooltip(e, `<b>${ownerDef?.name || p.realm}</b><br><span style="color:#b5a284">${p.name}（${p.nameEn}）</span>`);
      });
      path.addEventListener('mousemove', moveTooltip);
      path.addEventListener('mouseleave', hideTooltip);
      g.appendChild(path);
    }
  }

  const pickedDef = REALMS_INIT[ui.pickedRealm];
  document.getElementById('title-picked-summary').innerHTML =
    `已選擇：${crestHTML(pickedDef, 20)} <strong style="color:var(--brass-bright)">${pickedDef.name}</strong>（${pickedDef.dynasty}・${pickedDef.ruler}）`;
}

function startCampaign(realmId, loadedJson = null) {
  playSfx('horn');
  if (loadedJson) {
    loadedJson = JSON.stringify(JSON.parse(loadedJson), (k, v) => typeof v === 'string' ? v.replace(/[<>]/g, '') : v);
    engine.deserialize(loadedJson);
  } else {
    engine.newGame(realmId);
  }
  ui.screen = 'game';
  ui.selectedProvId = engine.state.realms[engine.state.playerId]?.capital || null;
  ui.selectedArmyId = null;
  document.getElementById('title-screen').style.display = 'none';
  document.getElementById('game-root').classList.add('active');
  buildStaticMapDOM();
  focusOnProvince(engine.state.realms[engine.state.playerId]?.capital, 1.55);
  renderAll();
}

// ================= INTERACTIVE ZOOMABLE VECTOR MAP =================

const SVG_NS = 'http://www.w3.org/2000/svg';
const provPathMap = new Map();

function buildStaticMapDOM() {
  const provLayer = document.getElementById('layer-provinces');
  const occLayer = document.getElementById('layer-occupations');
  const seaLayer = document.getElementById('layer-sealanes');
  provLayer.innerHTML = '';
  occLayer.innerHTML = '';
  seaLayer.innerHTML = '';
  provPathMap.clear();

  // Sea lanes
  const pById = engine.state.provinces;
  for (const [aId, bId] of MAP_GEO.seaLinks) {
    const a = pById[aId]; const b = pById[bId];
    if (!a || !b) continue;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', a.x); line.setAttribute('y1', a.y);
    line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
    line.setAttribute('class', 'sea-lane');
    seaLayer.appendChild(line);
  }

  // Province polygons
  for (const p of Object.values(engine.state.provinces)) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', p.d);
    path.setAttribute('data-pid', p.id);
    path.setAttribute('class', 'prov-path');
    path.addEventListener('click', (e) => {
      if (ui.dragMoved) return;
      e.stopPropagation();
      onProvinceClick(p.id);
    });
    path.addEventListener('mouseenter', (e) => showProvinceTooltip(e, p.id));
    path.addEventListener('mousemove', moveTooltip);
    path.addEventListener('mouseleave', hideTooltip);
    provLayer.appendChild(path);
    provPathMap.set(p.id, path);
  }
}

function getProvinceFill(p) {
  const s = engine.state;
  const owner = s.realms[p.owner];
  const player = s.realms[s.playerId];
  if (ui.mapMode === 'political') {
    return owner ? owner.color : '#888';
  }
  if (ui.mapMode === 'diplomacy') {
    if (p.owner === s.playerId) return '#d8ad48';
    if (engine.isAtWarWith(s.playerId, p.owner)) return '#c4423b';
    if (player.allies.includes(p.owner)) return '#4b9c69';
    if (player.claims.includes(p.id)) return '#d98a36';
    if (engine.hasTruce(s.playerId, p.owner)) return '#5b8ab8';
    return '#7c766c';
  }
  if (ui.mapMode === 'religion') {
    return RELIGIONS[owner?.religion]?.color || '#888';
  }
  if (ui.mapMode === 'economy') {
    const ratio = Math.min(1, (p.dev - 4) / 16);
    const r = Math.round(130 + ratio * 110);
    const g = Math.round(115 + ratio * 85);
    const b = Math.round(78 - ratio * 28);
    return `rgb(${r},${g},${b})`;
  }
  if (ui.mapMode === 'terrain') {
    return TERRAIN_INFO[p.terrain]?.color || '#9ab078';
  }
  return owner?.color || '#888';
}

function renderMapDynamic() {
  const s = engine.state;
  if (!s) return;

  const occLayer = document.getElementById('layer-occupations');
  const labelLayer = document.getElementById('layer-labels');
  const armyLayer = document.getElementById('layer-armies');
  occLayer.innerHTML = '';
  labelLayer.innerHTML = '';
  armyLayer.innerHTML = '';

  const realmCenters = {};
  const zoom = ui.cam.zoom;

  // 1. Update province fills, selection borders, and occupation hatching
  for (const p of Object.values(s.provinces)) {
    const path = provPathMap.get(p.id);
    if (!path) continue;
    path.setAttribute('fill', getProvinceFill(p));
    let cls = 'prov-path';
    if (p.owner === s.playerId) cls += ' player-own';
    if (p.id === ui.selectedProvId) cls += ' selected';
    if (s.wars.some(w => w.warGoal === p.id && (w.attackers.includes(s.playerId) || w.defenders.includes(s.playerId)))) {
      cls += ' war-target';
    }
    path.setAttribute('class', cls);

    // Occupation overlay stripes
    if (p.controller !== p.owner) {
      const occ = document.createElementNS(SVG_NS, 'path');
      occ.setAttribute('d', p.d);
      occ.setAttribute('fill', 'url(#hatch-occupied)');
      occ.setAttribute('stroke', s.realms[p.controller]?.color || '#c43a34');
      occ.setAttribute('stroke-width', '1.4');
      occ.style.pointerEvents = 'none';
      occLayer.appendChild(occ);
    }

    // Accumulate weighted centroid for realm labels
    if (!realmCenters[p.owner]) realmCenters[p.owner] = { sx: 0, sy: 0, w: 0, count: 0 };
    const weight = Math.max(20, p.area || 40);
    realmCenters[p.owner].sx += p.x * weight;
    realmCenters[p.owner].sy += p.y * weight;
    realmCenters[p.owner].w += weight;
    realmCenters[p.owner].count += 1;
  }

  // 2. Semantic LOD Labels
  // Show macro realm names when zoomed out; switch cleanly to individual province labels when zoomed in
  const showProvinces = zoom >= 1.55;
  if (!showProvinces) {
    for (const [rid, rc] of Object.entries(realmCenters)) {
      const r = s.realms[rid];
      if (!r) continue;
      const cx = rc.sx / rc.w;
      const cy = rc.sy / rc.w;
      const baseSize = rc.count >= 4 ? 13 : (rc.count >= 2 ? 10.5 : 8.5);
      const fontSize = Math.max(5.5, baseSize / Math.pow(zoom, 0.45));
      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('x', cx);
      txt.setAttribute('y', cy);
      txt.setAttribute('class', 'realm-label');
      txt.setAttribute('font-size', fontSize.toFixed(1));
      txt.textContent = r.name.replace(/王國|公國|共和國|蘇丹國|大公國|選侯國|帝國|侯國|埃米爾國|專制國|聯盟/g, '');
      labelLayer.appendChild(txt);
    }
  }

  // Individual province labels + capitals + siege progress rings
  for (const p of Object.values(s.provinces)) {
    const owner = s.realms[p.owner];
    const isCap = owner && owner.capital === p.id;
    if (showProvinces) {
      const pTxt = document.createElementNS(SVG_NS, 'text');
      pTxt.setAttribute('x', p.x);
      pTxt.setAttribute('y', p.y + 4 / Math.sqrt(zoom));
      pTxt.setAttribute('class', 'prov-label');
      pTxt.setAttribute('font-size', (10.5 / Math.pow(zoom, 0.72)).toFixed(1));
      pTxt.textContent = (isCap ? '★ ' : '') + p.name;
      labelLayer.appendChild(pTxt);

      // Fort badge when zoomed closely
      if (zoom >= 2.2) {
        const fort = document.createElementNS(SVG_NS, 'text');
        fort.setAttribute('x', p.x);
        fort.setAttribute('y', p.y + 13 / Math.pow(zoom, 0.72));
        fort.setAttribute('class', 'prov-label');
        fort.setAttribute('font-size', (8.2 / Math.pow(zoom, 0.72)).toFixed(1));
        fort.setAttribute('fill', '#523416');
        fort.textContent = `♜${engine.getFortLevel(p)} · 發展${p.dev}`;
        labelLayer.appendChild(fort);
      }
    } else if (isCap && (p.owner === s.playerId || zoom >= 1.2)) {
      const star = document.createElementNS(SVG_NS, 'circle');
      star.setAttribute('cx', p.x);
      star.setAttribute('cy', p.y - 7);
      star.setAttribute('r', 2.4 / Math.sqrt(zoom));
      star.setAttribute('fill', p.owner === s.playerId ? '#ffe168' : '#f4e6c2');
      star.setAttribute('stroke', '#2a1d12');
      star.setAttribute('stroke-width', 0.7);
      star.style.pointerEvents = 'none';
      labelLayer.appendChild(star);
    }

    // Active Siege Ring
    if (p.siege) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.style.pointerEvents = 'none';
      const rRing = 11 / Math.pow(zoom, 0.55);
      const circBg = document.createElementNS(SVG_NS, 'circle');
      circBg.setAttribute('cx', p.x); circBg.setAttribute('cy', p.y); circBg.setAttribute('r', rRing);
      circBg.setAttribute('fill', 'rgba(20,12,8,0.65)');
      circBg.setAttribute('stroke', '#d85048');
      circBg.setAttribute('stroke-width', 2 / Math.pow(zoom, 0.55));
      g.appendChild(circBg);
      const pct = document.createElementNS(SVG_NS, 'text');
      pct.setAttribute('x', p.x); pct.setAttribute('y', p.y + 1);
      pct.setAttribute('text-anchor', 'middle'); pct.setAttribute('dominant-baseline', 'central');
      pct.setAttribute('fill', '#ffe29c'); pct.setAttribute('font-weight', '700');
      pct.setAttribute('font-size', (8.5 / Math.pow(zoom, 0.55)).toFixed(1));
      pct.textContent = `🔥${Math.round(p.siege.progress)}%`;
      g.appendChild(pct);
      armyLayer.appendChild(g);
    }
  }

  // 3. Armies & Animated March Arrows
  const scaleInv = 1 / Math.pow(zoom, 0.58);
  const provOffsetCount = {};
  for (const army of s.armies) {
    const p = s.provinces[army.provinceId];
    if (!p) continue;
    const realm = s.realms[army.realmId];
    if (!realm) continue;

    let ax = p.x;
    let ay = p.y;
    if (army.path && army.path.length > 0) {
      const nextP = s.provinces[army.path[0]];
      if (nextP) {
        // Draw full march route
        const pts = [[p.x, p.y], ...army.path.map(id => [s.provinces[id].x, s.provinces[id].y])];
        const poly = document.createElementNS(SVG_NS, 'polyline');
        poly.setAttribute('points', pts.map(pt => pt.join(',')).join(' '));
        poly.setAttribute('class', 'march-line');
        poly.setAttribute('stroke-width', (2.2 * scaleInv).toFixed(1));
        if (army.realmId !== s.playerId) poly.setAttribute('stroke', '#e06055');
        armyLayer.appendChild(poly);

        // Interpolate position along current segment
        ax = p.x + (nextP.x - p.x) * army.moveProgress;
        ay = p.y + (nextP.y - p.y) * army.moveProgress;
      }
    }

    const slot = provOffsetCount[army.provinceId] || 0;
    provOffsetCount[army.provinceId] = slot + 1;
    ay -= (10 + slot * 15) * scaleInv;

    const totalMen = army.levies + army.maaMen;
    const isPlayer = army.realmId === s.playerId;
    const isHostile = engine.isAtWarWith(s.playerId, army.realmId);
    const isSel = ui.selectedArmyId === army.id;

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'army-token' + (isSel ? ' selected' : ''));
    g.setAttribute('transform', `translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) scale(${scaleInv.toFixed(3)})`);

    const pill = document.createElementNS(SVG_NS, 'rect');
    pill.setAttribute('x', -24); pill.setAttribute('y', -10);
    pill.setAttribute('width', 48); pill.setAttribute('height', 19);
    pill.setAttribute('rx', 4);
    pill.setAttribute('class', 'army-pill');
    pill.setAttribute('fill', isPlayer ? '#1f4e32' : (isHostile ? '#7a1f1b' : '#2a221b'));
    pill.setAttribute('stroke', isSel ? '#ffe268' : (isPlayer ? '#80e0a0' : (isHostile ? '#ff847c' : '#b8944f')));
    pill.setAttribute('stroke-width', isSel ? 2.4 : 1.3);
    g.appendChild(pill);

    const lbl = document.createElementNS(SVG_NS, 'text');
    lbl.setAttribute('x', 0); lbl.setAttribute('y', 0.5);
    lbl.setAttribute('text-anchor', 'middle'); lbl.setAttribute('dominant-baseline', 'central');
    lbl.setAttribute('fill', '#fff8e8'); lbl.setAttribute('font-size', '10.5'); lbl.setAttribute('font-weight', '700');
    lbl.textContent = `${realm.crest?.sym || '⚔'} ${totalMen >= 1000 ? (totalMen / 1000).toFixed(1) + 'k' : totalMen}`;
    g.appendChild(lbl);

    // Morale micro-bar
    const mbar = document.createElementNS(SVG_NS, 'rect');
    mbar.setAttribute('x', -21); mbar.setAttribute('y', 6.5);
    mbar.setAttribute('width', (42 * (army.morale / 100)).toFixed(1)); mbar.setAttribute('height', 2);
    mbar.setAttribute('fill', army.morale > 40 ? '#74d68e' : '#e85d54');
    g.appendChild(mbar);

    g.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isPlayer) {
        playSfx('click');
        ui.selectedArmyId = (ui.selectedArmyId === army.id) ? null : army.id;
        updateArmyBanner();
        renderMapDynamic();
      } else {
        onProvinceClick(army.provinceId);
      }
    });
    armyLayer.appendChild(g);
  }

  // 4. Active Battles Crossed Swords Indicator
  for (const bat of s.battles) {
    const p = s.provinces[bat.provinceId];
    if (!p) continue;
    const badge = document.createElementNS(SVG_NS, 'text');
    badge.setAttribute('x', p.x); badge.setAttribute('y', p.y - 22 * scaleInv);
    badge.setAttribute('text-anchor', 'middle'); badge.setAttribute('font-size', (18 * scaleInv).toFixed(1));
    badge.style.pointerEvents = 'none';
    badge.textContent = '⚔️';
    armyLayer.appendChild(badge);
  }
}

// ================= CAMERA PAN & ZOOM =================

function applyCamera() {
  const camEl = document.getElementById('map-camera');
  if (!camEl) return;
  camEl.setAttribute('transform', `translate(${ui.cam.tx.toFixed(2)}, ${ui.cam.ty.toFixed(2)}) scale(${ui.cam.zoom.toFixed(4)})`);
  const pct = document.getElementById('zoom-pct');
  if (pct) pct.textContent = `${Math.round(ui.cam.zoom * 100)}%`;
}

function zoomAtScreenPoint(factor, clientX, clientY) {
  const svg = document.getElementById('world-svg');
  const pt = svg.createSVGPoint();
  pt.x = clientX; pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return;
  const svgPt = pt.matrixTransform(ctm.inverse());

  const oldZoom = ui.cam.zoom;
  const newZoom = Math.max(0.85, Math.min(6.5, oldZoom * factor));
  const wx = (svgPt.x - ui.cam.tx) / oldZoom;
  const wy = (svgPt.y - ui.cam.ty) / oldZoom;

  ui.cam.zoom = newZoom;
  ui.cam.tx = svgPt.x - wx * newZoom;
  ui.cam.ty = svgPt.y - wy * newZoom;
  clampCamera();
  applyCamera();
  renderMapDynamic();
}

function zoomCenter(factor) {
  const svg = document.getElementById('world-svg');
  const rect = svg.getBoundingClientRect();
  zoomAtScreenPoint(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function resetCamera() {
  ui.cam = { tx: -140, ty: -20, zoom: 1.0 };
  applyCamera();
  renderMapDynamic();
}

function focusOnProvince(provId, targetZoom = 2.1) {
  const p = engine.state?.provinces[provId];
  if (!p) return resetCamera();
  ui.cam.zoom = Math.max(0.85, Math.min(6.5, targetZoom));
  // Center world (p.x, p.y) into SVG viewBox center (522, 404)
  ui.cam.tx = 522 - p.x * ui.cam.zoom;
  ui.cam.ty = 404 - p.y * ui.cam.zoom;
  clampCamera();
  applyCamera();
  renderMapDynamic();
}

function clampCamera() {
  const z = ui.cam.zoom;
  // Soft bounds so Europe always remains reachable
  const minTx = 1044 - 1220 * z;
  const maxTx = -80 * z;
  const minTy = 808 - 860 * z;
  const maxTy = 40;
  ui.cam.tx = Math.max(Math.min(minTx, maxTx), Math.min(Math.max(minTx, maxTx), ui.cam.tx));
  ui.cam.ty = Math.max(Math.min(minTy, maxTy), Math.min(Math.max(minTy, maxTy), ui.cam.ty));
}

function setupMapInteractions() {
  const vp = document.getElementById('map-viewport');
  const svg = document.getElementById('world-svg');

  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : (1 / 1.18);
    zoomAtScreenPoint(factor, e.clientX, e.clientY);
  }, { passive: false });

  vp.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      // Right-click cancels army selection
      if (ui.selectedArmyId) {
        ui.selectedArmyId = null;
        updateArmyBanner();
        renderMapDynamic();
      }
      return;
    }
    if (e.button !== 0) return;
    // Don't start drag on floating controls
    if (e.target.closest('#right-inspector, #zoom-controls, #map-modes, #dock-toggle-btn, #army-banner')) return;
    ui.dragging = true;
    ui.dragMoved = false;
    ui.dragStart = { x: e.clientX, y: e.clientY, tx: ui.cam.tx, ty: ui.cam.ty };
    vp.classList.add('dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!ui.dragging) return;
    const dx = e.clientX - ui.dragStart.x;
    const dy = e.clientY - ui.dragStart.y;
    if (Math.hypot(dx, dy) > 4) ui.dragMoved = true;
    const ctm = svg.getScreenCTM();
    const scaleX = ctm ? ctm.a : 1;
    const scaleY = ctm ? ctm.d : 1;
    ui.cam.tx = ui.dragStart.tx + dx / scaleX;
    ui.cam.ty = ui.dragStart.ty + dy / scaleY;
    clampCamera();
    applyCamera();
  });

  window.addEventListener('pointerup', () => {
    if (ui.dragging) {
      ui.dragging = false;
      vp.classList.remove('dragging');
      setTimeout(() => { ui.dragMoved = false; }, 10);
    }
  });

  vp.addEventListener('contextmenu', (e) => e.preventDefault());

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (ui.screen !== 'game') return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    const openModal = document.querySelector('.modal-backdrop.open');
    if (openModal) {
      if (e.key === 'Escape' && openModal.id !== 'event-modal-bd') openModal.classList.remove('open');
      return;
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!engine.state.pendingEvent) {
        engine.state.paused = !engine.state.paused;
        renderTopBar();
      }
    } else if (e.key >= '1' && e.key <= '5') {
      engine.state.speed = Number(e.key);
      engine.state.paused = false;
      renderTopBar();
    } else if (e.key === '+' || e.key === '=') {
      zoomCenter(1.22);
    } else if (e.key === '-' || e.key === '_') {
      zoomCenter(1 / 1.22);
    } else if (e.key === 'Escape') {
      ui.selectedArmyId = null;
      updateArmyBanner();
      renderMapDynamic();
    } else if (k === 'w' || e.key === 'ArrowUp') { ui.cam.ty += 45; clampCamera(); applyCamera(); }
    else if (k === 's' || e.key === 'ArrowDown') { ui.cam.ty -= 45; clampCamera(); applyCamera(); }
    else if (k === 'a' || e.key === 'ArrowLeft') { ui.cam.tx += 45; clampCamera(); applyCamera(); }
    else if (k === 'd' || e.key === 'ArrowRight') { ui.cam.tx -= 45; clampCamera(); applyCamera(); }
  });
}

function updateArmyBanner() {
  const banner = document.getElementById('army-banner');
  const vp = document.getElementById('map-viewport');
  const army = engine.state?.armies.find(a => a.id === ui.selectedArmyId);
  if (army) {
    banner.classList.add('show');
    vp.classList.add('army-order-mode');
    document.getElementById('army-banner-text').textContent =
      `⚔ 指揮「${army.name}」（${(army.levies + army.maaMen).toLocaleString()} 人）：點擊任意行省行軍，右鍵或 Esc 取消`;
  } else {
    ui.selectedArmyId = null;
    banner.classList.remove('show');
    vp.classList.remove('army-order-mode');
  }
}

function onProvinceClick(provId) {
  playSfx('click');
  // If player has an army selected -> issue march order!
  if (ui.selectedArmyId) {
    const res = engine.orderArmyMove(ui.selectedArmyId, provId);
    if (res.ok) {
      toast(`王師奉命開拔前往「${engine.state.provinces[provId].name}」！`);
      if (engine.state.paused) engine.state.paused = false;
      renderAll();
    } else {
      toast(res.msg, true);
    }
    return;
  }
  ui.selectedProvId = provId;
  renderMapDynamic();
  renderRightInspector();
}

// ================= TOOLTIP =================

function showTooltip(e, html) {
  const tt = document.getElementById('map-tooltip');
  tt.innerHTML = html;
  tt.style.display = 'block';
  moveTooltip(e);
}
function moveTooltip(e) {
  const tt = document.getElementById('map-tooltip');
  tt.style.left = Math.min(window.innerWidth - 255, e.clientX + 14) + 'px';
  tt.style.top = Math.min(window.innerHeight - 110, e.clientY + 14) + 'px';
}
function hideTooltip() {
  document.getElementById('map-tooltip').style.display = 'none';
}
function showProvinceTooltip(e, provId) {
  const p = engine.state.provinces[provId];
  const r = engine.state.realms[p.owner];
  const ter = TERRAIN_INFO[p.terrain];
  const rel = RELIGIONS[r?.religion];
  const occNote = p.controller !== p.owner
    ? `<div style="color:#ff8f88">🔥 由 ${engine.state.realms[p.controller]?.name} 佔領中</div>` : '';
  const hint = ui.selectedArmyId ? `<div style="color:#ffe27a;margin-top:3px">👉 點擊下達行軍命令</div>` : '';
  showTooltip(e, `
    <div style="font-weight:700;color:var(--brass-bright)">${p.name} <span style="font-weight:400;color:#b5a284">${p.nameEn}</span></div>
    <div>所屬：<b>${r?.name}</b>（${r?.dynasty.split(' ')[0]}）</div>
    <div style="color:#c8baa0;font-size:11px;margin-top:2px">${rel?.icon} ${rel?.name} · ${ter?.name} · 發展 ${p.dev} · 堡壘 ${engine.getFortLevel(p)}</div>
    ${occNote}${hint}
  `);
}

// ================= HUD & PANELS RENDERING =================


const CK_LV = { low: '低', normal: '標準', high: '重' };
function lifestyleCardHTML(r) {
  const cur = r.lifestyle;
  const focusDef = cur ? LIFESTYLES[cur.focus] : null;
  return `
      <div class="p-card">
        <div class="p-card-title"><span>生活方式 Lifestyle</span><span class="tabular" style="font-size:11px;color:var(--text-muted)">${cur ? `經驗 ${Math.floor(cur.xp)}` : '尚未選擇'}</span></div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px">
          ${Object.values(LIFESTYLES).map(ls => `<button class="chip-btn ${cur && cur.focus === ls.id ? 'active' : ''}" data-ck="lifestyle" data-f="${ls.id}" title="${ls.desc}">${ls.icon} ${ls.name}</button>`).join('')}
        </div>
        ${focusDef ? `<div style="font-size:11px;color:var(--text-muted);margin-bottom:5px">${focusDef.desc}</div>
        ${focusDef.perks.map(pk => {
          const has = cur.perks.includes(pk.id);
          return `<div class="list-row"><div><div class="row-title">${pk.name}</div><div class="row-sub">${pk.desc}</div></div>${has ? '<span style="color:#79cf91;font-size:11px">已解鎖</span>' : `<button class="btn-brass btn-sm" data-ck="perk" data-p="${pk.id}">解鎖 ${pk.cost}</button>`}</div>`;
        }).join('')}` : ''}
      </div>`;
}
function hreCardHTML(r) {
  const hre = engine.state.hre;
  if (!hre) return '';
  const isEmp = hre.emperorId === r.id;
  const inHre = hre.members.includes(r.id);
  const emp = engine.state.realms[hre.emperorId];
  return `
      <div class="p-card">
        <div class="p-card-title"><span>🦅 神聖羅馬帝國</span><span class="tabular" style="font-size:11px;color:var(--text-muted)">權威 ${Math.floor(hre.authority)}</span></div>
        <div style="font-size:11px;color:var(--text-muted);line-height:1.6">皇帝：<b style="color:var(--brass-bright)">${emp ? emp.name : '空缺'}</b> · 選帝侯 ${hre.electors.length} 位 · 成員 ${hre.members.length} 國 · 已通過改革 ${hre.reforms.length} 項${inHre ? '<br>你的國家是帝國成員。' : ''}</div>
        ${isEmp ? `<div style="display:flex;gap:5px;margin-top:6px"><button class="btn-brass btn-sm" data-ck="hre" data-a="pass_reform">頒布改革</button><button class="btn-brass btn-sm" data-ck="hre" data-a="imperial_tax">帝國特稅（15權威）</button></div>` : ''}
      </div>`;
}
function bindCkActions() {
  document.getElementById('dock-body').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ck]');
    if (!b || !engine.state) return;
    const pid = engine.state.playerId;
    let res = null;
    const k = b.dataset.ck;
    if (k === 'lifestyle') res = engine.setLifestyle(pid, b.dataset.f);
    else if (k === 'perk') res = engine.unlockLifestylePerk(pid, b.dataset.p);
    else if (k === 'hre') res = engine.performHreAction(pid, b.dataset.a);
    else if (k === 'contract') res = engine.setVassalContract(pid, b.dataset.v, b.dataset.tax, b.dataset.levy);
    if (res) { playSfx('click'); if (!res.ok) toast(res.msg, true); renderAll(); }
  });
}
function renderAlertsAndLegend() {
  const ab = document.getElementById('alerts-banner');
  if (ab) {
    const al = engine.getPlayerAlerts().slice(0, 3);
    ab.innerHTML = al.map(a => `<div class="alert-chip ${a.severity}" data-tab="${a.action?.tab || ''}" title="${a.detail}">${a.severity === 'danger' ? '⚠' : 'ℹ'} ${a.title}</div>`).join('');
    ab.querySelectorAll('.alert-chip').forEach(c => c.onclick = () => { if (c.dataset.tab) { ui.leftTab = c.dataset.tab; renderLeftDock(); } });
  }
  const lg = document.getElementById('map-legend');
  if (lg) {
    const L = {
      political: [['#c9a24b','國家疆域']], diplomacy: [['#4a9fd8','你的國家'],['#79cf91','盟友'],['#d45850','交戰國']],
      religion: [['#d8c27a','天主教'],['#6aa7d8','東正教'],['#5fb37a','伊斯蘭'],['#9a7bc4','異教／其他']],
      economy: [['#3a5a3a','低發展'],['#b8a24a','中'],['#e8c67a','高發展']], terrain: [['#7a9a5a','平原'],['#6a6a5a','山地'],['#3f6a3f','森林'],['#c8b070','沙漠／草原']],
    };
    lg.innerHTML = `<b>圖例</b>` + (L[ui.mapMode] || []).map(([c,t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('');
  }
}

function renderAll() {
  if (!engine.state) return;
  renderTopBar();
  renderLeftDock();
  renderRightInspector();
  renderMapDynamic();
  updateArmyBanner();
  renderEventModal();
  renderAlertsAndLegend();
}

function renderTopBar() {
  const s = engine.state;
  const r = s.realms[s.playerId];
  if (!r) return;
  const eco = engine.getMonthlyEconomy(r.id);
  const mil = engine.getTotalMilitaryStrength(r.id);
  const facPow = engine.getFactionPowerPct(r.id);

  document.getElementById('hud-portrait-img').src = portraitSrc(r.portrait);
  document.getElementById('hud-realm-name').innerHTML = `${crestHTML(r, 18)} ${r.name}`;
  document.getElementById('hud-ruler-sub').textContent = `${r.title} ${r.ruler} · ${r.dynasty.split(' ')[0]}`;

  const deltaCls = eco.net >= 0 ? 'res-delta' : 'res-delta neg';
  const deltaStr = `${eco.net >= 0 ? '+' : ''}${eco.net.toFixed(1)}`;
  document.getElementById('top-resources').innerHTML = `
    <div class="res-pill" title="國庫金幣與月淨收支">
      <span>💰</span><span class="res-val tabular">${Math.floor(r.gold)}</span>
      <span class="${deltaCls} tabular">(${deltaStr})</span>
    </div>
    <div class="res-pill" title="王朝威望（宣戰、改革王權與繼承法所需）">
      <span>👑</span><span class="res-val tabular">${Math.floor(r.prestige)}</span>
    </div>
    <div class="res-pill" title="宗教虔誠（發動聖戰、教廷補助金所需）">
      <span>${RELIGIONS[r.religion].icon}</span><span class="res-val tabular">${Math.floor(r.piety)}</span>
    </div>
    <div class="res-pill" title="全國可動員與常備軍總兵力">
      <span>⚔</span><span class="res-val tabular">${mil.toLocaleString()}</span>
    </div>
    <div class="res-pill ${r.stress >= 70 ? 'warn' : ''}" title="君主壓力值（達 80 以上將引發精神崩潰）">
      <span>💢</span><span class="res-val tabular">${Math.round(r.stress)}</span>
    </div>
    <div class="res-pill ${r.ae >= 32 ? 'warn' : ''}" title="侵略擴張警戒值 AE（過高將招致鄰國聯合反制）">
      <span>🔥AE</span><span class="res-val tabular">${Math.round(r.ae)}</span>
    </div>
    ${facPow >= 65 ? `<div class="res-pill warn" title="封臣派系威脅度"><span>⚠派系</span><span class="res-val tabular">${facPow}%</span></div>` : ''}
  `;

  document.getElementById('hud-date').textContent = formatDate(s.date) + (s.paused ? ' ⏸' : '');
  document.getElementById('btn-pause').textContent = s.paused ? '▶' : '⏸';
  document.getElementById('btn-pause').classList.toggle('active', s.paused);
  document.querySelectorAll('.speed-num').forEach(btn => {
    btn.classList.toggle('active', !s.paused && Number(btn.dataset.spd) === s.speed);
  });
}

function renderLeftDock() {
  const dock = document.getElementById('left-dock');
  dock.classList.toggle('collapsed', ui.dockCollapsed);
  document.getElementById('dock-toggle-btn').textContent = ui.dockCollapsed ? '📜 展開政務' : '◀ 收合';

  document.querySelectorAll('.dock-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === ui.leftTab);
  });

  const s = engine.state;
  const r = s.realms[s.playerId];
  const body = document.getElementById('dock-body');
  if (!r) return;

  if (!r.alive) {
    body.innerHTML = `
      <div class="p-card" style="border-color:#d45850;text-align:center;padding:20px">
        <h3 class="serif" style="color:#ff9e96;font-size:18px;margin-bottom:8px">王朝覆滅</h3>
        <p style="font-size:12px;line-height:1.6;margin-bottom:12px">${r.name} 已失去所有領土。你在歷史中征戰贏得 ${s.score.warsWon} 場戰爭、歷經 ${s.score.monarchsRuled} 代君主。</p>
        <button class="btn-primary" id="btn-back-title-dead">返回 1444 開局選單</button>
      </div>
    `;
    document.getElementById('btn-back-title-dead').onclick = () => { ui.screen = 'title'; renderTitleScreen(); };
    return;
  }

  if (ui.leftTab === 'ruler') {
    const stats = engine.getEffectiveStats(r.id);
    const eco = engine.getMonthlyEconomy(r.id);
    const lawNames = { partition: '分割繼承制', primogeniture: '長子繼承制', elective: '選舉繼承制' };
    body.innerHTML = `
      <div class="p-card">
        <div class="sc-top" style="margin-bottom:9px">
          <img class="sc-portrait" src="${portraitSrc(r.portrait)}" style="width:62px;height:62px" alt="${r.ruler}">
          <div style="min-width:0;flex:1">
            <div style="font-family:var(--font-serif);font-size:15px;font-weight:700;color:var(--brass-bright)">${r.title}・${r.ruler}</div>
            <div style="font-size:11px;color:var(--text-muted)">${r.dynasty} · ${r.age} 歲</div>
            <div style="font-size:11px;color:#d6c7a8;margin-top:2px">健康 ${Math.round(r.health)}% · 恐怖值 ${Math.round(r.dread)}</div>
          </div>
        </div>
        <div class="stat-grid-5" style="margin-bottom:8px">
          ${['外交','軍事','管理','陰謀','學識'].map((lbl, i) => `
            <div class="stat-box"><div class="s-lbl">${lbl}</div><div class="s-num tabular">${stats[i]}</div></div>
          `).join('')}
        </div>
        <div class="trait-row">
          ${r.traits.map(tk => {
            const t = TRAITS[tk];
            return t ? `<span class="trait-chip" title="${t.desc}">${t.icon} ${t.name}</span>` : '';
          }).join('')}
        </div>
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>家族繼承與王權法令</span><span style="font-size:11px;color:var(--text-muted)">${lawNames[r.successionLaw]}</span></div>
        <div style="font-size:12px;margin-bottom:6px">
          <div>王儲繼承人：<b style="color:var(--brass-bright)">${r.heir}</b>（${r.heirAge} 歲）</div>
          <div style="color:var(--text-muted);margin-top:2px">配偶：${r.spouse?.name || '無'}（協助外交+${Math.floor((r.spouse?.dip||0)/4)} / 管理+${Math.floor((r.spouse?.ste||0)/4)}）</div>
        </div>
        <div style="margin-top:8px">
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">王權等級（目前 Lv.${r.crownAuth}，影響稅收與徵兵）</div>
          <div style="display:flex;gap:4px">
            ${[1,2,3].map(lv => `<button class="chip-btn ${r.crownAuth === lv ? 'active' : ''}" data-auth="${lv}">Lv.${lv}${lv > r.crownAuth ? ` (${lv*140}威望)` : ''}</button>`).join('')}
          </div>
        </div>
        <div style="margin-top:8px">
          <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">繼承法（分割繼承在老王駕崩時將動搖大國封臣）</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button class="chip-btn ${r.successionLaw === 'partition' ? 'active' : ''}" data-law="partition">分割繼承</button>
            <button class="chip-btn ${r.successionLaw === 'primogeniture' ? 'active' : ''}" data-law="primogeniture">長子繼承 (需王權2+220威望)</button>
            <button class="chip-btn ${r.successionLaw === 'elective' ? 'active' : ''}" data-law="elective">選舉制</button>
          </div>
        </div>
      </div>

      ${lifestyleCardHTML(r)}
      ${hreCardHTML(r)}

      <div class="p-card">
        <div class="p-card-title"><span>王室決議</span><span>月收 +${eco.tax} / 支 -${eco.expense}</span></div>
        <div style="display:flex;flex-direction:column;gap:6px">
          <button class="btn-brass btn-sm" data-dec="feast">🍷 舉辦宮廷盛宴（65金 → 壓力-30、全封臣好感+14）</button>
          <button class="btn-brass btn-sm" data-dec="pilgrimage">✠ 前往神聖朝聖（70金 → 虔誠+130、壓力-25）</button>
          <button class="btn-brass btn-sm" data-dec="tithe">💰 祈求宗教金援（120虔誠 → 金幣+140）</button>
        </div>
      </div>
    `;
    body.querySelectorAll('[data-auth]').forEach(b => b.onclick = () => {
      const res = engine.changeLaw(r.id, 'crownAuth', Number(b.dataset.auth));
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
    body.querySelectorAll('[data-law]').forEach(b => b.onclick = () => {
      const res = engine.changeLaw(r.id, 'successionLaw', b.dataset.law);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
    body.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => {
      const res = engine.papalOrFaithAction(r.id, b.dataset.dec);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); toast('已執行王室決議！'); renderAll(); }
    });
  } else if (ui.leftTab === 'military') {
    const maxL = engine.getMaxLevies(r.id);
    const myArmies = s.armies.filter(a => a.realmId === r.id);
    body.innerHTML = `
      <div class="p-card">
        <div class="p-card-title"><span>王師集結與兵源</span><span class="tabular">${Math.round(r.manpowerPool).toLocaleString()} / ${maxL.toLocaleString()}</span></div>
        <div class="meter-bar"><div class="meter-fill good" style="width:${Math.min(100, (r.manpowerPool / Math.max(1, maxL)) * 100)}%"></div></div>
        <div style="margin-top:9px;display:flex;gap:6px">
          ${myArmies.length === 0
            ? `<button class="btn-primary" style="flex:1" id="btn-raise-army">⚔ 集結全國王師</button>`
            : `<button class="btn-brass" style="flex:1" id="btn-select-army">🎯 指揮出征部隊</button>
               <button class="btn-danger" id="btn-disband-army">解散省費</button>`}
        </div>
        ${myArmies.map(a => `
          <div class="list-row" style="margin-top:8px">
            <div>
              <div class="row-title">${a.name}（${(a.levies + a.maaMen).toLocaleString()} 人）</div>
              <div class="row-sub">駐地：${s.provinces[a.provinceId]?.name} · 士氣 ${Math.round(a.morale)}% ${a.inBattle ? '· ⚔激戰中' : ''}</div>
            </div>
            <button class="btn-brass btn-sm" data-focus-army="${a.id}">定位</button>
          </div>
        `).join('')}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>精銳常備兵團 (Men-at-Arms)</span><span>最多各 5 隊</span></div>
        ${Object.values(MAA_TYPES).map(m => {
          const cnt = r.maa[m.id] || 0;
          return `
            <div class="list-row">
              <div style="min-width:0;flex:1">
                <div class="row-title">${m.icon} ${m.name} <span style="color:var(--brass-bright)">×${cnt}</span></div>
                <div class="row-sub">${m.desc}</div>
                <div class="row-sub">每隊 ${m.men} 人 · 維護 ${m.upkeep}金/月</div>
              </div>
              <button class="btn-brass btn-sm" data-maa="${m.id}" ${cnt >= 5 ? 'disabled' : ''}>招募 ${m.cost}金</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
    const btnRaise = document.getElementById('btn-raise-army');
    if (btnRaise) btnRaise.onclick = () => {
      const res = engine.raiseArmy(r.id);
      if (!res.ok) toast(res.msg, true);
      else {
        playSfx('horn');
        ui.selectedArmyId = res.army.id;
        focusOnProvince(res.army.provinceId, Math.max(ui.cam.zoom, 1.85));
        toast('王師已集結！請點擊地圖任意行省下達行軍指令');
        renderAll();
      }
    };
    const btnSel = document.getElementById('btn-select-army');
    if (btnSel) btnSel.onclick = () => {
      ui.selectedArmyId = myArmies[0].id;
      focusOnProvince(myArmies[0].provinceId, Math.max(ui.cam.zoom, 1.85));
      renderAll();
    };
    const btnDis = document.getElementById('btn-disband-army');
    if (btnDis) btnDis.onclick = () => {
      const res = engine.disbandArmy(myArmies[0].id);
      if (!res.ok) toast(res.msg, true);
      else { ui.selectedArmyId = null; toast('部隊已解散歸鄉，省下軍費。'); renderAll(); }
    };
    body.querySelectorAll('[data-focus-army]').forEach(b => b.onclick = () => {
      const a = myArmies.find(x => x.id === b.dataset.focusArmy);
      if (a) { ui.selectedArmyId = a.id; focusOnProvince(a.provinceId, 2.2); renderAll(); }
    });
    body.querySelectorAll('[data-maa]').forEach(b => b.onclick = () => {
      const res = engine.recruitMaa(r.id, b.dataset.maa);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
  } else if (ui.leftTab === 'vassals') {
    const facPow = engine.getFactionPowerPct(r.id);
    const councilDefs = [
      { key: 'chancellor', title: '🕊 外交大臣', tasks: [['relations','改善外交'],['ae','消減侵略警戒'],['vassals','安撫國內封臣']] },
      { key: 'marshal',    title: '⚔ 王國元帥', tasks: [['levies','擴編徵召兵'],['discipline','強化常備戰力'],['control','壓制封臣派系']] },
      { key: 'steward',    title: '💰 財政總管', tasks: [['tax','加強徵稅 (+16%)'],['dev','開發首都發展'],['build','降低建設成本']] },
      { key: 'spymaster',  title: '🗡 間諜總管', tasks: [['scheme','加速暗殺與宣稱'],['disrupt','反制外敵陰謀']] },
    ];
    body.innerHTML = `
      <div class="p-card">
        <div class="p-card-title"><span>封臣派系威脅</span><span class="tabular" style="color:${facPow>=80?'#ff8078':'var(--brass-bright)'}">${facPow}% / 80% 警戒線</span></div>
        <div class="meter-bar"><div class="meter-fill ${facPow>=80?'danger':''}" style="width:${Math.min(100, facPow)}%"></div></div>
        <div style="font-size:11px;color:var(--text-muted);margin-top:5px">
          不滿進度：${r.factionDiscontent}%（若派系實力 ≥ 80% 且不滿達 100%，將發出最後通牒！）
        </div>
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>內閣大臣指派</span></div>
        ${councilDefs.map(c => `
          <div style="margin-bottom:8px">
            <div style="font-size:12px;font-weight:600">${c.title}</div>
            <div class="council-opts">
              ${c.tasks.map(([tk, lbl]) => `
                <button class="chip-btn ${r.council[c.key] === tk ? 'active' : ''}" data-c="${c.key}" data-t="${tk}">${lbl}</button>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>國內主要封臣</span><span>共 ${r.vassals.length} 位</span></div>
        ${r.vassals.map(v => `
          <div class="list-row">
            <div>
              <div class="row-title">${v.title}・${v.name}</div>
              <div class="row-sub">權重 ${Math.round(v.powerShare*100)}% · 好感 <b style="color:${v.opinion>=15?'#79cf91':(v.opinion<0?'#ff8078':'#e8c67a')}">${Math.round(v.opinion)}</b></div>
              <div class="row-sub" style="margin-top:3px">封建契約 · 稅率 ${['low','normal','high'].map(l=>`<button class="chip-btn ${(v.taxLevel||'normal')===l?'active':''}" data-ck="contract" data-v="${v.id}" data-tax="${l}" data-levy="${v.levyLevel||'normal'}">${CK_LV[l]}</button>`).join('')} 徵兵 ${['low','normal','high'].map(l=>`<button class="chip-btn ${(v.levyLevel||'normal')===l?'active':''}" data-ck="contract" data-v="${v.id}" data-tax="${v.taxLevel||'normal'}" data-levy="${l}">${CK_LV[l]}</button>`).join('')}</div>
            </div>
            <button class="btn-brass btn-sm" data-gift-v="${v.id}">賞賜 45金</button>
          </div>
        `).join('')}
      </div>
    `;
    body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
      playSfx('click');
      r.council[b.dataset.c] = b.dataset.t;
      renderAll();
    });
    body.querySelectorAll('[data-gift-v]').forEach(b => b.onclick = () => {
      const res = engine.sendGift(r.id, b.dataset.giftV, true);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
  } else if (ui.leftTab === 'intrigue') {
    body.innerHTML = `
      <div class="p-card">
        <div class="p-card-title"><span>進行中的宮廷陰謀</span><span>${r.schemes.length} / 2</span></div>
        ${r.schemes.length === 0
          ? `<div style="font-size:12px;color:var(--text-muted);line-height:1.5">目前沒有執行中的陰謀。<br>點擊地圖上任意外國行省，即可發動「偽造宣稱」、「暗殺敵國君主」或「離間封臣同盟」！</div>`
          : r.schemes.map(sc => `
            <div class="list-row" style="flex-direction:column;align-items:stretch">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <span class="row-title">🗡 ${sc.label}</span>
                <span style="font-size:11px;color:var(--brass-bright)">成功率 ${sc.chance}%</span>
              </div>
              <div class="meter-bar"><div class="meter-fill" style="width:${sc.progress}%"></div></div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">
                <span style="font-size:11px;color:var(--text-muted)">進度 ${Math.round(sc.progress)}%</span>
                <div style="display:flex;gap:5px">
                  <button class="btn-brass btn-sm" data-bribe="${sc.id}" ${sc.bribes>=3?'disabled':''}>收買內應 45金 (+15%)</button>
                  <button class="btn-danger btn-sm" data-cancel-s="${sc.id}">中止</button>
                </div>
              </div>
            </div>
          `).join('')}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>現有領地宣稱權 (Claims)</span><span>${r.claims.length}</span></div>
        ${r.claims.length === 0
          ? `<div style="font-size:12px;color:var(--text-muted)">尚無對外宣稱。請偽造鄰國行省宣稱以取得正當開戰理由。</div>`
          : r.claims.map(pid => {
            const p = s.provinces[pid];
            if (!p) return '';
            const ow = s.realms[p.owner];
            return `
              <div class="list-row">
                <div>
                  <div class="row-title">📜 ${p.name}（${p.nameEn}）</div>
                  <div class="row-sub">現屬：${ow?.name || p.owner}</div>
                </div>
                <button class="btn-brass btn-sm" data-go-prov="${pid}">檢視</button>
              </div>
            `;
          }).join('')}
      </div>
    `;
    body.querySelectorAll('[data-bribe]').forEach(b => b.onclick = () => {
      const res = engine.bribeSchemeAgents(r.id, b.dataset.bribe);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
    body.querySelectorAll('[data-cancel-s]').forEach(b => b.onclick = () => {
      engine.cancelScheme(r.id, b.dataset.cancelS);
      renderAll();
    });
    body.querySelectorAll('[data-go-prov]').forEach(b => b.onclick = () => {
      ui.selectedProvId = b.dataset.goProv;
      focusOnProvince(b.dataset.goProv, 2.2);
      renderAll();
    });
  } else if (ui.leftTab === 'wars') {
    const myWars = engine.getRealmWars(r.id);
    body.innerHTML = `
      <div class="p-card">
        <div class="p-card-title"><span>進行中的戰爭</span><span>${myWars.length}</span></div>
        ${myWars.length === 0
          ? `<div style="font-size:12px;color:var(--text-muted)">王國目前處於和平時期。點擊地圖上的外國領土可發起外交聯姻或宣戰。</div>`
          : myWars.map(w => {
            const isAtk = w.attackers.includes(r.id);
            const myScore = isAtk ? w.warscore : -w.warscore;
            const enemyLeader = s.realms[isAtk ? w.leaderD : w.leaderA];
            return `
              <div class="list-row" style="flex-direction:column;align-items:stretch">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span class="row-title">⚔ ${w.name}</span>
                  <span style="font-weight:700;color:${myScore>=0?'#7ee098':'#ff847c'}">${myScore>=0?'+':''}${myScore}%</span>
                </div>
                <div class="row-sub">目標行省：${s.provinces[w.warGoal]?.name} · 敵方主導：${enemyLeader?.name}</div>
                <div class="meter-bar"><div class="meter-fill ${myScore>=0?'good':'danger'}" style="width:${Math.abs(myScore)}%"></div></div>
                <div style="margin-top:7px;display:flex;justify-content:flex-end">
                  <button class="btn-brass btn-sm" data-peace="${w.id}">🕊 談判和約</button>
                </div>
              </div>
            `;
          }).join('')}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>王室同盟 (${r.allies.length}/4)</span></div>
        ${r.allies.length === 0
          ? `<div style="font-size:12px;color:var(--text-muted)">尚無同盟國。與他國聯姻可締結攻守同盟。</div>`
          : r.allies.map(aid => {
            const al = s.realms[aid];
            if (!al || !al.alive) return '';
            return `
              <div class="list-row">
                <div style="display:flex;align-items:center;gap:7px">
                  ${crestHTML(al, 20)}
                  <div>
                    <div class="row-title">${al.name}</div>
                    <div class="row-sub">兵力 ${engine.getTotalMilitaryStrength(aid).toLocaleString()} · 關係 ${Math.round(al.opinions[r.id]||0)}</div>
                  </div>
                </div>
                <button class="btn-brass btn-sm" data-go-prov="${al.capital}">前往</button>
              </div>
            `;
          }).join('')}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>世界進行中的列強戰火</span><span>${s.wars.length}</span></div>
        ${s.wars.length === 0 ? `<div style="font-size:12px;color:var(--text-muted)">歐洲各地暫無大戰。</div>` : s.wars.slice(0, 6).map(w => `
          <div class="row-sub" style="padding:4px 0;border-bottom:1px solid var(--border-subtle)">
            ⚔ ${w.name}（戰分 ${w.warscore >= 0 ? '+' : ''}${w.warscore}%）
          </div>
        `).join('')}
      </div>
    `;
    body.querySelectorAll('[data-peace]').forEach(b => b.onclick = () => openPeaceModal(b.dataset.peace));
    body.querySelectorAll('[data-go-prov]').forEach(b => b.onclick = () => {
      ui.selectedProvId = b.dataset.goProv;
      focusOnProvince(b.dataset.goProv, 2.0);
      renderAll();
    });
  } else if (ui.leftTab === 'chronicle') {
    body.innerHTML = `
      <div class="p-card">
        <div class="p-card-title"><span>王朝編年史與天下大事</span></div>
        ${s.chronicle.map(item => `
          <div style="padding:6px 0;border-bottom:1px solid var(--border-subtle);font-size:12px;line-height:1.45">
            <span style="color:var(--brass);font-size:11px;margin-right:6px" class="tabular">${item.date}</span>
            <span>${item.text}</span>
          </div>
        `).join('')}
      </div>
    `;
  }
}

function renderRightInspector() {
  const panel = document.getElementById('right-inspector');
  const s = engine.state;
  const p = ui.selectedProvId && s?.provinces[ui.selectedProvId];
  if (!p) {
    panel.classList.remove('open');
    return;
  }
  panel.classList.add('open');
  const owner = s.realms[p.owner];
  const player = s.realms[s.playerId];
  const isOwn = p.owner === s.playerId;
  const ter = TERRAIN_INFO[p.terrain];
  const rel = RELIGIONS[owner.religion];

  document.getElementById('insp-title').innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;min-width:0">
      ${crestHTML(owner, 22)}
      <div style="min-width:0">
        <div class="serif" style="font-size:15px;font-weight:700;color:var(--brass-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.name} <span style="font-size:11px;color:var(--text-muted);font-family:var(--font-sans)">${p.nameEn}</span></div>
        <div style="font-size:11px;color:var(--text-muted)">${owner.name} · ${ter.name}（防禦+${Math.round(ter.defBonus*100)}%）</div>
      </div>
    </div>
  `;

  const body = document.getElementById('insp-body');
  if (isOwn) {
    const devCost = 55 + p.dev * 5;
    const discount = player.council.steward === 'build' ? 0.85 : 1.0;
    body.innerHTML = `
      <div class="p-card">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;text-align:center">
          <div class="stat-box"><div class="s-lbl">發展度</div><div class="s-num tabular">${p.dev}</div></div>
          <div class="stat-box"><div class="s-lbl">要塞等級</div><div class="s-num tabular">♜ ${engine.getFortLevel(p)}</div></div>
          <div class="stat-box"><div class="s-lbl">地形防禦</div><div class="s-num tabular">+${Math.round(ter.defBonus*100)}%</div></div>
        </div>
        <div style="display:flex;gap:6px;margin-top:9px">
          <button class="btn-brass btn-sm" style="flex:1" id="btn-dev-prov">📈 開發行省 (${devCost}金)</button>
          <button class="btn-brass btn-sm" style="flex:1" id="btn-raise-here">⚔ 在此集結王師</button>
        </div>
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>行省建設與要塞</span></div>
        ${Object.values(BUILDINGS).map(b => {
          const lv = p.buildings[b.id] || 0;
          const cost = Math.round(b.baseCost * (1 + lv * 0.55) * discount);
          return `
            <div class="list-row">
              <div style="min-width:0;flex:1">
                <div class="row-title">${b.icon} ${b.name} <span style="color:var(--brass-bright)">Lv.${lv}/${b.maxLv}</span></div>
                <div class="row-sub">${b.desc}</div>
              </div>
              <button class="btn-brass btn-sm" data-build="${b.id}" ${lv >= b.maxLv ? 'disabled' : ''}>${lv >= b.maxLv ? '滿級' : cost + '金'}</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
    document.getElementById('btn-dev-prov').onclick = () => {
      const res = engine.developProvince(s.playerId, p.id);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    };
    document.getElementById('btn-raise-here').onclick = () => {
      const res = engine.raiseArmy(s.playerId, p.id);
      if (!res.ok) toast(res.msg, true);
      else { playSfx('horn'); ui.selectedArmyId = res.army.id; renderAll(); }
    };
    body.querySelectorAll('[data-build]').forEach(b => b.onclick = () => {
      const res = engine.buildInProvince(s.playerId, p.id, b.dataset.build);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
  } else {
    const op = Math.round(owner.opinions[s.playerId] || 0);
    const atWar = engine.isAtWarWith(s.playerId, owner.id);
    const war = atWar ? engine.getWarBetween(s.playerId, owner.id) : null;
    const isAlly = player.allies.includes(owner.id);
    const hasClaim = player.claims.includes(p.id);
    const diffRel = player.religion !== owner.religion;
    const ownerMil = engine.getTotalMilitaryStrength(owner.id);
    const ownerProvs = engine.getOwnedProvinces(owner.id).length;

    body.innerHTML = `
      <div class="p-card">
        <div class="sc-top" style="margin-bottom:8px">
          <img class="sc-portrait" src="${portraitSrc(owner.portrait)}" style="width:54px;height:54px" alt="${owner.ruler}">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;color:var(--brass-bright)">${owner.name}</div>
            <div style="font-size:11px;color:#e5d3ac">${owner.title}・${owner.ruler}（${owner.age} 歲）</div>
            <div style="font-size:11px;color:var(--text-muted)">${owner.dynasty}</div>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;text-align:center;font-size:11px">
          <div class="stat-box"><div class="s-lbl">總兵力</div><div class="s-num tabular" style="font-size:13px">${ownerMil.toLocaleString()}</div></div>
          <div class="stat-box"><div class="s-lbl">對我好感</div><div class="s-num tabular" style="font-size:13px;color:${op>=15?'#7ee098':(op<0?'#ff847c':'#e8c67a')}">${op}</div></div>
          <div class="stat-box"><div class="s-lbl">領地 / 信仰</div><div class="s-num" style="font-size:12px">${ownerProvs}省 ${rel.icon}</div></div>
        </div>
        ${owner.allies.length ? `<div style="font-size:11px;color:var(--text-muted);margin-top:7px">盟友：${owner.allies.map(a => s.realms[a]?.name).filter(Boolean).join('、')}</div>` : ''}
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>外交與開戰手段</span>${isAlly ? '<span style="color:#7ee098">★ 盟友</span>' : (atWar ? '<span style="color:#ff847c">⚔ 交戰中</span>' : '')}</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${atWar ? `
            <button class="btn-primary" id="btn-insp-peace">🕊 談判和約（目前戰分 ${war.attackers.includes(s.playerId) ? war.warscore : -war.warscore}%）</button>
          ` : `
            ${hasClaim ? `<button class="btn-danger" id="btn-war-claim">⚔ 宣稱征服「${p.name}」（40威望）</button>` : ''}
            ${diffRel ? `<button class="btn-danger" id="btn-war-holy">✠ 發動宗教聖戰「${p.name}」（80虔誠）</button>` : ''}
            <button class="btn-danger" id="btn-war-nocb" style="opacity:0.9">🔥 無理由突襲開戰（120威望 · AE+18）</button>
            ${!isAlly ? `<button class="btn-brass btn-sm" id="btn-marry">💍 提議皇室聯姻與結盟</button>` : ''}
            <button class="btn-brass btn-sm" id="btn-gift-foreign">🎁 致贈外交厚禮（65金 → 好感+28）</button>
          `}
        </div>
      </div>

      <div class="p-card">
        <div class="p-card-title"><span>宮廷陰謀行動</span></div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${!hasClaim ? `<button class="btn-brass btn-sm" id="btn-sch-claim">📜 偽造「${p.name}」領地宣稱（40金）</button>` : `<div style="font-size:11px;color:#7ee098">✔ 你已擁有「${p.name}」的合法宣稱權</div>`}
          <button class="btn-brass btn-sm" id="btn-sch-murder">🗡 策劃暗殺「${owner.ruler}」（55金）</button>
          <button class="btn-brass btn-sm" id="btn-sch-dissent">🐍 離間其封臣與瓦解同盟（40金）</button>
        </div>
      </div>
    `;

    const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    bind('btn-insp-peace', () => openPeaceModal(war.id));
    bind('btn-war-claim', () => doDeclareWar(owner.id, 'claim', p.id));
    bind('btn-war-holy', () => doDeclareWar(owner.id, 'holy', p.id));
    bind('btn-war-nocb', () => doDeclareWar(owner.id, 'nocb', p.id));
    bind('btn-marry', () => {
      const res = engine.arrangeMarriage(s.playerId, owner.id);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); toast(`已與 ${owner.name} 締結皇室同盟！`); renderAll(); }
    });
    bind('btn-gift-foreign', () => {
      const res = engine.sendGift(s.playerId, owner.id, false);
      if (!res.ok) toast(res.msg, true); else { playSfx('coin'); renderAll(); }
    });
    bind('btn-sch-claim', () => {
      const res = engine.startScheme(s.playerId, 'claim', p.id);
      if (!res.ok) toast(res.msg, true); else { playSfx('click'); ui.leftTab = 'intrigue'; toast('已開始偽造宣稱！'); renderAll(); }
    });
    bind('btn-sch-murder', () => {
      const res = engine.startScheme(s.playerId, 'murder', owner.id);
      if (!res.ok) toast(res.msg, true); else { playSfx('click'); ui.leftTab = 'intrigue'; toast('暗殺陰謀已在陰影中展開！'); renderAll(); }
    });
    bind('btn-sch-dissent', () => {
      const res = engine.startScheme(s.playerId, 'dissent', owner.id);
      if (!res.ok) toast(res.msg, true); else { playSfx('click'); ui.leftTab = 'intrigue'; toast('離間密使已啟程！'); renderAll(); }
    });
  }
}

function doDeclareWar(defId, cb, provId) {
  const res = engine.declareWar(engine.state.playerId, defId, cb, provId);
  if (!res.ok) return toast(res.msg, true);
  playSfx('horn');
  toast(`號角響起！已向 ${engine.state.realms[defId].name} 宣戰！請在「軍事」分頁集結王師。`);
  ui.leftTab = 'military';
  renderAll();
}

// ================= MODALS (EVENT, PEACE, SAVE/LOAD) =================

function renderEventModal() {
  const bd = document.getElementById('event-modal-bd');
  const ev = engine.state?.pendingEvent;
  if (!ev) {
    bd.classList.remove('open');
    return;
  }
  bd.classList.add('open');
  document.getElementById('ev-cat').textContent = ev.category || '宮廷密報';
  document.getElementById('ev-title').textContent = ev.title;
  document.getElementById('ev-text').textContent = ev.text;
  const box = document.getElementById('ev-choices');
  box.innerHTML = ev.choices.map((c, idx) => `
    <button class="pm-choice ${c.reqTrait ? 'special' : ''}" data-ev-c="${idx}">
      <div class="c-main">${c.label}</div>
      <div class="c-eff">${c.effectText}</div>
    </button>
  `).join('');
  box.querySelectorAll('[data-ev-c]').forEach(btn => {
    btn.onclick = () => {
      playSfx('click');
      engine.resolveEventChoice(Number(btn.dataset.evC));
      renderAll();
    };
  });
}

function openPeaceModal(warId) {
  const s = engine.state;
  const war = s.wars.find(w => w.id === warId);
  if (!war) return;
  ui.peaceWarId = warId;
  const isAtk = war.attackers.includes(s.playerId);
  const myScore = isAtk ? war.warscore : -war.warscore;
  const loserId = isAtk ? war.leaderD : war.leaderA;
  const enemyProvs = engine.getOwnedProvinces(loserId);

  ui.peaceSelectedProvs = new Set();
  const maxTake = myScore >= 85 ? 3 : (myScore >= 60 ? 2 : 1);
  // Pre-select occupied enemy provinces or war goal
  for (const ep of enemyProvs) {
    if (ui.peaceSelectedProvs.size < maxTake && (ep.controller !== ep.owner || ep.id === war.warGoal)) {
      ui.peaceSelectedProvs.add(ep.id);
    }
  }
  renderPeaceModal();
}

function renderPeaceModal() {
  const bd = document.getElementById('peace-modal-bd');
  const war = engine.state?.wars.find(w => w.id === ui.peaceWarId);
  if (!war) { bd.classList.remove('open'); return; }
  bd.classList.add('open');

  const s = engine.state;
  const isAtk = war.attackers.includes(s.playerId);
  const myScore = isAtk ? war.warscore : -war.warscore;
  const enemyId = isAtk ? war.leaderD : war.leaderA;
  const enemy = s.realms[enemyId];
  const enemyProvs = engine.getOwnedProvinces(enemyId);
  const maxTake = myScore >= 85 ? 3 : (myScore >= 60 ? 2 : 1);

  document.getElementById('peace-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <h3 class="serif" style="color:var(--brass-bright);font-size:18px">🕊 和約談判：${war.name}</h3>
      <button class="close-x" id="btn-close-peace">✕</button>
    </div>
    <div class="p-card" style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;font-size:13px">
        <span>我方戰爭分數</span>
        <b style="color:${myScore>=35?'#7ee098':'#e8c67a'}">${myScore>=0?'+':''}${myScore}%</b>
      </div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:4px">
        分數 ≥ 35% 可割讓 1 省；≥ 60% 可割 2 省；≥ 85% 可割 3 省（本次最多可選 ${maxTake} 省，已選 ${ui.peaceSelectedProvs.size} 省）
      </div>
    </div>
    <div class="p-card" style="margin-bottom:12px;max-height:220px;overflow-y:auto">
      <div class="p-card-title"><span>選擇要求「${enemy.name}」割讓的領地</span></div>
      ${enemyProvs.map(ep => {
        const checked = ui.peaceSelectedProvs.has(ep.id);
        const occ = ep.controller !== ep.owner;
        return `
          <label class="list-row" style="cursor:pointer">
            <span><input type="checkbox" data-p-take="${ep.id}" ${checked ? 'checked' : ''} style="margin-right:6px">
            <b>${ep.name}</b>（發展 ${ep.dev}）${occ ? ' <span style="color:#7ee098">[已佔領]</span>' : ''}</span>
          </label>
        `;
      }).join('')}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
      <button class="btn-danger btn-sm" id="btn-peace-surrender">屈辱求和</button>
      <button class="btn-brass btn-sm" id="btn-peace-white">白色和約</button>
      <button class="btn-primary" id="btn-peace-enforce">簽署勝訴和約</button>
    </div>
  `;

  document.getElementById('btn-close-peace').onclick = () => { ui.peaceWarId = null; bd.classList.remove('open'); };
  document.querySelectorAll('[data-p-take]').forEach(cb => {
    cb.onchange = () => {
      if (cb.checked) {
        if (ui.peaceSelectedProvs.size >= maxTake) { cb.checked = false; toast(`目前戰分最多只能割讓 ${maxTake} 個行省`, true); return; }
        ui.peaceSelectedProvs.add(cb.dataset.pTake);
      } else {
        ui.peaceSelectedProvs.delete(cb.dataset.pTake);
      }
      renderPeaceModal();
    };
  });
  document.getElementById('btn-peace-enforce').onclick = () => {
    const res = engine.negotiatePeace(war.id, s.playerId, 'enforce', [...ui.peaceSelectedProvs]);
    if (!res.ok) toast(res.msg, true);
    else { playSfx('horn'); ui.peaceWarId = null; bd.classList.remove('open'); toast('和約簽署成功！版圖已改寫！'); renderAll(); }
  };
  document.getElementById('btn-peace-white').onclick = () => {
    const res = engine.negotiatePeace(war.id, s.playerId, 'white');
    if (!res.ok) toast(res.msg, true);
    else { playSfx('click'); ui.peaceWarId = null; bd.classList.remove('open'); renderAll(); }
  };
  document.getElementById('btn-peace-surrender').onclick = () => {
    const res = engine.negotiatePeace(war.id, s.playerId, 'surrender');
    if (!res.ok) toast(res.msg, true);
    else { playSfx('click'); ui.peaceWarId = null; bd.classList.remove('open'); renderAll(); }
  };
}

function openSaveModal(canSave = true) {
  const bd = document.getElementById('save-modal-bd');
  bd.classList.add('open');
  const slots = [1, 2, 3].map(i => {
    const raw = STORE.getItem(`ck1444_slot_${i}`);
    let meta = null;
    if (raw) {
      try {
        const d = JSON.parse(raw).state;
        const r = d.realms[d.playerId];
        meta = `${r?.name}（${r?.ruler}） · ${formatDate(d.date)}`;
      } catch (_) {}
    }
    return { i, raw, meta };
  });

  document.getElementById('save-body').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <h3 class="serif" style="color:var(--brass-bright);font-size:18px">💾 王朝存檔與讀取</h3>
      <button class="close-x" id="btn-close-save">✕</button>
    </div>
    ${slots.map(sl => `
      <div class="list-row">
        <div>
          <div class="row-title">存檔槽位 #${sl.i}</div>
          <div class="row-sub">${sl.meta || '空槽位'}</div>
        </div>
        <div style="display:flex;gap:5px">
          ${canSave ? `<button class="btn-brass btn-sm" data-save-slot="${sl.i}">覆寫存檔</button>` : ''}
          <button class="btn-primary btn-sm" style="padding:4px 10px;font-size:12px" data-load-slot="${sl.i}" ${sl.raw ? '' : 'disabled'}>讀取</button>
        </div>
      </div>
    `).join('')}
    ${canSave ? `
      <div style="margin-top:12px;border-top:1px solid var(--border-subtle);padding-top:10px;display:flex;justify-content:space-between">
        <button class="btn-danger btn-sm" id="btn-return-menu">返回 1444 主選單</button>
        <span style="font-size:11px;color:var(--text-muted)">存檔儲存在此瀏覽器本地空間</span>
      </div>
    ` : ''}
  `;
  document.getElementById('btn-close-save').onclick = () => bd.classList.remove('open');
  document.querySelectorAll('[data-save-slot]').forEach(b => b.onclick = () => {
    STORE.setItem(`ck1444_slot_${b.dataset.saveSlot}`, engine.serialize());
    playSfx('coin');
    toast(`已儲存至槽位 #${b.dataset.saveSlot}！`);
    openSaveModal(canSave);
  });
  document.querySelectorAll('[data-load-slot]').forEach(b => b.onclick = () => {
    const raw = STORE.getItem(`ck1444_slot_${b.dataset.loadSlot}`);
    if (raw) {
      bd.classList.remove('open');
      startCampaign(null, raw);
      toast(`已載入存檔槽位 #${b.dataset.loadSlot}！`);
    }
  });
  const btnMenu = document.getElementById('btn-return-menu');
  if (btnMenu) btnMenu.onclick = () => {
    bd.classList.remove('open');
    engine.state.paused = true;
    ui.screen = 'title';
    renderTitleScreen();
  };
}

// ================= SIMULATION LOOP & BOOTSTRAP =================

const SPEED_MS = { 1: 920, 2: 480, 3: 240, 4: 115, 5: 55 };
let lastFrame = performance.now();
let accum = 0;

function gameLoop(now) {
  const dt = Math.min(200, now - lastFrame);
  lastFrame = now;
  if (ui.screen === 'game' && engine.state && !engine.state.paused && !engine.state.pendingEvent) {
    accum += dt;
    const step = SPEED_MS[engine.state.speed] || 480;
    let ticked = false;
    let guard = 0;
    while (accum >= step && guard < 4) {
      accum -= step;
      engine.tickDay();
      ticked = true;
      guard++;
      if (engine.state.paused || engine.state.pendingEvent) break;
    }
    if (ticked) renderAll();
  }
  requestAnimationFrame(gameLoop);
}

function initUI() {
  bindCkActions();
  // Title buttons
  document.getElementById('tab-featured').onclick = () => { playSfx('click'); ui.titleTab = 'featured'; renderTitleScreen(); };
  document.getElementById('tab-freepick').onclick = () => { playSfx('click'); ui.titleTab = 'freepick'; renderTitleScreen(); };
  document.getElementById('btn-start-game').onclick = () => startCampaign(ui.pickedRealm);
  document.getElementById('btn-title-load').onclick = () => openSaveModal(false);

  // Top bar controls
  document.getElementById('hud-portrait-btn').onclick = () => {
    ui.dockCollapsed = false; ui.leftTab = 'ruler'; renderLeftDock();
  };
  document.getElementById('btn-pause').onclick = () => {
    if (!engine.state || engine.state.pendingEvent) return;
    playSfx('click');
    engine.state.paused = !engine.state.paused;
    renderTopBar();
  };
  document.querySelectorAll('.speed-num').forEach(btn => {
    btn.onclick = () => {
      if (!engine.state) return;
      playSfx('click');
      engine.state.speed = Number(btn.dataset.spd);
      engine.state.paused = false;
      renderTopBar();
    };
  });
  document.getElementById('btn-sfx').onclick = (e) => {
    ui.sfxEnabled = !ui.sfxEnabled;
    e.currentTarget.textContent = ui.sfxEnabled ? '🔊' : '🔇';
  };
  document.getElementById('btn-save-open').onclick = () => openSaveModal(true);

  // Left dock tabs & collapse
  document.getElementById('dock-toggle-btn').onclick = () => {
    playSfx('click');
    ui.dockCollapsed = !ui.dockCollapsed;
    renderLeftDock();
  };
  document.querySelectorAll('.dock-tab').forEach(t => {
    t.onclick = () => {
      playSfx('click');
      ui.leftTab = t.dataset.tab;
      renderLeftDock();
    };
  });

  // Right inspector close
  document.getElementById('btn-close-insp').onclick = () => {
    ui.selectedProvId = null;
    renderRightInspector();
    renderMapDynamic();
  };

  // Zoom controls
  document.getElementById('btn-zoom-in').onclick = () => zoomCenter(1.28);
  document.getElementById('btn-zoom-out').onclick = () => zoomCenter(1 / 1.28);
  document.getElementById('btn-zoom-reset').onclick = () => resetCamera();
  document.getElementById('btn-zoom-cap').onclick = () => {
    const cap = engine.state?.realms[engine.state.playerId]?.capital;
    if (cap) focusOnProvince(cap, 2.3);
  };

  // Army banner cancel
  document.getElementById('btn-cancel-army').onclick = () => {
    ui.selectedArmyId = null;
    updateArmyBanner();
    renderMapDynamic();
  };

  // Map mode switches
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.onclick = () => {
      playSfx('click');
      ui.mapMode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderMapDynamic();
    };
  });

  setupMapInteractions();
  renderTitleScreen();
  requestAnimationFrame(gameLoop);
}

window.addEventListener('DOMContentLoaded', initUI);
