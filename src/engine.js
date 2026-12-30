import {
  TRAITS, TERRAIN_INFO, RELIGIONS, GOV_TYPES, MAA_TYPES, BUILDINGS,
  REALMS_INIT, VASSAL_SURNAMES, FIRST_NAMES, EVENTS_POOL, EVENTS_BY_ID,
  LIFESTYLES, HRE_CONFIG,
} from './history_data.js';

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function rand(min, max) {
  return min + Math.random() * (max - min);
}
function randInt(min, max) {
  return Math.floor(rand(min, max + 1));
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class CK1444Engine {
  constructor(mapGeo) {
    this.mapGeo = mapGeo;
    this.state = null;
    this.nextArmyId = 1;
    this.nextWarId = 1;
    this.nextSchemeId = 1;
    this.nextBattleId = 1;
    this.nextHookId = 1;
  }

  newGame(playerRealmId) {
    this.nextArmyId = 1;
    this.nextWarId = 1;
    this.nextSchemeId = 1;
    this.nextBattleId = 1;
    this.nextHookId = 1;

    const provinces = {};
    for (const p of this.mapGeo.provinces) {
      provinces[p.id] = {
        id: p.id,
        name: p.name,
        nameEn: p.nameEn,
        owner: p.realm,
        controller: p.realm,
        originalRealm: p.realm,
        x: p.x,
        y: p.y,
        area: p.area,
        terrain: p.terrain,
        dev: p.dev,
        neighbors: [...p.neighbors],
        seaNeighbors: [...p.seaNeighbors],
        d: p.d,
        buildings: {
          castle: p.id === 'constantinople' ? 3 : (p.dev >= 14 ? 2 : 1),
          market: p.dev >= 13 ? 1 : 0,
          barracks: p.dev >= 12 ? 1 : 0,
          church: p.id === 'rome' || p.id === 'constantinople' || p.id === 'jerusalem' ? 2 : 0,
        },
        siege: null,
      };
    }

    const focusOrder = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning'];
    const realms = {};
    for (const [rid, def] of Object.entries(REALMS_INIT)) {
      const govDef = GOV_TYPES[def.gov] || GOV_TYPES.feudal;
      const ownedCount = Object.values(provinces).filter(p => p.owner === rid).length;
      if (ownedCount === 0) continue;

      const vassals = this._generateVassals(rid, def.religion, ownedCount);
      const natDread = this.getTraitBonus(def, 'dreadBonus');
      let bestIdx = 0;
      for (let i = 1; i < 5; i++) {
        if ((def.stats[i] || 10) > (def.stats[bestIdx] || 10)) bestIdx = i;
      }

      realms[rid] = {
        ...JSON.parse(JSON.stringify(def)),
        alive: true,
        stress: 8,
        dread: Math.max(8, natDread),
        health: clamp(92 - Math.max(0, def.age - 38) * 1.1, 35, 95),
        ae: 0,
        warExhaustion: 0,
        bankrupt: false,
        excommunicated: false,
        crownAuth: 1,
        successionLaw: govDef.defaultLaw,
        spouse: this._generateSpouse(def.religion),
        heirFocus: 'mil',
        lifestyle: { focus: focusOrder[bestIdx], xp: 0, perks: [] },
        bonusLevies: 0,
        manpowerPool: 0,
        maa: {
          knights: def.gov === 'order' || def.gov === 'horde' || rid === 'FRA' || rid === 'POL' ? 2 : 1,
          archers: rid === 'ENG' || rid === 'TUR' || rid === 'SCO' ? 2 : 1,
          pikemen: rid === 'SWI' || rid === 'VEN' || rid === 'FLO' || rid === 'HAB' ? 2 : 1,
          bombards: rid === 'TUR' || rid === 'FRA' || rid === 'HAB' ? 1 : 0,
        },
        council: {
          chancellor: 'relations',
          marshal: 'levies',
          steward: 'tax',
          spymaster: 'scheme',
        },
        councilDays: { chancellor: 0, marshal: 0, steward: 0, spymaster: 0 },
        realmModifiers: [],
        vassals,
        factionDiscontent: 0,
        opinions: {},
        truces: {}, // realmId -> endTotalMonths
        marriages: [],
        schemes: [],
        hooks: [],
        aiCooldown: randInt(12, 48),
      };
    }

    // Initialize bilateral opinions & alliances
    const rids = Object.keys(realms);
    for (const a of rids) {
      for (const b of rids) {
        if (a === b) continue;
        let op = realms[a].religion === realms[b].religion ? 12 : -22;
        if (realms[a].allies.includes(b)) op += 55;
        if (realms[a].rivals.includes(b)) op -= 55;
        realms[a].opinions[b] = clamp(op, -100, 100);
      }
      realms[a].allies = realms[a].allies.filter(b => realms[b]);
      for (const b of realms[a].allies) {
        if (!realms[b].allies.includes(a)) realms[b].allies.push(a);
      }
    }

    const personalUnions = [
      { senior: 'POL', junior: 'LIT', since: 1444, stability: 75 },
      { senior: 'ARA', junior: 'NAP', since: 1444, stability: 70 },
    ].filter(pu => realms[pu.senior] && realms[pu.junior]);

    this.state = {
      date: { year: 1444, month: 11, day: 11 },
      dayCount: 0,
      paused: true,
      speed: 2,
      playerId: playerRealmId,
      provinces,
      realms,
      armies: [],
      wars: [],
      civilWars: [],
      battles: [],
      hre: {
        emperorId: HRE_CONFIG.emperor,
        electors: [...HRE_CONFIG.electors],
        members: [...HRE_CONFIG.members],
        authority: 25,
        reforms: [],
        hereditary: false,
      },
      personalUnions,
      crusadeCooldownYear: 0,
      chronicle: [
        {
          date: '1444-11-11',
          type: 'historic',
          text: `瓦爾納戰役甫落幕，歐洲與地中海正值暗流湧動之秋。你執掌「${realms[playerRealmId].name}」，書寫王朝的命運。`,
        },
      ],
      pendingEvent: null,
      firedEvents: {},
      eventFlags: {},
      lastEventId: null,
      eventCooldown: 45,
      score: { warsWon: 0, realmsFallen: 0, assassinations: 0, monarchsRuled: 1 },
      _rev: { map: 0, economy: 0, panel: 0, wars: 0 },
    };

    for (const r of Object.values(this.state.realms)) {
      r.manpowerPool = this.getMaxLevies(r.id);
    }

    return this.state;
  }

  _bumpRev(...keys) {
    if (!this.state || !this.state._rev) return;
    for (const k of keys) {
      if (typeof this.state._rev[k] === 'number') {
        this.state._rev[k] += 1;
      }
    }
  }

  _currentTotalMonths() {
    return this.state.date.year * 12 + (this.state.date.month - 1);
  }

  _formatTruceEnd(val) {
    const m = val < 3000 ? val * 12 : val;
    return `${Math.floor(m / 12)} 年 ${(m % 12) + 1} 月`;
  }

  _generateVassals(rid, religion, provCount) {
    const surnames = VASSAL_SURNAMES[religion] || VASSAL_SURNAMES.catholic;
    const firsts = FIRST_NAMES[religion] || FIRST_NAMES.catholic;
    const count = clamp(Math.max(2, provCount), 2, 4);
    const titles = religion === 'sunni'
      ? ['帕夏', '貝伊', '埃米爾', '行省總督']
      : ['大公爵', '邊境伯爵', '主教領主', '議會元老'];
    const vassals = [];
    for (let i = 0; i < count; i++) {
      vassals.push({
        id: `${rid}_v${i}`,
        name: `${pick(firsts)}・${surnames[(i * 3 + rid.charCodeAt(0)) % surnames.length]}`,
        title: titles[i % titles.length],
        opinion: randInt(5, 42),
        powerShare: Number((0.18 + i * 0.04).toFixed(2)),
        trait: pick(['ambitious', 'just', 'greedy', 'brave', 'deceitful', 'zealous']),
        taxLevel: 'normal',
        levyLevel: 'normal',
        contractOp: 0,
      });
    }
    return vassals;
  }

  _generateSpouse(religion) {
    const names = religion === 'sunni'
      ? ['哈蒂潔夫人', '艾謝蘇丹娜', '法蒂瑪公主', '瑪麗亞姆夫人']
      : ['伊莎貝拉王后', '瑪格麗特夫人', '凱薩琳女公爵', '索菲亞公主', '埃莉諾夫人', '海倫娜女皇'];
    return {
      name: pick(names),
      dip: randInt(8, 16),
      ste: randInt(8, 16),
      int: randInt(7, 15),
    };
  }

  // --- Computed Metrics & Helpers ---

  getOwnedProvinces(rid) {
    return Object.values(this.state.provinces).filter(p => p.owner === rid);
  }

  getTraitBonus(r, key) {
    if (!r) return 0;
    let sum = 0;
    for (const t of (r.traits || [])) {
      if (TRAITS[t] && TRAITS[t][key]) sum += TRAITS[t][key];
    }
    return sum;
  }

  hasPerk(r, perkId) {
    return Boolean(r?.lifestyle?.perks?.includes(perkId));
  }

  getLifestyleBonus(r, key) {
    if (!r || !r.lifestyle) return 0;
    let sum = 0;
    const focusDef = LIFESTYLES[r.lifestyle.focus];
    if (focusDef?.passive?.[key]) sum += focusDef.passive[key];
    const unlocked = r.lifestyle.perks || [];
    if (unlocked.length) {
      for (const ls of Object.values(LIFESTYLES)) {
        for (const p of ls.perks) {
          if (unlocked.includes(p.id) && p.effect?.[key]) {
            sum += p.effect[key];
          }
        }
      }
    }
    return sum;
  }

  getEffectiveStats(rid) {
    const r = this.state.realms[rid];
    if (!r) return [10, 10, 10, 10, 10];
    const s = [...r.stats];
    const keys = ['dip', 'mil', 'ste', 'int', 'lea'];
    for (let i = 0; i < 5; i++) {
      s[i] += this.getTraitBonus(r, keys[i]);
    }
    const focusDef = r.lifestyle ? LIFESTYLES[r.lifestyle.focus] : null;
    if (focusDef && typeof focusDef.statIdx === 'number' && focusDef.passive?.statBonus) {
      s[focusDef.statIdx] += focusDef.passive.statBonus;
    }
    if (r.spouse) {
      s[0] += Math.floor(r.spouse.dip / 4);
      s[2] += Math.floor(r.spouse.ste / 4);
      s[3] += Math.floor(r.spouse.int / 4);
    }
    return s.map(v => clamp(v, 1, 30));
  }

  getEffectiveVassalOpinion(r, v) {
    if (!r || !v) return 0;
    const traitOp = this.getTraitBonus(r, 'vassalOp');
    const lsOp = this.getLifestyleBonus(r, 'vassalOp');
    const exhPen = Math.floor((r.warExhaustion || 0) / 6);
    const bankPen = r.bankrupt ? 15 : 0;
    return clamp(Math.round(v.opinion + traitOp + lsOp - exhPen - bankPen), -100, 100);
  }

  getProvinceSupplyLimit(provId) {
    const p = this.state.provinces[provId];
    if (!p) return 3000;
    const terrain = TERRAIN_INFO[p.terrain] || TERRAIN_INFO.plains;
    return Math.round((2400 + p.dev * 320 + (p.buildings?.castle || 0) * 400) * (terrain.supply || 1.0));
  }

  _getMaxMorale(rid) {
    const r = this.state.realms[rid];
    if (!r) return 100;
    const moraleMod = this.getTraitBonus(r, 'morale') + this.getLifestyleBonus(r, 'morale');
    const bankPen = r.bankrupt ? 25 : 0;
    const exhPen = (r.warExhaustion || 0) * 0.25;
    return clamp(Math.round(100 * (1 + moraleMod) - bankPen - exhPen), 45, 130);
  }

  _getContractMods(r) {
    const TAX_MAP = { low: -0.12, normal: 0, high: 0.18 };
    const LEVY_MAP = { low: -0.12, normal: 0, high: 0.18 };
    let taxMod = 0;
    let levyMod = 0;
    for (const v of (r.vassals || [])) {
      const share = v.powerShare || 0.2;
      taxMod += (TAX_MAP[v.taxLevel || 'normal'] || 0) * share;
      levyMod += (LEVY_MAP[v.levyLevel || 'normal'] || 0) * share;
    }
    return { taxMod, levyMod };
  }

  getEconomyBreakdown(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) {
      return { tax: 0, maaUpkeep: 0, armyUpkeep: 0, income: 0, expense: 0, net: 0, baseTax: 0, taxModifiers: [] };
    }
    const provs = this.getOwnedProvinces(rid);
    const stats = this.getEffectiveStats(rid);
    const gov = GOV_TYPES[r.gov] || GOV_TYPES.feudal;
    const hre = this.state.hre;

    const steMod = (stats[2] - 10) * 0.025;
    const traitTax = this.getTraitBonus(r, 'taxMod');
    const govTax = gov.taxBonus || 0;
    const stewardTax = r.council.steward === 'tax' ? 0.16 : 0;
    const crownTax = (r.crownAuth - 1) * 0.08;
    const { taxMod: contractTax } = this._getContractMods(r);
    const lsTax = this.getLifestyleBonus(r, 'taxMod');
    const hreReformTax = (hre && hre.members.includes(rid) && hre.reforms.includes('reichsreform')) ? 0.08 : 0;
    const exhTax = -0.003 * (r.warExhaustion || 0);
    const bankTax = r.bankrupt ? -0.15 : 0;

    const taxModifiers = [];
    const pushMod = (label, frac) => {
      const pct = Math.round(frac * 100);
      if (pct !== 0) taxModifiers.push({ label, pct });
    };
    pushMod('管理能力', steMod);
    pushMod('君主特質', traitTax);
    pushMod('政體加成', govTax);
    pushMod('財政總管徵稅', stewardTax);
    pushMod('王權等級', crownTax);
    pushMod('封臣契約稅率', contractTax);
    pushMod('生活方式專長', lsTax);
    pushMod('神羅帝國改革', hreReformTax);
    pushMod('戰爭疲憊', exhTax);
    pushMod('破產懲罰', bankTax);
    let modTaxSum = 0;
    for (const m of (r.realmModifiers || [])) {
      if (m.stat === 'tax_mult' && m.amount) {
        pushMod(m.label, m.amount);
        modTaxSum += m.amount;
      }
    }

    const totalTaxMod = 1 + steMod + traitTax + govTax + stewardTax + crownTax + contractTax + lsTax + hreReformTax + exhTax + bankTax + modTaxSum;

    let provTax = 0;
    for (const p of provs) {
      const occMult = p.controller === p.owner ? 1.0 : 0.2;
      provTax += (p.dev * 0.42 + (p.buildings.market || 0) * 1.6 + 1.2) * occMult;
    }
    const baseTax = provTax + 2.0; // Base royal crown mint/tolls for independent realms

    // Flat income sources (lifestyle, PU tribute, HRE gemeiner_pfennig)
    let flatTax = this.getLifestyleBonus(r, 'flatTax');
    for (const pu of (this.state.personalUnions || [])) {
      if (pu.senior === rid && this.state.realms[pu.junior]?.alive) flatTax += 1.5;
    }
    if (hre && hre.emperorId === rid && hre.reforms.includes('gemeiner_pfennig')) {
      const aliveMembers = hre.members.filter(m => this.state.realms[m]?.alive).length;
      flatTax += aliveMembers * 0.8;
    }

    const tax = baseTax * Math.max(0.4, totalTaxMod) + flatTax;

    let maaUpkeep = 0;
    for (const [k, cnt] of Object.entries(r.maa)) {
      maaUpkeep += (MAA_TYPES[k]?.upkeep || 1.5) * cnt;
    }
    const maaUpkeepMult = Math.max(0.45, (gov.maaUpkeepMod || 1.0) * (1 + this.getLifestyleBonus(r, 'maaUpkeepMod')));
    maaUpkeep *= maaUpkeepMult;

    const raisedMen = this.state.armies
      .filter(a => a.realmId === rid && !a.isRebel)
      .reduce((acc, a) => acc + a.levies + a.maaMen, 0);
    const armyUpkeep = (raisedMen / 1000) * 1.45;

    const expense = maaUpkeep + armyUpkeep;
    return {
      tax: Number(tax.toFixed(1)),
      maaUpkeep: Number(maaUpkeep.toFixed(1)),
      armyUpkeep: Number(armyUpkeep.toFixed(1)),
      income: Number(tax.toFixed(1)),
      expense: Number(expense.toFixed(1)),
      net: Number((tax - expense).toFixed(1)),
      baseTax: Number(baseTax.toFixed(1)),
      taxModifiers,
    };
  }

  getMonthlyEconomy(rid) {
    const b = this.getEconomyBreakdown(rid);
    return {
      tax: b.tax,
      maaUpkeep: b.maaUpkeep,
      armyUpkeep: b.armyUpkeep,
      income: b.income,
      expense: b.expense,
      net: b.net,
    };
  }

  getMaxLevies(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return 0;
    const provs = this.getOwnedProvinces(rid);
    const stats = this.getEffectiveStats(rid);
    const gov = GOV_TYPES[r.gov] || GOV_TYPES.feudal;
    const hre = this.state.hre;
    const avgVassalOp = r.vassals.length
      ? r.vassals.reduce((a, v) => a + this.getEffectiveVassalOpinion(r, v), 0) / r.vassals.length
      : 25;
    const vassalMult = clamp(0.75 + (avgVassalOp / 200), 0.45, 1.25);
    const { levyMod: contractLevy } = this._getContractMods(r);
    const hreLevy = (hre && hre.emperorId === rid && hre.reforms.includes('landfriede')) ? 0.15 : 0;
    const milMult = 1 + (stats[1] - 10) * 0.025 + (gov.levyBonus || 0)
      + (r.council.marshal === 'levies' ? 0.16 : 0)
      + (r.crownAuth - 1) * 0.08
      + contractLevy
      + this.getLifestyleBonus(r, 'levyMod')
      + hreLevy;

    let base = 0;
    for (const p of provs) {
      const occMult = p.controller === p.owner ? 1.0 : 0.25;
      base += (260 + p.dev * 68 + (p.buildings.barracks || 0) * 280 + (p.buildings.castle || 0) * 150) * occMult;
    }
    return Math.round(base * Math.max(0.5, milMult) * vassalMult + (r.bonusLevies || 0));
  }

  getTotalMaaMen(rid) {
    const r = this.state.realms[rid];
    if (!r) return 0;
    let men = 0;
    for (const [k, cnt] of Object.entries(r.maa)) {
      men += (MAA_TYPES[k]?.men || 250) * cnt;
    }
    return men;
  }

  _getSnapMaaMen(snap) {
    if (!snap) return 0;
    let men = 0;
    for (const [k, cnt] of Object.entries(snap)) {
      men += (MAA_TYPES[k]?.men || 250) * (cnt || 0);
    }
    return men;
  }

  _getUnraisedMaa(rid) {
    const r = this.state.realms[rid];
    const out = { knights: 0, archers: 0, pikemen: 0, bombards: 0 };
    if (!r) return out;
    const raised = { knights: 0, archers: 0, pikemen: 0, bombards: 0 };
    for (const a of this.state.armies) {
      if (a.realmId === rid && !a.isRebel && a.maaSnap) {
        for (const k of Object.keys(out)) {
          raised[k] += (a.maaSnap[k] || 0);
        }
      }
    }
    for (const k of Object.keys(out)) {
      out[k] = Math.max(0, (r.maa[k] || 0) - raised[k]);
    }
    return out;
  }

  _getUnraisedMaaMen(rid) {
    return this._getSnapMaaMen(this._getUnraisedMaa(rid));
  }

  getTotalMilitaryStrength(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return 0;
    const fieldArmies = this.state.armies.filter(a => a.realmId === rid && !a.isRebel);
    const fieldMen = fieldArmies.reduce((acc, a) => acc + a.levies + a.maaMen, 0);
    const unraisedMaa = this._getUnraisedMaaMen(rid);
    return Math.round(fieldMen + r.manpowerPool + unraisedMaa);
  }

  getFactionPowerPct(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.vassals.length) return 0;
    const dreadSuppress = 0.45 * (1 + this.getLifestyleBonus(r, 'dreadSuppressMod'));
    const dreadResist = r.dread * dreadSuppress;
    let share = 0;
    for (const v of r.vassals) {
      const effOp = this.getEffectiveVassalOpinion(r, v);
      if (effOp < 12 && effOp + dreadResist < 22) {
        share += v.powerShare * (1 + Math.max(0, -effOp) / 70);
      }
    }
    if (r.council.marshal === 'control') share *= 0.72;
    return Math.round(clamp(share * 145, 0, 160));
  }

  getFortLevel(prov) {
    return 1 + (prov.buildings?.castle || 0);
  }

  isAtWarWith(ridA, ridB) {
    return this.state.wars.some(w =>
      (w.attackers.includes(ridA) && w.defenders.includes(ridB)) ||
      (w.attackers.includes(ridB) && w.defenders.includes(ridA))
    );
  }

  getWarBetween(ridA, ridB) {
    return this.state.wars.find(w =>
      (w.attackers.includes(ridA) && w.defenders.includes(ridB)) ||
      (w.attackers.includes(ridB) && w.defenders.includes(ridA))
    );
  }

  getRealmWars(rid) {
    return this.state.wars.filter(w => w.attackers.includes(rid) || w.defenders.includes(rid));
  }

  hasTruce(ridA, ridB) {
    const r = this.state.realms[ridA];
    if (!r || !r.truces || !r.truces[ridB]) return false;
    const val = r.truces[ridB];
    const endM = val < 3000 ? val * 12 : val;
    return endM > this._currentTotalMonths();
  }

  _arePUPartners(ridA, ridB) {
    return (this.state.personalUnions || []).some(
      pu => (pu.senior === ridA && pu.junior === ridB) || (pu.senior === ridB && pu.junior === ridA)
    );
  }

  getNeighborForeignProvinces(rid) {
    const owned = this.getOwnedProvinces(rid);
    const out = new Set();
    for (const p of owned) {
      for (const nid of p.neighbors) {
        const np = this.state.provinces[nid];
        if (np && np.owner !== rid) out.add(nid);
      }
    }
    return [...out];
  }

  findPath(startId, endId) {
    if (startId === endId) return [startId];
    const q = [[startId]];
    const seen = new Set([startId]);
    while (q.length) {
      const path = q.shift();
      const curr = path[path.length - 1];
      const prov = this.state.provinces[curr];
      if (!prov) continue;
      for (const nid of prov.neighbors) {
        if (nid === endId) return [...path, nid];
        if (!seen.has(nid)) {
          seen.add(nid);
          q.push([...path, nid]);
        }
      }
    }
    return null;
  }

  _grantTempLevies(rid, amount) {
    const r = this.state.realms[rid];
    if (!r || amount <= 0) return;
    r.bonusLevies = (r.bonusLevies || 0) + amount;
    r.manpowerPool = Math.min(this.getMaxLevies(rid), r.manpowerPool + amount);
  }

  // --- F10 Query & Preview Selectors ---

  canDeclareWar(atkId, defId, cbType, provId = null) {
    const reasons = [];
    const costs = { prestige: 0, piety: 0, ae: 0 };
    const alliesJoining = { atk: [], def: [] };
    const atk = this.state.realms[atkId];
    const def = this.state.realms[defId];

    if (!atk || !def || !atk.alive || !def.alive || atkId === defId) {
      return { ok: false, reasons: ['無效的宣戰目標'], costs, alliesJoining, warGoal: null };
    }
    if (this.isAtWarWith(atkId, defId)) {
      reasons.push('雙方已在交戰中');
    }
    if (this.hasTruce(atkId, defId)) {
      reasons.push(`雙方停戰協議持續至 ${this._formatTruceEnd(atk.truces[defId])}`);
    }
    if (this._arePUPartners(atkId, defId)) {
      reasons.push('共主聯邦夥伴之間無法直接宣戰');
    }

    const defProvs = this.getOwnedProvinces(defId);
    const warGoal = provId && this.state.provinces[provId]?.owner === defId
      ? provId
      : (defProvs.find(p => atk.claims.includes(p.id))?.id || defProvs[0]?.id || null);

    if (!warGoal) {
      reasons.push('目標無可征服領地');
    }

    const warCostMult = Math.max(0.5, 1 + this.getLifestyleBonus(atk, 'warCostMod'));
    const aeGainMult = Math.max(0.5, 1 + this.getLifestyleBonus(atk, 'aeGainMod'));
    const hre = this.state.hre;
    const landfriedeMult = (hre && hre.reforms.includes('landfriede') && hre.members.includes(atkId) && hre.members.includes(defId)) ? 2 : 1;

    if (cbType === 'claim') {
      costs.prestige = Math.round(40 * warCostMult);
      costs.ae = Math.round(6 * aeGainMult * landfriedeMult);
      if (!warGoal || !atk.claims.includes(warGoal)) {
        reasons.push('沒有對該行省的合法宣稱權，請先派遣間諜偽造宣稱');
      }
      if (atk.prestige < costs.prestige) {
        reasons.push(`發動宣稱戰爭需要至少 ${costs.prestige} 威望`);
      }
    } else if (cbType === 'holy') {
      const pMult = Math.max(0.5, 1 + this.getLifestyleBonus(atk, 'pietyCostMod'));
      costs.piety = Math.round(80 * pMult);
      costs.ae = Math.round(5 * aeGainMult * landfriedeMult);
      const canExcommHoly = atk.religion === 'catholic' && def.religion === 'catholic' && def.excommunicated;
      if (atk.religion === def.religion && !canExcommHoly) {
        reasons.push('宗教聖戰只能對異教國家或遭絕罰的天主教君主發動');
      }
      if (atk.piety < costs.piety) {
        reasons.push(`發動宗教聖戰需要至少 ${costs.piety} 虔誠`);
      }
    } else if (cbType === 'nocb') {
      costs.prestige = Math.round(120 * warCostMult);
      costs.ae = Math.round(18 * aeGainMult * landfriedeMult);
      if (atk.prestige < costs.prestige) {
        reasons.push(`無理由突襲需要消耗 ${costs.prestige} 威望`);
      }
    } else if (cbType !== 'civil') {
      reasons.push('無效宣戰理由');
    }

    // Defensive allies
    for (const al of (def.allies || [])) {
      if (al !== atkId && this.state.realms[al]?.alive && !this.isAtWarWith(al, atkId) && !alliesJoining.def.includes(al)) {
        alliesJoining.def.push(al);
      }
    }
    // PU partners of defender
    for (const pu of (this.state.personalUnions || [])) {
      const partner = pu.senior === defId ? pu.junior : (pu.junior === defId ? pu.senior : null);
      if (partner && partner !== atkId && this.state.realms[partner]?.alive && !this.isAtWarWith(partner, atkId) && !alliesJoining.def.includes(partner)) {
        alliesJoining.def.push(partner);
      }
    }
    // HRE Imperial Defense if outsider attacks HRE member
    if (hre && !hre.members.includes(atkId) && hre.members.includes(defId)) {
      const empId = hre.emperorId;
      if (empId && empId !== atkId && empId !== defId && this.state.realms[empId]?.alive
          && !this.isAtWarWith(empId, atkId) && !this.hasTruce(empId, atkId) && !alliesJoining.def.includes(empId)) {
        alliesJoining.def.push(empId);
      }
    }

    // Offensive allies
    for (const al of (atk.allies || [])) {
      if (al !== defId && !alliesJoining.def.includes(al) && this.state.realms[al]?.alive
          && !this.isAtWarWith(al, defId) && (this.state.realms[al].opinions[atkId] || 0) >= 20
          && !alliesJoining.atk.includes(al)) {
        alliesJoining.atk.push(al);
      }
    }
    // PU junior of attacker always joins offensively
    for (const pu of (this.state.personalUnions || [])) {
      if (pu.senior === atkId && pu.junior !== defId && this.state.realms[pu.junior]?.alive
          && !alliesJoining.def.includes(pu.junior) && !this.isAtWarWith(pu.junior, defId)
          && !alliesJoining.atk.includes(pu.junior)) {
        alliesJoining.atk.push(pu.junior);
      }
    }

    return { ok: reasons.length === 0, reasons, costs, alliesJoining, warGoal };
  }

  canArrangeMarriage(ridA, ridB) {
    const reasons = [];
    const a = this.state.realms[ridA];
    const b = this.state.realms[ridB];
    if (!a || !b || !a.alive || !b.alive || ridA === ridB) {
      return { ok: false, reasons: ['無效聯姻對象'], currentOpinion: 0, requiredOpinion: 0 };
    }
    const currentOpinion = Math.round(b.opinions[ridA] || 0);
    const dip = this.getEffectiveStats(ridA)[0];
    const allyCap = 4 + this.getLifestyleBonus(a, 'allyCap');
    const chancMod = a.council.chancellor === 'relations' ? 5 : 0;
    const requiredOpinion = Math.round(
      -10 - (dip - 10) * 2.5 - (a.traits.includes('diplomat') ? 15 : 0)
      - this.getLifestyleBonus(a, 'marriageMod') - chancMod
    );

    if (this.isAtWarWith(ridA, ridB)) reasons.push('交戰國無法聯姻');
    if (a.allies.includes(ridB)) reasons.push('雙方已是同盟');
    if (a.allies.length >= allyCap) reasons.push(`同盟數量已達上限 (${allyCap})`);
    if ((a.religion === 'sunni') !== (b.religion === 'sunni')) {
      reasons.push('基督教與伊斯蘭王朝無法直接皇室聯姻');
    }
    if (currentOpinion < requiredOpinion) {
      reasons.push(`${b.name} 好感不足（目前 ${currentOpinion}，需達 ${requiredOpinion}）`);
    }
    return { ok: reasons.length === 0, reasons, currentOpinion, requiredOpinion };
  }

  getBuildingCost(rid, provId, buildingKey) {
    const r = this.state.realms[rid];
    const p = this.state.provinces[provId];
    const b = BUILDINGS[buildingKey];
    if (!r || !r.alive || !p || !b || p.owner !== rid) {
      return { cost: 0, ok: false, reason: '無法在此行省建設', curLv: 0, maxLv: b?.maxLv || 0 };
    }
    const curLv = p.buildings[buildingKey] || 0;
    if (curLv >= b.maxLv) {
      return { cost: 0, ok: false, reason: '此建築已達最高等級', curLv, maxLv: b.maxLv };
    }
    const stewardDisc = r.council.steward === 'build' ? 0.85 : 1.0;
    const lsDisc = Math.max(0.6, 1 + this.getLifestyleBonus(r, 'buildCostMod'));
    const cost = Math.round(b.baseCost * (1 + curLv * 0.55) * stewardDisc * lsDisc);
    if (r.bankrupt) {
      return { cost, ok: false, reason: '國庫破產中，無法興建建築', curLv, maxLv: b.maxLv };
    }
    if (r.gold < cost) {
      return { cost, ok: false, reason: `金幣不足（需要 ${cost}）`, curLv, maxLv: b.maxLv };
    }
    return { cost, ok: true, curLv, maxLv: b.maxLv };
  }

  getDevelopCost(rid, provId) {
    const r = this.state.realms[rid];
    const p = this.state.provinces[provId];
    if (!r || !r.alive || !p || p.owner !== rid) {
      return { cost: 0, ok: false, reason: '非本國領地' };
    }
    const devMod = this.getTraitBonus(r, 'devMod');
    const lsDisc = Math.max(0.55, 1 + this.getLifestyleBonus(r, 'devCostMod'));
    const cost = Math.max(25, Math.round(((55 + p.dev * 5) / (1 + devMod)) * lsDisc));
    if (r.bankrupt) {
      return { cost, ok: false, reason: '國庫破產中，無法開發行省' };
    }
    if (r.gold < cost) {
      return { cost, ok: false, reason: `金幣不足（需要 ${cost}）` };
    }
    return { cost, ok: true };
  }

  getPeacePreview(warId, proposerId, demandType, selectedProvIds = []) {
    const war = this.state.wars.find(w => w.id === warId);
    if (!war || (!war.attackers.includes(proposerId) && !war.defenders.includes(proposerId))) {
      return { ok: false, maxTake: 0, myScore: 0, isWarLeader: false, isSeparatePeace: false, validProvs: [], reasons: ['戰爭已結束或非參戰國'] };
    }
    const isAttacker = war.attackers.includes(proposerId);
    const myScore = Math.round(isAttacker ? war.warscore : -war.warscore);
    const isWarLeader = proposerId === war.leaderA || proposerId === war.leaderD;
    const isSeparatePeace = !isWarLeader;
    const oppLeaderId = isAttacker ? war.leaderD : war.leaderA;
    const reasons = [];

    if (isSeparatePeace) {
      if (demandType === 'enforce') {
        reasons.push('僅戰爭主導國可要求割地停戰；盟友僅可單獨白和或投降退出');
        return { ok: false, maxTake: 0, myScore, isWarLeader, isSeparatePeace, validProvs: [], reasons };
      }
      if (demandType === 'white') {
        const ownOcc = this.getOwnedProvinces(proposerId).filter(p => p.controller !== proposerId).length;
        if (myScore < -25 && ownOcc > 0) {
          reasons.push('我方戰局處於明顯劣勢，敵國拒絕單獨白和');
        }
        return { ok: reasons.length === 0, maxTake: 0, myScore, isWarLeader, isSeparatePeace, validProvs: [], reasons };
      }
      if (demandType === 'surrender') {
        return { ok: true, maxTake: 0, myScore, isWarLeader, isSeparatePeace, validProvs: [], reasons };
      }
      return { ok: false, maxTake: 0, myScore, isWarLeader, isSeparatePeace, validProvs: [], reasons: ['無效停戰條件'] };
    }

    // War leader
    const maxTake = myScore >= 85 ? 3 : (myScore >= 60 ? 2 : (myScore >= 35 ? 1 : 0));
    const validProvs = (selectedProvIds || [])
      .filter(pid => this.state.provinces[pid]?.owner === oppLeaderId)
      .slice(0, maxTake);

    if (demandType === 'enforce') {
      if ((selectedProvIds || []).length > 0 && myScore < 35) {
        reasons.push(`戰爭分數不足（目前 ${myScore}%，至少需 35% 才能迫使敵國割地）`);
      } else if (validProvs.length === 0 && myScore < 30) {
        reasons.push('戰爭分數至少需 30% 才能要求賠款勝訴');
      }
    } else if (demandType === 'white') {
      if (myScore < -20) {
        reasons.push('我方處於明顯劣勢，敵國拒絕無條件停戰');
      }
    } else if (demandType !== 'surrender') {
      reasons.push('無效停戰條件');
    }

    return { ok: reasons.length === 0, maxTake, myScore, isWarLeader, isSeparatePeace, validProvs, reasons };
  }

  _getHopSpeed(army, fromProv, toProv) {
    const isSea = fromProv.seaNeighbors.includes(toProv.id);
    const terrain = TERRAIN_INFO[toProv.terrain] || TERRAIN_INFO.plains;
    const base = isSea ? 0.085 : (terrain.defBonus >= 0.3 ? 0.095 : 0.135);
    const r = this.state.realms[army.realmId];
    const lsSpeed = r ? (1 + this.getLifestyleBonus(r, 'moveSpeedMod')) : 1.0;
    return base * lsSpeed;
  }

  getMarchPreview(armyId, destProvId) {
    const army = this.state.armies.find(a => a.id === armyId);
    const dest = this.state.provinces[destProvId];
    if (!army) {
      return { ok: false, reason: '找不到部隊', path: [], days: 0, crossesSea: false, destTerrain: dest?.terrain || 'plains', attritionRisk: false };
    }
    if (army.inBattle) {
      return { ok: false, reason: '部隊交戰中無法行軍', path: [], days: 0, crossesSea: false, destTerrain: dest?.terrain || 'plains', attritionRisk: false };
    }
    if (!dest || army.provinceId === destProvId) {
      return { ok: false, reason: '目標行省與當前位置相同或無效', path: [], days: 0, crossesSea: false, destTerrain: dest?.terrain || 'plains', attritionRisk: false };
    }
    const fullPath = this.findPath(army.provinceId, destProvId);
    if (!fullPath || fullPath.length < 2) {
      return { ok: false, reason: '無法抵達目標行省', path: [], days: 0, crossesSea: false, destTerrain: dest.terrain, attritionRisk: false };
    }
    let days = 0;
    let crossesSea = false;
    for (let i = 0; i < fullPath.length - 1; i++) {
      const fromP = this.state.provinces[fullPath[i]];
      const toP = this.state.provinces[fullPath[i + 1]];
      if (fromP.seaNeighbors.includes(toP.id)) crossesSea = true;
      const spd = this._getHopSpeed(army, fromP, toP);
      days += Math.ceil(1.0 / spd);
    }
    const supplyLimit = this.getProvinceSupplyLimit(destProvId);
    const armyMen = army.levies + army.maaMen;
    return {
      ok: true,
      path: fullPath.slice(1),
      days,
      crossesSea,
      destTerrain: dest.terrain,
      attritionRisk: armyMen > supplyLimit,
    };
  }

  getBattleSnapshot(battleId) {
    const bat = this.state.battles.find(b => b.id === battleId);
    if (!bat) return null;
    const prov = this.state.provinces[bat.provinceId];
    const war = this.state.wars.find(w => w.id === bat.warId);
    const isHoly = war?.cb === 'holy';
    const terrain = TERRAIN_INFO[prov?.terrain] || TERRAIN_INFO.plains;

    const idsA = bat.armiesA || [bat.armyA];
    const idsB = bat.armiesB || [bat.armyB];
    const listA = idsA.map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);
    const listB = idsB.map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);
    const realmsA = [...new Set(listA.map(a => a.realmId))];
    const realmsB = [...new Set(listB.map(a => a.realmId))];

    const { sideADefending, sideBDefending } = this._resolveBattleDefenders(listA, listB, prov, war);
    const snapA = this._aggregateMaaSnap(listA);
    const snapB = this._aggregateMaaSnap(listB);
    const counterA = this._calcCounterMods(snapA, snapB);
    const counterB = this._calcCounterMods(snapB, snapA);

    const summarizeSide = (list, realms, isDef, counterMods, startMen) => {
      const men = list.reduce((s, a) => s + a.levies + a.maaMen, 0);
      const morale = men > 0
        ? Math.round(list.reduce((s, a) => s + a.morale * (a.levies + a.maaMen), 0) / men)
        : 0;
      const power = Math.round(list.reduce((s, a) => s + this._calcArmyCombatPower(a, prov, isDef, isHoly, counterMods.mult), 0));
      return {
        realmIds: realms,
        leaderId: realms[0] || null,
        armyIds: list.map(a => a.id),
        men,
        startMen,
        morale,
        power,
        isDefender: isDef,
      };
    };

    const defSide = sideADefending ? 'A' : (sideBDefending ? 'B' : null);
    return {
      id: bat.id,
      provinceId: bat.provinceId,
      provinceName: prov?.name || '',
      terrain: prov?.terrain || 'plains',
      days: bat.days,
      sideA: summarizeSide(listA, realmsA, sideADefending, counterA, bat.startMenA),
      sideB: summarizeSide(listB, realmsB, sideBDefending, counterB, bat.startMenB),
      terrainBonus: {
        side: defSide,
        pct: defSide ? Math.round((terrain.defBonus || 0) * 100) : 0,
        terrainName: terrain.name,
      },
      seaCrossing: {
        sideA: Boolean(bat.seaCrossingA && !sideADefending),
        sideB: Boolean(bat.seaCrossingB && !sideBDefending),
        penaltyPct: 15,
      },
      counterSummary: {
        sideA: counterA.summary,
        sideB: counterB.summary,
      },
    };
  }

  getPlayerAlerts() {
    if (!this.state) return [];
    const r = this.state.realms[this.state.playerId];
    if (!r || !r.alive) return [];
    const alerts = [];
    const owned = this.getOwnedProvinces(r.id);
    const eco = this.getEconomyBreakdown(r.id);
    const wars = this.getRealmWars(r.id);
    const facPow = this.getFactionPowerPct(r.id);

    // 1. Danger: Own province under siege or occupied
    const threatened = owned.find(p => p.controller !== r.id || p.siege);
    if (threatened) {
      alerts.push({
        id: 'alert_homeland_threat',
        severity: 'danger',
        icon: 'war',
        title: threatened.controller !== r.id ? `領地「${threatened.name}」淪陷` : `「${threatened.name}」正遭圍城`,
        detail: '敵軍正威脅本國領土，請儘速集結軍隊解圍或收復！',
        action: { tab: 'wars', provId: threatened.id, warId: wars[0]?.id },
      });
    }

    // 2. Danger: Active Civil War
    const activeCw = (this.state.civilWars || []).find(cw => cw.realmId === r.id);
    if (activeCw) {
      alerts.push({
        id: 'alert_civil_war',
        severity: 'danger',
        icon: 'faction',
        title: `內戰爆發：${activeCw.leaderName}叛軍`,
        detail: '叛亂軍團正在境內作亂，擊潰叛軍以平定內戰！',
        action: { tab: 'military', provId: r.capital },
      });
    }

    // 3. Danger: Faction danger
    if (facPow >= 80 || r.factionDiscontent >= 50) {
      alerts.push({
        id: 'alert_faction',
        severity: 'danger',
        icon: 'faction',
        title: `封臣派系危機 (${facPow}%)`,
        detail: '不滿的封臣正在醞釀最後通牒，建議贈禮、宴會或調整契約。',
        action: { tab: 'vassals' },
      });
    }

    // 4. Danger: Bankruptcy / debt
    if (r.bankrupt || r.gold <= -50 || (eco.net < 0 && r.gold < 30)) {
      alerts.push({
        id: 'alert_bankrupt',
        severity: 'danger',
        icon: 'gold',
        title: r.bankrupt ? '國庫破產危機' : '財政赤字預警',
        detail: `目前國庫 ${Math.round(r.gold)} 金（月淨收支 ${eco.net >= 0 ? '+' : ''}${eco.net}），請解散閒置軍隊或增稅。`,
        action: { tab: 'ruler' },
      });
    }

    // 5. Danger: High stress
    if (r.stress >= 70) {
      alerts.push({
        id: 'alert_stress',
        severity: 'danger',
        icon: 'stress',
        title: `君主壓力過高 (${Math.round(r.stress)}%)`,
        detail: '壓力即將崩潰，建議舉辦皇家盛宴或前往朝聖紓壓。',
        action: { tab: 'ruler' },
      });
    }

    // 6. Warn: Winning war ready to enforce peace
    for (const w of wars) {
      const isLeader = w.leaderA === r.id || w.leaderD === r.id;
      const myScore = w.attackers.includes(r.id) ? w.warscore : -w.warscore;
      if (isLeader && myScore >= 35) {
        alerts.push({
          id: `alert_peace_${w.id}`,
          severity: 'warn',
          icon: 'peace',
          title: `可迫使敵國割地停戰 (${Math.round(myScore)}%)`,
          detail: `${w.name} 戰果輝煌，可開啟停戰談判收割勝利！`,
          action: { tab: 'wars', warId: w.id },
        });
        break;
      }
    }

    // 7. Warn: At war with 0 raised armies
    const myArmies = this.state.armies.filter(a => a.realmId === r.id && !a.isRebel);
    if ((wars.length > 0 || activeCw) && myArmies.length === 0 && (r.manpowerPool + this._getUnraisedMaaMen(r.id)) >= 300) {
      alerts.push({
        id: 'alert_unraised_army',
        severity: 'warn',
        icon: 'war',
        title: '戰時尚未集結王師',
        detail: '前線戰火已燃，請前往軍事面板集結徵召兵與常備軍。',
        action: { tab: 'military', provId: r.capital },
      });
    }

    // 8. Warn: High AE
    if (r.ae >= 32) {
      alerts.push({
        id: 'alert_ae',
        severity: 'warn',
        icon: 'faction',
        title: `侵略擴張過高 (AE ${Math.round(r.ae)})`,
        detail: '鄰國正警惕你的擴張，建議命外交大臣平息國際戒心。',
        action: { tab: 'vassals' },
      });
    }

    // 9. Info: Lifestyle perk ready
    const lsDef = r.lifestyle ? LIFESTYLES[r.lifestyle.focus] : null;
    if (lsDef && r.lifestyle.xp >= 100 && lsDef.perks.some(p => !r.lifestyle.perks.includes(p.id))) {
      alerts.push({
        id: 'alert_lifestyle',
        severity: 'info',
        icon: 'lifestyle',
        title: '可解鎖生活方式專長',
        detail: `「${lsDef.name}」已累積 ${Math.floor(r.lifestyle.xp)} 經驗，可解鎖新專長。`,
        action: { tab: 'ruler' },
      });
    }

    // 10. Info: Surplus gold in peacetime
    if (wars.length === 0 && !r.bankrupt && r.gold >= 160) {
      alerts.push({
        id: 'alert_build',
        severity: 'info',
        icon: 'gold',
        title: '國庫充盈可投資建設',
        detail: `現有 ${Math.round(r.gold)} 金，可在領地興建市集、兵營或開發發展度。`,
        action: { provId: r.capital },
      });
    }

    return alerts.slice(0, 8);
  }

  // --- F10 Mutating Control Commands ---

  setCouncilTask(rid, role, task) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    const valid = {
      chancellor: ['relations', 'ae', 'vassals'],
      marshal: ['levies', 'discipline', 'control'],
      steward: ['tax', 'dev', 'build'],
      spymaster: ['scheme', 'disrupt'],
    };
    if (!valid[role]) return { ok: false, msg: '無效內閣職位' };
    if (!valid[role].includes(task)) return { ok: false, msg: '無效內閣任務' };
    r.council[role] = task;
    if (!r.councilDays) r.councilDays = { chancellor: 0, marshal: 0, steward: 0, spymaster: 0 };
    r.councilDays[role] = 0;
    this._bumpRev('economy', 'panel');
    return { ok: true, data: { role, task } };
  }

  setPaused(bool) {
    if (!this.state) return { ok: false, msg: '尚未開始遊戲' };
    if (!bool && this.state.pendingEvent) {
      return { ok: false, msg: '請先處理當前事件' };
    }
    this.state.paused = Boolean(bool);
    return { ok: true, data: { paused: this.state.paused } };
  }

  setSpeed(n) {
    if (!this.state) return { ok: false, msg: '尚未開始遊戲' };
    if (!Number.isInteger(n) || n < 1 || n > 3) {
      return { ok: false, msg: '遊戲速度必須為 1 至 3 的整數' };
    }
    this.state.speed = n;
    return { ok: true, data: { speed: n } };
  }

  setLifestyle(rid, focus) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    if (!LIFESTYLES[focus]) return { ok: false, msg: '無效的生活方式專注' };
    if (!r.lifestyle) r.lifestyle = { focus, xp: 0, perks: [] };
    r.lifestyle.focus = focus;
    this._bumpRev('economy', 'panel');
    return { ok: true, data: { focus, lifestyle: r.lifestyle } };
  }

  unlockLifestylePerk(rid, perkId) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    if (!r.lifestyle) return { ok: false, msg: '尚未選擇生活方式' };
    const focusDef = LIFESTYLES[r.lifestyle.focus];
    const perk = focusDef?.perks?.find(p => p.id === perkId);
    if (!perk) {
      const existsElsewhere = Object.values(LIFESTYLES).some(ls => ls.perks.some(p => p.id === perkId));
      return { ok: false, msg: existsElsewhere ? '請先切換至對應的生活方式專注' : '無效的生活方式專長' };
    }
    if (r.lifestyle.perks.includes(perkId)) {
      return { ok: false, msg: '已解鎖此項專長' };
    }
    if (r.lifestyle.xp < perk.cost) {
      return { ok: false, msg: `生活方式經驗不足（需要 ${perk.cost}，目前 ${Math.floor(r.lifestyle.xp)}）` };
    }
    r.lifestyle.xp -= perk.cost;
    r.lifestyle.perks.push(perkId);
    if (rid === this.state.playerId) {
      this._log('realm', `✨ 解鎖「${focusDef.name}」專長：【${perk.name}】（${perk.desc}）！`);
    }
    this._bumpRev('economy', 'panel');
    return { ok: true, data: { perkId, remainingXp: r.lifestyle.xp } };
  }

  setVassalContract(rid, vassalId, taxLevel, levyLevel, forcedByHook = false) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    const v = r.vassals.find(x => x.id === vassalId);
    if (!v) return { ok: false, msg: '找不到指定封臣' };
    const validLv = ['low', 'normal', 'high'];
    if (!validLv.includes(taxLevel) || !validLv.includes(levyLevel)) {
      return { ok: false, msg: '無效的契約等級' };
    }
    const curTax = v.taxLevel || 'normal';
    const curLevy = v.levyLevel || 'normal';
    if (curTax === taxLevel && curLevy === levyLevel) {
      return { ok: false, msg: '封臣契約條款未變更' };
    }
    const halfPen = this.hasPerk(r, 'ste_golden');
    const opFor = (lv) => lv === 'low' ? 10 : (lv === 'high' ? (halfPen ? -8 : -15) : 0);
    let newContractOp = opFor(taxLevel) + opFor(levyLevel);
    const oldContractOp = v.contractOp || 0;
    if (forcedByHook) {
      newContractOp = Math.max(oldContractOp, newContractOp);
    }
    v.opinion = clamp(v.opinion + (newContractOp - oldContractOp), -100, 100);
    v.contractOp = newContractOp;
    v.taxLevel = taxLevel;
    v.levyLevel = levyLevel;

    if (rid === this.state.playerId) {
      const lvLabel = { low: '低', normal: '標準', high: '重' };
      this._log('realm', `📜 調整封臣「${v.name}」契約：稅率【${lvLabel[taxLevel]}】／徵兵【${lvLabel[levyLevel]}】${forcedByHook ? '（以把柄強制）' : ''}。`);
    }
    this._bumpRev('economy', 'panel');
    return { ok: true, data: { vassalId, taxLevel, levyLevel, opinion: v.opinion } };
  }

  performHreAction(rid, action, targetId = null) {
    const r = this.state.realms[rid];
    const hre = this.state.hre;
    if (!r || !r.alive || !hre) return { ok: false, msg: '無效國家或帝國體制' };

    if (action === 'pass_reform') {
      if (rid !== hre.emperorId) return { ok: false, msg: '僅神聖羅馬皇帝可頒布帝國改革' };
      const nextReform = HRE_CONFIG.reforms.find(rf => !hre.reforms.includes(rf.id));
      if (!nextReform) return { ok: false, msg: '已通過所有神聖羅馬帝國改革' };
      if (hre.authority < nextReform.cost) {
        return { ok: false, msg: `帝國權威不足（需要 ${nextReform.cost}，目前 ${Math.floor(hre.authority)}）` };
      }
      hre.authority = Number((hre.authority - nextReform.cost).toFixed(2));
      hre.reforms.push(nextReform.id);
      if (nextReform.id === 'ewiger_kaiser') hre.hereditary = true;
      r.prestige += 120;
      this._log('historic', `🦅 神聖羅馬皇帝 ${r.name} 頒布帝國改革【${nextReform.name}】！（${nextReform.desc}）`);
      this._bumpRev('economy', 'panel');
      return { ok: true, data: { reform: nextReform, authority: hre.authority } };
    }

    if (action === 'imperial_tax') {
      if (rid !== hre.emperorId) return { ok: false, msg: '僅神聖羅馬皇帝可徵收帝國特稅' };
      if (hre.authority < 15) return { ok: false, msg: '需要至少 15 點帝國權威' };
      hre.authority = Number((hre.authority - 15).toFixed(2));
      const aliveMembers = hre.members.filter(m => this.state.realms[m]?.alive);
      const gain = 60 + aliveMembers.length * 12;
      r.gold += gain;
      for (const mid of aliveMembers) {
        if (mid !== rid) {
          this.state.realms[mid].opinions[rid] = clamp((this.state.realms[mid].opinions[rid] || 0) - 6, -100, 100);
        }
      }
      this._log('economy', `🦅 皇帝向帝國諸侯徵收帝國特稅，獲得 +${gain} 金幣。`);
      this._bumpRev('economy', 'panel');
      return { ok: true, data: { goldGain: gain, authority: hre.authority } };
    }

    if (action === 'demand_peace') {
      if (rid !== hre.emperorId) return { ok: false, msg: '僅神聖羅馬皇帝可下令帝國內部停火' };
      if (hre.authority < 10) return { ok: false, msg: '需要至少 10 點帝國權威' };
      const war = this.state.wars.find(w =>
        (targetId ? (w.id === targetId || w.leaderA === targetId || w.leaderD === targetId) : true)
        && hre.members.includes(w.leaderA) && hre.members.includes(w.leaderD)
      );
      if (!war) return { ok: false, msg: '找不到可敕令停火的帝國內部戰爭' };
      hre.authority = Number((hre.authority - 10).toFixed(2));
      r.prestige += 15;
      const wIdx = this.state.wars.indexOf(war);
      this._endWarCleanup(wIdx, true);
      this._log('diplomacy', `🦅 神聖羅馬皇帝敕令帝國諸侯停火，終止了「${war.name}」！`);
      this._bumpRev('map', 'wars', 'panel');
      return { ok: true, data: { endedWarId: war.id, authority: hre.authority } };
    }

    if (action === 'demand_unlawful') {
      if (rid !== hre.emperorId) return { ok: false, msg: '僅神聖羅馬皇帝可追討帝國非法領土' };
      const p = this.state.provinces[targetId];
      if (!p || hre.members.includes(p.owner)) {
        return { ok: false, msg: '目標行省必須由非帝國成員佔有' };
      }
      if (!r.claims.includes(targetId)) r.claims.push(targetId);
      hre.authority = Math.min(100, Number((hre.authority + 4).toFixed(2)));
      this._log('diplomacy', `🦅 皇帝對「${p.name}」宣告帝國主權，獲得合法宣稱與 +4 帝國權威。`);
      this._bumpRev('panel');
      return { ok: true, data: { provId: targetId, authority: hre.authority } };
    }

    if (action === 'court_elector' || action === 'improve_elector') {
      if (!hre.members.includes(rid)) return { ok: false, msg: '僅神聖羅馬帝國成員可拉攏選帝侯' };
      if (!hre.electors.includes(targetId) || !this.state.realms[targetId]?.alive) {
        return { ok: false, msg: '目標必須為存續中的帝國選帝侯' };
      }
      if (r.bankrupt || r.gold < 50) return { ok: false, msg: '需要 50 金幣拉攏選帝侯' };
      r.gold -= 50;
      const el = this.state.realms[targetId];
      el.opinions[rid] = clamp((el.opinions[rid] || 0) + 25, -100, 100);
      r.prestige += 15;
      this._log('diplomacy', `🦅 向選帝侯「${el.name}」致贈帝國厚禮，選帝好感 +25。`);
      this._bumpRev('economy', 'panel');
      return { ok: true, data: { electorId: targetId, opinion: el.opinions[rid] } };
    }

    if (action === 'join_hre') {
      if (hre.members.includes(rid)) return { ok: false, msg: '已是神聖羅馬帝國成員' };
      if (r.religion !== 'catholic') return { ok: false, msg: '僅天主教國家可申請加入神聖羅馬帝國' };
      const emp = this.state.realms[hre.emperorId];
      if (!emp || !emp.alive) return { ok: false, msg: '帝國皇位空懸' };
      if ((emp.opinions[rid] || 0) < 25) return { ok: false, msg: `皇帝好感需至少 25（目前 ${Math.round(emp.opinions[rid] || 0)}）` };
      const bordersHre = this.getNeighborForeignProvinces(rid).some(pid => hre.members.includes(this.state.provinces[pid]?.owner));
      if (!bordersHre) return { ok: false, msg: '領土須與神聖羅馬帝國接壤' };
      hre.members.push(rid);
      hre.authority = Math.min(100, Number((hre.authority + 5).toFixed(2)));
      this._log('historic', `🦅 ${r.name} 正式加入神聖羅馬帝國！`);
      this._bumpRev('map', 'panel');
      return { ok: true, data: { members: hre.members.length } };
    }

    if (action === 'leave_hre') {
      if (!hre.members.includes(rid)) return { ok: false, msg: '非神聖羅馬帝國成員' };
      if (rid === hre.emperorId) return { ok: false, msg: '現任皇帝不可退出帝國' };
      hre.members = hre.members.filter(m => m !== rid);
      hre.electors = hre.electors.filter(e => e !== rid);
      hre.authority = Math.max(0, Number((hre.authority - 8).toFixed(2)));
      const emp = this.state.realms[hre.emperorId];
      if (emp) emp.opinions[rid] = clamp((emp.opinions[rid] || 0) - 35, -100, 100);
      this._log('historic', `🦅 ${r.name} 宣布退出神聖羅馬帝國！`);
      this._bumpRev('map', 'panel');
      return { ok: true, data: { members: hre.members.length } };
    }

    return { ok: false, msg: '無效的帝國行動' };
  }

  useHook(rid, targetId, action) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    const hIdx = (r.hooks || []).findIndex(h => h.targetId === targetId);
    if (hIdx < 0) return { ok: false, msg: '你並未掌握此對象的把柄' };
    const hook = r.hooks[hIdx];
    const isStrong = hook.type === 'strong';

    const consumeHook = (forceRemove = false) => {
      if (isStrong && !forceRemove) {
        hook.type = 'weak';
      } else {
        r.hooks.splice(hIdx, 1);
      }
    };

    if (action === 'force_contract') {
      if (!hook.targetIsVassal) return { ok: false, msg: '強制修改契約僅適用於本國封臣把柄' };
      const v = r.vassals.find(x => x.id === targetId);
      if (!v) return { ok: false, msg: '找不到封臣' };
      const newTax = 'high';
      const newLevy = isStrong ? 'high' : (v.levyLevel || 'normal');
      if (v.taxLevel === newTax && v.levyLevel === newLevy) {
        return { ok: false, msg: '該封臣契約已達最高義務' };
      }
      const res = this.setVassalContract(rid, targetId, newTax, newLevy, true);
      if (!res.ok) return res;
      consumeHook(false);
      if (rid === this.state.playerId) {
        this._log('intrigue', `🗝 密室亮出把柄，迫使封臣「${v.name}」無條件簽署重義務契約！`);
      }
      this._bumpRev('economy', 'panel');
      return { ok: true, msg: '已動用把柄強制提高封臣契約且無好感懲罰', data: res.data };
    }

    if (action === 'boost_scheme' || action === 'scheme_boost') {
      const sch = r.schemes.find(s => s.targetId === targetId || this.state.provinces[s.targetId]?.owner === targetId);
      if (!sch) return { ok: false, msg: '沒有針對該目標進行中的計謀' };
      sch.chance = clamp(sch.chance + (isStrong ? 30 : 20), 15, 95);
      sch.progress = Math.min(99, sch.progress + 25);
      consumeHook(false);
      if (rid === this.state.playerId) {
        this._log('intrigue', `🗝 動用把柄加速「${sch.label}」，成功率提升至 ${sch.chance}%！`);
      }
      this._bumpRev('panel');
      return { ok: true, data: { schemeId: sch.id, chance: sch.chance, progress: sch.progress } };
    }

    if (action === 'force_alliance' || action === 'diplomacy') {
      if (hook.targetIsVassal) return { ok: false, msg: '外交互動把柄僅適用於外國君主' };
      const tr = this.state.realms[targetId];
      if (!tr || !tr.alive) return { ok: false, msg: '目標國家已不復存在' };
      if (this.isAtWarWith(rid, targetId)) return { ok: false, msg: '交戰中無法動用把柄迫使結盟' };
      const boost = isStrong ? 55 : 35;
      tr.opinions[rid] = clamp((tr.opinions[rid] || 0) + boost, -100, 100);
      let married = false;
      if (!r.allies.includes(targetId)) {
        const mRes = this.arrangeMarriage(rid, targetId);
        married = mRes.ok;
      }
      consumeHook(true);
      if (rid === this.state.playerId) {
        this._log('intrigue', `🗝 以秘辛要脅「${tr.name}」，迫使其好感大增並促成王室同盟！`);
      }
      this._bumpRev('map', 'panel');
      return { ok: true, data: { opinion: tr.opinions[rid], allied: married || r.allies.includes(targetId) } };
    }

    if (action === 'extort_gold') {
      const goldGain = isStrong ? 90 : 60;
      r.gold += goldGain;
      if (!hook.targetIsVassal && this.state.realms[targetId]) {
        this.state.realms[targetId].gold = Math.max(-100, this.state.realms[targetId].gold - goldGain);
      }
      consumeHook(false);
      if (rid === this.state.playerId) {
        this._log('intrigue', `🗝 憑把柄向「${hook.targetName}」勒索了 ${goldGain} 金幣！`);
      }
      this._bumpRev('economy', 'panel');
      return { ok: true, data: { goldGain } };
    }

    return { ok: false, msg: '無效的把柄行動' };
  }

  // --- Phase 3B: Government Unique Actions ---

  getGovUniqueActions(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return [];
    const cd = Math.max(0, (r.govActionCooldownUntil || 0) - (this.state.totalDays || 0));
    const map = {
      feudal: [
        { id: 'estates_general', label: '🏛 召開三級會議', desc: '消耗 20 威望 → 全封臣好感 +12、稅收 +8%（180天）', cd },
      ],
      republic: [
        { id: 'grand_council_trade', label: '⛵ 大議會特許商團', desc: '消耗 30 威望 → 立即獲 +95 金、稅收 +10%（180天）', cd },
      ],
      empire: [
        { id: 'golden_bull', label: '🦅 頒布帝國黃金詔書', desc: '花費 45 金 → 威望 +65、全封臣好感 +10', cd },
      ],
      order: [
        { id: 'crusader_call', label: '✠ 號召歐陸聖戰騎士', desc: '消耗 60 虔誠 → 立即補充 +900 兵源、威望 +30', cd },
      ],
      theocracy: [
        { id: 'papal_indulgence', label: '⛪ 頒布教會敕令', desc: '消耗 50 虔誠 → 立即獲 +110 金、壓力 -15', cd },
      ],
      sultanate: [
        { id: 'janissary_levy', label: '⚔ 徵召新軍禁衛', desc: '花費 40 金 → 立即補充 +1,100 兵源、威望 +25', cd },
      ],
      horde: [
        { id: 'great_kurultai', label: '🐺 召開大忽里台', desc: '花費 40 金 → 立即補充 +1,100 兵源、威望 +25', cd },
      ],
    };
    return map[r.gov] || map.feudal;
  }

  performGovAction(rid, actionId) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    const nowDay = this.state.totalDays || 0;
    if ((r.govActionCooldownUntil || 0) > nowDay) {
      return { ok: false, msg: `政體國策冷卻中（尚餘 ${r.govActionCooldownUntil - nowDay} 天）` };
    }
    const pushMod = (id, label, amount, days) => {
      r.realmModifiers = (r.realmModifiers || []).filter(m => m.id !== id);
      r.realmModifiers.push({ id, label, stat: 'tax_mult', amount, remainingDays: days });
    };

    if (actionId === 'estates_general') {
      if (r.prestige < 20) return { ok: false, msg: '威望不足 20' };
      r.prestige -= 20;
      for (const v of (r.vassals || [])) v.opinion = clamp((v.opinion || 0) + 12, -100, 100);
      pushMod('mod_gov_estates', '三級會議協稅', 0.08, 180);
      this._log('realm', `🏛 ${r.name}召開三級會議，安撫封臣並獲准徵收特別協稅（+8%）！`);
    } else if (actionId === 'grand_council_trade') {
      if (r.prestige < 30) return { ok: false, msg: '威望不足 30' };
      r.prestige -= 30;
      r.gold += 95;
      pushMod('mod_gov_trade', '大議會特許航運', 0.10, 180);
      this._log('economy', `⛵ ${r.name}大議會批准遠洋特許商團，獲利 +95 金且稅收 +10%！`);
    } else if (actionId === 'golden_bull') {
      if (r.gold < 45) return { ok: false, msg: '金幣不足 45' };
      r.gold -= 45;
      r.prestige += 65;
      for (const v of (r.vassals || [])) v.opinion = clamp((v.opinion || 0) + 10, -100, 100);
      this._log('realm', `🦅 ${r.name}頒布帝國黃金詔書，確立皇室正統並大幅提振威望！`);
    } else if (actionId === 'crusader_call') {
      if (r.piety < 60) return { ok: false, msg: '虔誠不足 60' };
      r.piety -= 60;
      r.manpowerPool = Math.min(this.getMaxLevies(rid) * 1.25, (r.manpowerPool || 0) + 900);
      r.prestige += 30;
      this._log('military', `✠ ${r.name}號召歐陸聖戰騎士馳援，補充 900 精銳兵源！`);
    } else if (actionId === 'papal_indulgence') {
      if (r.piety < 50) return { ok: false, msg: '虔誠不足 50' };
      r.piety -= 50;
      r.gold += 110;
      r.stress = Math.max(0, (r.stress || 0) - 15);
      this._log('economy', `⛪ ${r.name}頒布教會敕令，募集 110 金奉獻並舒緩君主壓力。`);
    } else if (actionId === 'janissary_levy' || actionId === 'great_kurultai') {
      if (r.gold < 40) return { ok: false, msg: '金幣不足 40' };
      r.gold -= 40;
      r.manpowerPool = Math.min(this.getMaxLevies(rid) * 1.25, (r.manpowerPool || 0) + 1100);
      r.prestige += 25;
      this._log('military', `⚔ ${r.name}動員精銳禁衛與部族戰士，迅速補充 1,100 兵源！`);
    } else {
      return { ok: false, msg: '無效的政體國策' };
    }

    r.govActionCooldownUntil = nowDay + 180;
    this._bumpRev('economy', 'panel');
    return { ok: true, msg: '已執行政體專屬國策！' };
  }

  // --- Player & AI Actions ---

  raiseArmy(rid, targetProvId = null, levyRatio = 1.0) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '國家不存在' };
    const existing = this.state.armies.filter(a => a.realmId === rid && !a.isRebel);
    if (existing.length >= 3) {
      return { ok: false, msg: '同時最多指揮 3 支野戰軍團' };
    }

    const owned = this.getOwnedProvinces(rid);
    if (!owned.length) return { ok: false, msg: '沒有可集結的領地' };

    const spawnProv = targetProvId && this.state.provinces[targetProvId]?.owner === rid
      ? this.state.provinces[targetProvId]
      : (this.state.provinces[r.capital]?.owner === rid ? this.state.provinces[r.capital] : owned[0]);

    const ratio = clamp(levyRatio, 0.25, 1.0);
    const levies = Math.max(0, Math.round(r.manpowerPool * ratio));
    const unraisedMaa = this._getUnraisedMaa(rid);
    const maaMen = this._getSnapMaaMen(unraisedMaa);

    if (levies + maaMen < 100) {
      return { ok: false, msg: '可用兵員不足（至少需要 100 名）' };
    }

    r.manpowerPool = Math.max(0, r.manpowerPool - levies);
    const slotLabels = ['第一王師', '第二軍團', '第三軍團'];
    const usedNames = new Set(existing.map(a => a.name));
    let armyName = `${r.name}${slotLabels[existing.length] || '軍團'}`;
    for (const lbl of slotLabels) {
      const cand = `${r.name}${lbl}`;
      if (!usedNames.has(cand)) { armyName = cand; break; }
    }

    const army = {
      id: `army_${this.nextArmyId++}`,
      realmId: rid,
      name: armyName,
      provinceId: spawnProv.id,
      levies,
      maaMen,
      maaSnap: { ...unraisedMaa },
      morale: this._getMaxMorale(rid),
      path: [],
      moveProgress: 0,
      inBattle: false,
      crossedSea: false,
      retreatLock: 0,
      sufferingAttrition: false,
    };
    this.state.armies.push(army);
    if (rid === this.state.playerId) {
      this._log('military', `在「${spawnProv.name}」集結了 ${armyName}（${(levies + maaMen).toLocaleString()} 人）。`);
    }
    this._bumpRev('map', 'economy', 'panel');
    return { ok: true, army, data: { army } };
  }

  splitArmy(armyId) {
    const army = this.state.armies.find(a => a.id === armyId);
    if (!army || army.isRebel) return { ok: false, msg: '找不到可分兵的部隊' };
    if (army.inBattle) return { ok: false, msg: '交戰中無法分兵' };
    const existing = this.state.armies.filter(a => a.realmId === army.realmId && !a.isRebel);
    if (existing.length >= 3) return { ok: false, msg: '已達 3 支軍團上限，無法再分兵' };
    if (army.levies + army.maaMen < 400) return { ok: false, msg: '兵力不足 400 人，無法分兵' };

    const halfLevies = Math.floor(army.levies / 2);
    const newSnap = { knights: 0, archers: 0, pikemen: 0, bombards: 0 };
    for (const k of Object.keys(newSnap)) {
      const take = Math.floor((army.maaSnap?.[k] || 0) / 2);
      newSnap[k] = take;
      if (army.maaSnap) army.maaSnap[k] = (army.maaSnap[k] || 0) - take;
    }
    const oldCap = Math.max(1, this._getSnapMaaMen(army.maaSnap) + this._getSnapMaaMen(newSnap));
    const newMaaMen = Math.min(army.maaMen, Math.round(army.maaMen * (this._getSnapMaaMen(newSnap) / oldCap)));
    army.levies -= halfLevies;
    army.maaMen -= newMaaMen;

    const r = this.state.realms[army.realmId];
    const newArmy = {
      id: `army_${this.nextArmyId++}`,
      realmId: army.realmId,
      name: `${r?.name || ''}第${existing.length + 1}分遣軍`,
      provinceId: army.provinceId,
      levies: halfLevies,
      maaMen: newMaaMen,
      maaSnap: newSnap,
      morale: army.morale,
      path: [],
      moveProgress: 0,
      inBattle: false,
      crossedSea: false,
      retreatLock: 0,
      sufferingAttrition: false,
    };
    this.state.armies.push(newArmy);
    this._bumpRev('map', 'panel');
    return { ok: true, army: newArmy, data: { army: newArmy } };
  }

  mergeArmies(rid, provId) {
    const list = this.state.armies.filter(a => a.realmId === rid && !a.isRebel && a.provinceId === provId && !a.inBattle);
    if (list.length < 2) return { ok: false, msg: '此行省少於 2 支可合併的己方部隊' };
    const main = list[0];
    let totalMen = main.levies + main.maaMen;
    let weightedMorale = main.morale * totalMen;
    for (let i = 1; i < list.length; i++) {
      const other = list[i];
      const oMen = other.levies + other.maaMen;
      main.levies += other.levies;
      main.maaMen += other.maaMen;
      for (const k of ['knights', 'archers', 'pikemen', 'bombards']) {
        main.maaSnap[k] = (main.maaSnap[k] || 0) + (other.maaSnap?.[k] || 0);
      }
      totalMen += oMen;
      weightedMorale += other.morale * oMen;
      const idx = this.state.armies.indexOf(other);
      if (idx >= 0) this.state.armies.splice(idx, 1);
    }
    main.morale = totalMen > 0 ? Math.round(weightedMorale / totalMen) : main.morale;
    this._bumpRev('map', 'panel');
    return { ok: true, army: main, data: { army: main } };
  }

  disbandArmy(armyId) {
    const idx = this.state.armies.findIndex(a => a.id === armyId);
    if (idx < 0) return { ok: false, msg: '找不到部隊' };
    const army = this.state.armies[idx];
    if (army.isRebel) return { ok: false, msg: '無法解散叛軍部隊' };
    if (army.inBattle) return { ok: false, msg: '交戰中無法解散部隊' };
    const r = this.state.realms[army.realmId];
    const prov = this.state.provinces[army.provinceId];
    const returnRatio = prov && prov.owner === army.realmId ? 1.0 : 0.65;
    if (r) {
      r.manpowerPool = Math.min(this.getMaxLevies(r.id), r.manpowerPool + Math.round(army.levies * returnRatio));
    }
    const provId = army.provinceId;
    this.state.armies.splice(idx, 1);
    this._reconcileProvinceSiege(provId);
    this._bumpRev('map', 'economy', 'panel');
    return { ok: true };
  }

  orderArmyMove(armyId, destProvId) {
    const army = this.state.armies.find(a => a.id === armyId);
    if (!army || army.inBattle) return { ok: false, msg: '部隊交戰中無法移動' };
    const path = this.findPath(army.provinceId, destProvId);
    if (!path || path.length < 2) return { ok: false, msg: '無法抵達目標行省' };
    army.path = path.slice(1);
    army.moveProgress = 0;
    this._bumpRev('map');
    return { ok: true };
  }

  recruitMaa(rid, maaKey) {
    const r = this.state.realms[rid];
    const def = MAA_TYPES[maaKey];
    if (!r || !r.alive || !def) return { ok: false, msg: '無效兵種' };
    if (r.bankrupt) return { ok: false, msg: '國庫破產中，無法招募常備軍' };
    const cur = r.maa[maaKey] || 0;
    if (cur >= 5) return { ok: false, msg: '此兵種已達編制上限 (5)' };
    if (r.gold < def.cost) return { ok: false, msg: `金幣不足（需要 ${def.cost}）` };
    r.gold -= def.cost;
    r.maa[maaKey] = cur + 1;
    const field = this.state.armies.find(a => a.realmId === rid && !a.isRebel && !a.inBattle && this.state.provinces[a.provinceId]?.owner === rid);
    if (field) {
      field.maaMen += def.men;
      field.maaSnap[maaKey] = (field.maaSnap[maaKey] || 0) + 1;
      this._bumpRev('map');
    }
    if (rid === this.state.playerId) {
      this._log('military', `招募了 1 支「${def.name}」（+${def.men} 精銳兵）。`);
    }
    this._bumpRev('economy', 'panel');
    return { ok: true };
  }

  buildInProvince(rid, provId, buildingKey) {
    const check = this.getBuildingCost(rid, provId, buildingKey);
    if (!check.ok) return { ok: false, msg: check.reason };
    const r = this.state.realms[rid];
    const p = this.state.provinces[provId];
    const b = BUILDINGS[buildingKey];
    r.gold -= check.cost;
    p.buildings[buildingKey] = check.curLv + 1;
    if (buildingKey === 'market') p.dev += 1;
    if (rid === this.state.playerId) {
      this._log('economy', `在「${p.name}」興建了 Lv.${check.curLv + 1} ${b.name}。`);
    }
    this._bumpRev('map', 'economy', 'panel');
    return { ok: true, data: { provId, buildingKey, level: p.buildings[buildingKey], cost: check.cost } };
  }

  developProvince(rid, provId) {
    const check = this.getDevelopCost(rid, provId);
    if (!check.ok) return { ok: false, msg: check.reason };
    const r = this.state.realms[rid];
    const p = this.state.provinces[provId];
    r.gold -= check.cost;
    p.dev += 1;
    r.prestige += 15;
    if (rid === this.state.playerId) {
      this._log('economy', `投資開發「${p.name}」，發展度提升至 ${p.dev}。`);
    }
    this._bumpRev('map', 'economy', 'panel');
    return { ok: true, data: { provId, dev: p.dev, cost: check.cost } };
  }

  declareWar(attackerId, defenderId, cbType, targetProvId = null) {
    const check = this.canDeclareWar(attackerId, defenderId, cbType, targetProvId);
    if (!check.ok) {
      return { ok: false, msg: check.reasons[0] };
    }
    const atk = this.state.realms[attackerId];
    const def = this.state.realms[defenderId];
    const warGoal = check.warGoal;

    // Only mutate state AFTER all validation passes
    atk.prestige = Math.max(0, atk.prestige - check.costs.prestige);
    atk.piety = Math.max(0, atk.piety - check.costs.piety);
    atk.ae += check.costs.ae;
    if (cbType === 'nocb') {
      atk.vassals.forEach(v => v.opinion = clamp(v.opinion - 15, -100, 100));
    }

    // Break alliance if attacking former ally
    atk.allies = atk.allies.filter(x => x !== defenderId);
    def.allies = def.allies.filter(x => x !== attackerId);

    const attackers = [attackerId, ...check.alliesJoining.atk];
    const defenders = [defenderId, ...check.alliesJoining.def];

    const hre = this.state.hre;
    const empJoined = hre && !hre.members.includes(attackerId) && hre.members.includes(defenderId)
      && defenders.includes(hre.emperorId) && hre.emperorId !== defenderId;

    const cbNames = { claim: '宣稱征服戰爭', holy: '宗教聖戰', nocb: '侵略征服戰爭', civil: '封臣叛亂內戰' };
    const war = {
      id: `war_${this.nextWarId++}`,
      name: `${atk.name}—${def.name}${cbNames[cbType] || '戰爭'}`,
      cb: cbType,
      leaderA: attackerId,
      leaderD: defenderId,
      attackers,
      defenders,
      warGoal,
      warscore: 0,
      battleScore: 0,
      startYear: this.state.date.year,
      startMonths: this._currentTotalMonths(),
    };
    this.state.wars.push(war);
    atk.opinions[defenderId] = clamp((atk.opinions[defenderId] || 0) - 65, -100, 100);
    def.opinions[attackerId] = clamp((def.opinions[attackerId] || 0) - 80, -100, 100);

    this._log('war', `⚔ ${atk.name} 對 ${def.name} 發動「${cbNames[cbType]}」（目標：${this.state.provinces[warGoal]?.name}）！`);
    if (empJoined) {
      this._log('historic', `🦅 神聖羅馬皇帝 ${this.state.realms[hre.emperorId].name} 出兵保衛帝國成員 ${def.name}！`);
    }
    this._bumpRev('map', 'wars', 'panel');
    return { ok: true, war, data: { war } };
  }

  negotiatePeace(warId, proposerId, demandType, selectedProvIds = []) {
    const preview = this.getPeacePreview(warId, proposerId, demandType, selectedProvIds);
    if (!preview.ok) {
      return { ok: false, msg: preview.reasons[0] };
    }
    const wIdx = this.state.wars.findIndex(w => w.id === warId);
    const war = this.state.wars[wIdx];
    const isAttacker = war.attackers.includes(proposerId);

    // Junior Ally Separate Peace
    if (preview.isSeparatePeace) {
      const prop = this.state.realms[proposerId];
      const oppLeaderId = isAttacker ? war.leaderD : war.leaderA;
      const oppLeader = this.state.realms[oppLeaderId];
      const oppSide = isAttacker ? war.defenders : war.attackers;

      if (demandType === 'surrender') {
        const rep = Math.min(Math.max(25, Math.round(Math.max(0, prop.gold) * 0.35)), 120);
        prop.gold = Math.max(-150, prop.gold - rep);
        if (oppLeader) oppLeader.gold += rep;
        prop.prestige = Math.max(0, prop.prestige - 60);
        this._log('peace', `🏳 ${prop.name} 單獨向 ${oppLeader?.name || '敵方'} 投降退出戰爭並賠款 ${rep} 金。`);
      } else {
        this._log('peace', `🕊 ${prop.name} 與 ${oppLeader?.name || '敵方'} 簽署單獨白色和約，退出「${war.name}」。`);
      }

      // Remove proposer from war side
      war.attackers = war.attackers.filter(x => x !== proposerId);
      war.defenders = war.defenders.filter(x => x !== proposerId);

      // Clear occupations involving proposer
      for (const p of Object.values(this.state.provinces)) {
        if ((p.owner === proposerId && oppSide.includes(p.controller)) ||
            (oppSide.includes(p.owner) && p.controller === proposerId)) {
          p.controller = p.owner;
        }
        if (p.siege && p.siege.warId === war.id && p.siege.leadRealmId === proposerId) {
          this._reconcileProvinceSiege(p.id);
        }
      }

      // Remove proposer's armies from battles of this war
      this._removeRealmFromWarBattles(proposerId, war.id);

      // 60-month truce between proposer and opposing side
      const truceEnd = this._currentTotalMonths() + 60;
      for (const oid of oppSide) {
        if (this.state.realms[proposerId]) this.state.realms[proposerId].truces[oid] = truceEnd;
        if (this.state.realms[oid]) this.state.realms[oid].truces[proposerId] = truceEnd;
      }

      this._bumpRev('map', 'economy', 'wars', 'panel');
      return { ok: true, data: { separatePeace: true } };
    }

    // War Leader Full Peace
    const proposerLeaderId = isAttacker ? war.leaderA : war.leaderD;
    const oppLeaderId = isAttacker ? war.leaderD : war.leaderA;
    const proposer = this.state.realms[proposerLeaderId];
    const opponent = this.state.realms[oppLeaderId];

    if (demandType === 'enforce') {
      const toTake = preview.validProvs;
      for (const pid of toTake) {
        this._transferProvince(pid, proposerLeaderId);
        proposer.claims = proposer.claims.filter(c => c !== pid);
      }
      const rep = Math.min(Math.max(40, Math.round(Math.max(0, opponent.gold) * 0.45)), 220);
      opponent.gold = Math.max(-150, opponent.gold - rep);
      proposer.gold += rep;
      proposer.prestige += 90 + toTake.length * 40;
      const aeGainMult = Math.max(0.5, 1 + this.getLifestyleBonus(proposer, 'aeGainMod'));
      proposer.ae += Math.round(toTake.length * 9 * aeGainMult);
      if (proposerLeaderId === this.state.playerId) this.state.score.warsWon += 1;

      const takenNames = toTake.map(id => this.state.provinces[id].name).join('、');
      this._log('peace', `🕊 ${proposer.name} 贏得對 ${opponent.name} 的戰爭！${takenNames ? `割讓「${takenNames}」並` : ''}獲得賠款 ${rep} 金。`);
    } else if (demandType === 'white') {
      this._log('peace', `🕊 ${proposer.name} 與 ${opponent.name} 簽署白色和約，恢復戰前疆界。`);
    } else if (demandType === 'surrender') {
      const rep = Math.min(Math.max(30, Math.round(Math.max(0, proposer.gold) * 0.4)), 150);
      proposer.gold = Math.max(-150, proposer.gold - rep);
      opponent.gold += rep;
      proposer.prestige = Math.max(0, proposer.prestige - 90);
      if (proposerLeaderId === war.leaderD && this.state.provinces[war.warGoal]?.owner === war.leaderD) {
        this._transferProvince(war.warGoal, war.leaderA);
      }
      this._log('peace', `🏳 ${proposer.name} 向 ${opponent.name} 屈辱求和並賠款 ${rep} 金。`);
    }

    this._endWarCleanup(wIdx, true);
    this._checkRealmElimination(oppLeaderId);
    this._checkRealmElimination(proposerLeaderId);
    this._bumpRev('map', 'economy', 'wars', 'panel');
    return { ok: true };
  }

  _endWarCleanup(wIdx, setTruces = true) {
    const war = this.state.wars[wIdx];
    if (!war) return;
    for (const p of Object.values(this.state.provinces)) {
      if ((war.attackers.includes(p.owner) && war.defenders.includes(p.controller)) ||
          (war.defenders.includes(p.owner) && war.attackers.includes(p.controller))) {
        p.controller = p.owner;
      }
      if (p.siege && p.siege.warId === war.id) p.siege = null;
    }
    // End active battles belonging to this war
    for (let i = this.state.battles.length - 1; i >= 0; i--) {
      const bat = this.state.battles[i];
      if (bat.warId === war.id) {
        const allIds = [...(bat.armiesA || [bat.armyA]), ...(bat.armiesB || [bat.armyB])];
        for (const aid of allIds) {
          const a = this.state.armies.find(x => x.id === aid);
          if (a) a.inBattle = false;
        }
        this.state.battles.splice(i, 1);
      }
    }
    if (setTruces) {
      const truceEnd = this._currentTotalMonths() + 60;
      for (const a of war.attackers) {
        for (const d of war.defenders) {
          if (this.state.realms[a]) this.state.realms[a].truces[d] = truceEnd;
          if (this.state.realms[d]) this.state.realms[d].truces[a] = truceEnd;
        }
      }
    }
    this.state.wars.splice(wIdx, 1);
  }

  _removeRealmFromWarBattles(rid, warId) {
    for (let i = this.state.battles.length - 1; i >= 0; i--) {
      const bat = this.state.battles[i];
      if (bat.warId !== warId) continue;
      const removeFrom = (ids) => (ids || []).filter(aid => {
        const a = this.state.armies.find(x => x.id === aid);
        if (!a || a.realmId === rid) {
          if (a) a.inBattle = false;
          return false;
        }
        return true;
      });
      bat.armiesA = removeFrom(bat.armiesA || [bat.armyA]);
      bat.armiesB = removeFrom(bat.armiesB || [bat.armyB]);
      bat.armyA = bat.armiesA[0] || null;
      bat.armyB = bat.armiesB[0] || null;
      if (!bat.armiesA.length || !bat.armiesB.length) {
        for (const aid of [...bat.armiesA, ...bat.armiesB]) {
          const a = this.state.armies.find(x => x.id === aid);
          if (a) a.inBattle = false;
        }
        this.state.battles.splice(i, 1);
      }
    }
  }

  _transferProvince(provId, newOwnerId) {
    const p = this.state.provinces[provId];
    if (!p) return;
    p.owner = newOwnerId;
    p.controller = newOwnerId;
    p.siege = null;
    this._bumpRev('map', 'economy', 'panel');
  }

  _checkRealmElimination(rid) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return;
    const owned = this.getOwnedProvinces(rid);
    if (owned.length === 0) {
      r.alive = false;

      // Remove realm's armies & rebel armies targeting this realm, releasing battles
      const deadArmyIds = new Set(
        this.state.armies.filter(a => a.realmId === rid || a.rebelTargetRealm === rid).map(a => a.id)
      );
      this.state.armies = this.state.armies.filter(a => !deadArmyIds.has(a.id));
      for (let i = this.state.battles.length - 1; i >= 0; i--) {
        const bat = this.state.battles[i];
        bat.armiesA = (bat.armiesA || [bat.armyA]).filter(id => !deadArmyIds.has(id));
        bat.armiesB = (bat.armiesB || [bat.armyB]).filter(id => !deadArmyIds.has(id));
        bat.armyA = bat.armiesA[0] || null;
        bat.armyB = bat.armiesB[0] || null;
        if (!bat.armiesA.length || !bat.armiesB.length) {
          for (const aid of [...bat.armiesA, ...bat.armiesB]) {
            const a = this.state.armies.find(x => x.id === aid);
            if (a) a.inBattle = false;
          }
          this.state.battles.splice(i, 1);
        }
      }

      // Scrub dead realm's own diplomatic/scheme/hook lists
      r.allies = [];
      r.rivals = [];
      r.marriages = [];
      r.truces = {};
      r.schemes = [];
      r.hooks = [];

      // Scrub dead realm from all surviving realms
      for (const o of Object.values(this.state.realms)) {
        if (o.id === rid) continue;
        o.allies = o.allies.filter(x => x !== rid);
        o.rivals = o.rivals.filter(x => x !== rid);
        o.marriages = (o.marriages || []).filter(x => x !== rid);
        delete o.truces[rid];
        o.schemes = o.schemes.filter(s => !(s.type !== 'claim' && s.targetId === rid));
        o.hooks = (o.hooks || []).filter(h => h.targetIsVassal || h.targetId !== rid);
      }

      // Clean up civil wars & personal unions
      this.state.civilWars = (this.state.civilWars || []).filter(cw => cw.realmId !== rid);
      this.state.personalUnions = (this.state.personalUnions || []).filter(pu => pu.senior !== rid && pu.junior !== rid);

      // Clean up wars where eliminated realm was leader or participant
      for (let i = this.state.wars.length - 1; i >= 0; i--) {
        const w = this.state.wars[i];
        if (w.leaderA === rid || w.leaderD === rid) {
          this._endWarCleanup(i, false);
        } else if (w.attackers.includes(rid) || w.defenders.includes(rid)) {
          w.attackers = w.attackers.filter(x => x !== rid);
          w.defenders = w.defenders.filter(x => x !== rid);
          if (!w.attackers.length || !w.defenders.length) {
            this._endWarCleanup(i, false);
          }
        }
      }

      // Re-elect HRE Emperor if dead realm was Emperor
      if (this.state.hre) {
        this.state.hre.members = this.state.hre.members.filter(m => m !== rid);
        this.state.hre.electors = this.state.hre.electors.filter(e => e !== rid);
        if (this.state.hre.emperorId === rid) {
          this._electHreEmperor();
        }
      }

      this.state.score.realmsFallen += 1;
      this._log('historic', `💀 ${r.name}（${r.dynasty}）全境淪陷，王朝在歷史舞台上黯然謝幕！`);
      this._bumpRev('map', 'economy', 'wars', 'panel');
    } else if (this.state.provinces[r.capital]?.owner !== rid) {
      r.capital = owned[0].id;
      this._bumpRev('map', 'panel');
    }
  }

  arrangeMarriage(ridA, ridB) {
    const check = this.canArrangeMarriage(ridA, ridB);
    if (!check.ok) return { ok: false, msg: check.reasons[0] };
    const a = this.state.realms[ridA];
    const b = this.state.realms[ridB];
    a.allies.push(ridB);
    b.allies.push(ridA);
    if (!a.marriages.includes(ridB)) a.marriages.push(ridB);
    if (!b.marriages.includes(ridA)) b.marriages.push(ridA);
    a.opinions[ridB] = clamp((a.opinions[ridB] || 0) + 40, -100, 100);
    b.opinions[ridA] = clamp((b.opinions[ridA] || 0) + 40, -100, 100);
    a.prestige += 45;
    this._log('diplomacy', `💍 ${a.name} 與 ${b.name} 締結王室聯姻並正式結盟！`);
    this._bumpRev('map', 'panel');
    return { ok: true };
  }

  sendGift(ridA, targetId, isVassal = false) {
    const a = this.state.realms[ridA];
    if (!a || !a.alive) return { ok: false, msg: '無效國家' };
    if (a.bankrupt) return { ok: false, msg: '國庫破產中，無法賞賜金幣' };
    const cost = isVassal ? 45 : 65;
    if (a.gold < cost) return { ok: false, msg: `金幣不足（需要 ${cost}）` };
    if (isVassal) {
      const v = a.vassals.find(x => x.id === targetId);
      if (!v) return { ok: false, msg: '找不到封臣' };
      a.gold -= cost;
      v.opinion = clamp(v.opinion + 26, -100, 100);
      this._log('diplomacy', `🎁 向封臣「${v.name}」賞賜金幣，好感度大幅提升！`);
    } else {
      const b = this.state.realms[targetId];
      if (!b || !b.alive) return { ok: false, msg: '找不到目標國' };
      a.gold -= cost;
      b.opinions[ridA] = clamp((b.opinions[ridA] || 0) + 28, -100, 100);
      a.opinions[targetId] = clamp((a.opinions[targetId] || 0) + 15, -100, 100);
      this._log('diplomacy', `🎁 向 ${b.name} 致贈外交厚禮，雙邊關係改善。`);
    }
    this._bumpRev('economy', 'panel');
    return { ok: true };
  }

  _getTargetSchemeDefense(tr) {
    if (!tr) return { chancePen: 0, speedMult: 1.0 };
    const traitDef = this.getTraitBonus(tr, 'defenseScheme') + this.getLifestyleBonus(tr, 'defenseScheme');
    const spyDisrupt = tr.council?.spymaster === 'disrupt';
    const chancePen = Math.round(traitDef * 100) + (spyDisrupt ? 18 : 0);
    const speedMult = Math.max(0.35, (1 - traitDef * 0.5) * (spyDisrupt ? 0.70 : 1.0));
    return { chancePen, speedMult };
  }

  startScheme(rid, type, targetId) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    if (r.bankrupt) return { ok: false, msg: '國庫破產中，無法啟動計謀' };
    const maxSchemes = 2 + this.getLifestyleBonus(r, 'maxSchemes');
    if (r.schemes.length >= maxSchemes) {
      return { ok: false, msg: `同時最多進行 ${maxSchemes} 項宮廷陰謀／外交密策` };
    }
    if (r.schemes.some(s => s.type === type && s.targetId === targetId)) {
      return { ok: false, msg: '已對此目標展開相同計謀' };
    }
    const stats = this.getEffectiveStats(rid);
    const schemePowBonus = Math.round((this.getTraitBonus(r, 'schemePow') + this.getLifestyleBonus(r, 'schemePow')) * 100);
    let label = '';
    let baseChance = 55;
    let cost = 35;

    if (type === 'claim') {
      const p = this.state.provinces[targetId];
      if (!p || p.owner === rid) return { ok: false, msg: '必須指定外國行省' };
      if (r.claims.includes(targetId)) return { ok: false, msg: '已擁有此行省宣稱權' };
      const ownerRealm = this.state.realms[p.owner];
      const def = this._getTargetSchemeDefense(ownerRealm);
      label = `偽造「${p.name}」領地宣稱`;
      baseChance = 78 + (stats[0] + stats[3] - 20) * 1.5 + schemePowBonus - Math.round(def.chancePen * 0.5);
      cost = 40;
    } else if (type === 'murder') {
      const tr = this.state.realms[targetId];
      if (!tr || !tr.alive || targetId === rid) return { ok: false, msg: '無效暗殺目標' };
      const tStats = this.getEffectiveStats(targetId);
      const def = this._getTargetSchemeDefense(tr);
      label = `策劃暗殺 ${tr.name}「${tr.ruler}」`;
      baseChance = 42 + (stats[3] - tStats[3]) * 3.2 + (r.council.spymaster === 'scheme' ? 12 : 0) + schemePowBonus - def.chancePen;
      cost = 55;
    } else if (type === 'dissent') {
      const tr = this.state.realms[targetId];
      if (!tr || !tr.alive || targetId === rid) return { ok: false, msg: '無效目標' };
      const def = this._getTargetSchemeDefense(tr);
      label = `離間 ${tr.name} 封臣與同盟`;
      baseChance = 65 + (stats[3] - 10) * 2.5 + schemePowBonus - def.chancePen;
      cost = 40;
    } else if (type === 'sway') {
      const v = r.vassals.find(x => x.id === targetId);
      const tr = !v ? this.state.realms[targetId] : null;
      if (!v && (!tr || !tr.alive || targetId === rid)) return { ok: false, msg: '無效的拉攏對象' };
      label = v ? `外交安撫封臣「${v.name}」` : `外交拉攏 ${tr.name}`;
      baseChance = 72 + (stats[0] - 10) * 2.5 + (r.traits.includes('gregarious') ? 12 : 0) + (r.traits.includes('diplomat') ? 10 : 0);
      cost = 20;
    } else if (type === 'fabricate_hook') {
      const v = r.vassals.find(x => x.id === targetId);
      const tr = !v ? this.state.realms[targetId] : null;
      if (!v && (!tr || !tr.alive || targetId === rid)) return { ok: false, msg: '無效的羅織把柄對象' };
      const def = tr ? this._getTargetSchemeDefense(tr) : { chancePen: 0 };
      label = v ? `蒐集封臣「${v.name}」的把柄` : `羅織 ${tr.name} 宮廷把柄`;
      baseChance = 58 + (stats[3] - 10) * 2.8 + (r.council.spymaster === 'scheme' ? 12 : 0) + schemePowBonus - def.chancePen;
      cost = 45;
    } else {
      return { ok: false, msg: '未知計謀類型' };
    }

    if (r.gold < cost) return { ok: false, msg: `啟動計謀需花費 ${cost} 金幣` };
    r.gold -= cost;
    const scheme = {
      id: `sch_${this.nextSchemeId++}`,
      type,
      targetId,
      label,
      progress: 0,
      chance: clamp(Math.round(baseChance), 15, 95),
      bribes: 0,
    };
    r.schemes.push(scheme);
    if (rid === this.state.playerId) {
      this._log('intrigue', `🗡 啟動宮廷計謀：${label}（預計成功率 ${scheme.chance}%）。`);
    }
    this._bumpRev('economy', 'panel');
    return { ok: true, scheme, data: { scheme } };
  }

  bribeSchemeAgents(rid, schemeId) {
    const r = this.state.realms[rid];
    const s = r?.schemes.find(x => x.id === schemeId);
    if (!s) return { ok: false, msg: '找不到進行中的計謀' };
    if (s.bribes >= 3) return { ok: false, msg: '同謀收買已達上限' };
    if (r.bankrupt || r.gold < 45) return { ok: false, msg: '需要 45 金幣收買內應' };
    r.gold -= 45;
    s.bribes += 1;
    s.chance = clamp(s.chance + 15, 15, 95);
    s.progress = Math.min(99, s.progress + 18);
    this._bumpRev('economy', 'panel');
    return { ok: true };
  }

  cancelScheme(rid, schemeId) {
    const r = this.state.realms[rid];
    if (!r) return { ok: false, msg: '無效國家' };
    const before = r.schemes.length;
    r.schemes = r.schemes.filter(x => x.id !== schemeId);
    if (r.schemes.length === before) return { ok: false, msg: '找不到計謀' };
    this._bumpRev('panel');
    return { ok: true };
  }

  changeLaw(rid, kind, val) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    if (kind === 'crownAuth') {
      if (![1, 2, 3].includes(val)) return { ok: false, msg: '無效王權等級' };
      if (val === r.crownAuth) return { ok: false, msg: '王權已處於此等級' };
      if (val < r.crownAuth) {
        r.crownAuth = val;
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 10, -100, 100));
        this._bumpRev('economy', 'panel');
        return { ok: true };
      }
      const cost = val * 140;
      if (r.prestige < cost) return { ok: false, msg: `提升王權需消耗 ${cost} 威望` };
      r.prestige -= cost;
      r.crownAuth = val;
      r.vassals.forEach(v => v.opinion = clamp(v.opinion - 12, -100, 100));
      this._log('realm', `👑 頒布法令：王權等級提升至 Lv.${val}（稅收與徵兵增加，封臣頗有微詞）。`);
      this._bumpRev('economy', 'panel');
      return { ok: true };
    }
    if (kind === 'successionLaw') {
      if (!['partition', 'primogeniture', 'elective'].includes(val)) return { ok: false, msg: '無效繼承法' };
      if (val === r.successionLaw) return { ok: false, msg: '目前已採行此繼承法' };
      if (val === 'primogeniture') {
        if (r.crownAuth < 2) return { ok: false, msg: '推行「長子繼承制」需先將王權提升至中級 (Lv.2)' };
        if (r.prestige < 220) return { ok: false, msg: '推行「長子繼承制」需消耗 220 威望' };
        r.prestige -= 220;
        r.successionLaw = 'primogeniture';
        this._log('realm', `📜 正式確立「長子繼承制」，王朝領土不再因繼承而分裂！`);
        this._bumpRev('economy', 'panel');
        return { ok: true };
      }
      r.successionLaw = val;
      this._bumpRev('economy', 'panel');
      return { ok: true };
    }
    return { ok: false, msg: '無效法令' };
  }

  papalOrFaithAction(rid, action, targetId = null) {
    const r = this.state.realms[rid];
    if (!r || !r.alive) return { ok: false, msg: '無效國家' };
    const pMult = Math.max(0.5, 1 + this.getLifestyleBonus(r, 'pietyCostMod'));

    if (action === 'tithe') {
      const cost = Math.round(120 * pMult);
      if (r.piety < cost) return { ok: false, msg: `需要 ${cost} 虔誠祈求教廷／宗教補助金` };
      r.piety -= cost;
      r.gold += 140;
      this._log('religion', `✠ 憑藉虔誠聲望獲得宗教財政撥款 +140 金幣。`);
      this._bumpRev('economy', 'panel');
      return { ok: true };
    }
    if (action === 'pilgrimage') {
      if (r.bankrupt || r.gold < 70) return { ok: false, msg: '朝聖需要 70 金幣' };
      r.gold -= 70;
      r.piety += 130;
      r.stress = Math.max(0, r.stress - 25);
      this._log('religion', `✠ 完成神聖朝聖之旅：虔誠 +130，壓力 -25。`);
      this._bumpRev('economy', 'panel');
      return { ok: true };
    }
    if (action === 'feast') {
      if (r.bankrupt || r.gold < 65) return { ok: false, msg: '舉辦皇家盛宴需要 65 金幣' };
      r.gold -= 65;
      r.stress = Math.max(0, r.stress - 30);
      r.prestige += 45;
      r.vassals.forEach(v => v.opinion = clamp(v.opinion + 14, -100, 100));
      this._log('realm', `🍷 舉辦宮廷盛宴款待諸侯：所有封臣好感 +14，壓力 -30。`);
      this._bumpRev('economy', 'panel');
      return { ok: true };
    }

    // Catholic Papal Actions
    if (r.religion !== 'catholic') {
      return { ok: false, msg: '此教廷決議僅適用於天主教國家' };
    }
    const pap = this.state.realms.PAP;
    const papOp = rid === 'PAP' ? 100 : (pap?.opinions[rid] || 0);

    if (action === 'excommunicate') {
      const cost = Math.round((rid === 'PAP' ? 50 : 150) * pMult);
      const tr = this.state.realms[targetId];
      if (!tr || !tr.alive || targetId === 'PAP' || targetId === rid || tr.religion !== 'catholic') {
        return { ok: false, msg: '必須指定一名存續中的天主教外國君主' };
      }
      if (tr.excommunicated) return { ok: false, msg: '該君主已遭教廷絕罰' };
      if (rid !== 'PAP' && papOp < 25) return { ok: false, msg: `需教宗國好感至少 25（目前 ${Math.round(papOp)}）` };
      if (r.piety < cost) return { ok: false, msg: `絕罰需要 ${cost} 虔誠` };
      r.piety -= cost;
      tr.excommunicated = true;
      tr.prestige = Math.max(0, tr.prestige - 100);
      tr.vassals.forEach(v => v.opinion = clamp(v.opinion - 20, -100, 100));
      for (const o of Object.values(this.state.realms)) {
        if (o.alive && o.religion === 'catholic' && o.id !== targetId) {
          o.opinions[targetId] = clamp((o.opinions[targetId] || 0) - 25, -100, 100);
        }
      }
      this._log('historic', `✠ 羅馬教廷對 ${tr.name}「${tr.ruler}」頒布絕罰敕令！天主教諸國可對其發動聖戰！`);
      this._bumpRev('panel');
      return { ok: true, data: { targetId } };
    }

    if (action === 'callCrusade') {
      const cost = Math.round((rid === 'PAP' ? 100 : 200) * pMult);
      if (this.state.date.year < (this.state.crusadeCooldownYear || 0)) {
        return { ok: false, msg: `十字軍冷卻中，需至 ${this.state.crusadeCooldownYear} 年後方可再次號召` };
      }
      if (r.piety < cost) return { ok: false, msg: `號召十字軍需要 ${cost} 虔誠` };
      let target = targetId && this.state.realms[targetId]?.alive && this.state.realms[targetId].religion !== 'catholic'
        ? targetId
        : (this.state.realms.TUR?.alive ? 'TUR' : Object.values(this.state.realms).find(x => x.alive && x.religion === 'sunni')?.id);
      if (!target) return { ok: false, msg: '找不到可發動十字軍的異教目標' };
      r.piety -= cost;
      r.prestige += 100;
      this._grantTempLevies(rid, 800);
      this.state.crusadeCooldownYear = this.state.date.year + 10;
      if (!this.isAtWarWith(rid, target) && !this.hasTruce(rid, target)) {
        const origPiety = r.piety;
        r.piety = Math.max(r.piety, 100); // Crusade already paid its piety cost
        this.declareWar(rid, target, 'holy');
        r.piety = origPiety;
      }
      this._log('historic', `✠ ${r.name} 號召神聖十字軍東征 ${this.state.realms[target].name}！獲得 800 臨時十字軍義勇兵！`);
      this._bumpRev('economy', 'wars', 'panel');
      return { ok: true, data: { targetId: target } };
    }

    if (action === 'papalClaim') {
      const cost = Math.round((rid === 'PAP' ? 80 : 160) * pMult);
      const p = this.state.provinces[targetId];
      if (!p || p.owner === rid) return { ok: false, msg: '必須指定外國行省' };
      if (r.claims.includes(targetId)) return { ok: false, msg: '已擁有此行省宣稱權' };
      if (r.piety < cost) return { ok: false, msg: `申請教廷宣稱需要 ${cost} 虔誠` };
      r.piety -= cost;
      r.claims.push(targetId);
      this._log('religion', `✠ 教廷頒布敕書，承認 ${r.name} 對「${p.name}」的合法宣稱權！`);
      this._bumpRev('panel');
      return { ok: true, data: { provId: targetId } };
    }

    if (action === 'papalGold') {
      const cost = Math.round(100 * pMult);
      if (rid !== 'PAP' && papOp < 10) return { ok: false, msg: `需教宗國好感至少 10（目前 ${Math.round(papOp)}）` };
      if (r.piety < cost) return { ok: false, msg: `申請教廷黃金撥款需要 ${cost} 虔誠` };
      r.piety -= cost;
      const gain = 160 + Math.max(0, Math.round(papOp * 0.5));
      r.gold += gain;
      this._log('religion', `✠ 羅馬教廷核發特別財政撥款 +${gain} 金幣！`);
      this._bumpRev('economy', 'panel');
      return { ok: true, data: { goldGain: gain } };
    }

    return { ok: false, msg: '無效決議' };
  }

  // --- Serializable Event System (Zero Closures in state.pendingEvent) ---

  _openEventFromDef(ev, r, params = {}) {
    const capName = this.state.provinces[r.capital]?.name || r.capital;
    const text = ev.text
      .replace(/\{HEIR\}/g, r.heir || '王儲')
      .replace(/\{RULER\}/g, r.ruler || '君主')
      .replace(/\{REALM\}/g, r.name || '')
      .replace(/\{CAPITAL\}/g, capName);

    const choices = ev.choices
      .filter(c => !c.reqTrait || r.traits.includes(c.reqTrait))
      .map((c, idx) => ({
        label: c.label,
        effectText: c.effectText,
        ...(c.reqTrait ? { reqTrait: c.reqTrait } : {}),
        actionKey: c.actionKey || `c${idx}`,
      }));

    this.state.pendingEvent = {
      id: ev.id,
      title: ev.title,
      category: ev.category,
      text,
      params: JSON.parse(JSON.stringify(params || {})),
      choices,
    };
    if (ev.once) this.state.firedEvents[ev.id] = true;
    this.state.lastEventId = ev.id;
    this.state.paused = true;
    this._bumpRev('panel');
  }

  resolveEventChoice(choiceIdx) {
    const ev = this.state.pendingEvent;
    if (!ev) return { ok: false, msg: '無待處理事件' };
    const chosen = ev.choices[choiceIdx];
    if (!chosen) return { ok: false, msg: '無效的事件選項' };
    const r = this.state.realms[this.state.playerId];
    const params = ev.params || {};
    const actionKey = chosen.actionKey || `c${choiceIdx}`;

    if (ev.id === 'vassal_ultimatum') {
      if (actionKey === 'compromise') {
        r.crownAuth = Math.max(1, r.crownAuth - 1);
        r.gold -= 120;
        r.prestige = Math.max(0, r.prestige - 80);
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 32, -100, 100));
        this._log('realm', `📜 你向不滿封臣讓步，降低王權並支付 120 金幣暫時平息派系危機。`);
      } else if (actionKey === 'crush') {
        this._spawnCivilWar(r, params.vassalId);
      }
    } else if (ev.id === 'civil_war_end') {
      if (actionKey === 'execute_rebels') {
        r.gold += 120;
        r.dread = Math.min(140, r.dread + 25);
        r.prestige += 80;
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 15, -100, 100));
        this._log('historic', `⚔ 叛軍首領「${params.leaderName || '叛臣'}」遭斬首示眾，沒收封地充公 +120 金！`);
      } else if (actionKey === 'force_contract') {
        if (params.vassalId) {
          this.setVassalContract(r.id, params.vassalId, 'high', 'normal', true);
        }
        r.prestige += 50;
        r.dread = Math.min(140, r.dread + 10);
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 20, -100, 100));
        this._log('historic', `📜 你饒恕叛軍並強制提高其封建稅賦，王國重歸秩序。`);
      } else if (actionKey === 'accept_defeat') {
        r.crownAuth = Math.max(1, r.crownAuth - 1);
        r.gold -= 120;
        r.prestige = Math.max(0, r.prestige - 100);
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 25, -100, 100));
        this._log('historic', `🏳 叛軍攻入都城，你被迫降低王權並接受貴族憲章。`);
      }
    } else {
      const def = EVENTS_BY_ID[ev.id];
      const defChoice = def?.choices?.find(c => c.actionKey === actionKey) || def?.choices?.[choiceIdx];
      if (defChoice?.fn) {
        defChoice.fn(this.state, r, this._eventApi(), params);
      }
    }

    this.state.pendingEvent = null;
    this.state.paused = false;
    this._bumpRev('map', 'economy', 'wars', 'panel');
    return { ok: true };
  }

  _eventApi() {
    return {
      getNeighborForeignProvinces: (rid) => this.getNeighborForeignProvinces(rid),
      boostCapitalDev: (rid, delta) => {
        const r = this.state.realms[rid];
        const p = r && this.state.provinces[r.capital];
        if (p) p.dev = Math.max(3, p.dev + delta);
      },
      upgradeCapitalCastle: (rid) => {
        const r = this.state.realms[rid];
        const p = r && this.state.provinces[r.capital];
        if (p && p.buildings.castle < 4) p.buildings.castle += 1;
      },
      grantClaim: (rid, provId) => {
        const r = this.state.realms[rid];
        const p = this.state.provinces[provId];
        if (r && p && p.owner !== rid && !r.claims.includes(provId)) {
          r.claims.push(provId);
          if (rid === this.state.playerId) {
            this._log('diplomacy', `📜 獲得了「${p.name}」的合法宣稱權！`);
          }
        }
      },
      grantRandomNeighborClaim: (rid) => {
        const r = this.state.realms[rid];
        const cands = this.getNeighborForeignProvinces(rid).filter(pid => !r.claims.includes(pid));
        if (cands.length) {
          const pid = pick(cands);
          r.claims.push(pid);
          if (rid === this.state.playerId) {
            this._log('diplomacy', `📜 獲得了「${this.state.provinces[pid].name}」的合法宣稱權！`);
          }
        }
      },
      grantTempLevies: (rid, amount) => {
        this._grantTempLevies(rid, amount);
      },
      addFlag: (k) => {
        this.state.eventFlags[k] = true;
      },
      hasFlag: (k) => Boolean(this.state.eventFlags[k]),
      modifyOpinion: (ridA, ridB, delta) => {
        const a = this.state.realms[ridA];
        if (a && this.state.realms[ridB]) {
          a.opinions[ridB] = clamp((a.opinions[ridB] || 0) + delta, -100, 100);
        }
      },
      addHook: (rid, targetId, type = 'weak', isVassal = false) => {
        this._addHook(rid, targetId, type, isVassal);
      },
      addHreAuthority: (delta) => {
        if (this.state.hre) {
          this.state.hre.authority = clamp(Number((this.state.hre.authority + delta).toFixed(2)), 0, 100);
        }
      },
      createPersonalUnion: (senior, junior) => {
        if (!this.state.realms[senior]?.alive || !this.state.realms[junior]?.alive) return;
        if (this._arePUPartners(senior, junior)) return;
        this.state.personalUnions.push({ senior, junior, since: this.state.date.year, stability: 75 });
        if (!this.state.realms[senior].allies.includes(junior)) this.state.realms[senior].allies.push(junior);
        if (!this.state.realms[junior].allies.includes(senior)) this.state.realms[junior].allies.push(senior);
        this._log('historic', `👑 ${this.state.realms[senior].name} 與 ${this.state.realms[junior].name} 締結共主聯邦！`);
      },
      log: (type, text) => this._log(type, text),
    };
  }

  _addHook(rid, targetId, type = 'weak', isVassal = false) {
    const r = this.state.realms[rid];
    if (!r) return;
    if (!r.hooks) r.hooks = [];
    const targetName = isVassal
      ? (r.vassals.find(v => v.id === targetId)?.name || targetId)
      : (this.state.realms[targetId]?.name || targetId);
    const existing = r.hooks.find(h => h.targetId === targetId);
    if (existing) {
      if (type === 'strong') existing.type = 'strong';
      existing.expiresYear = this.state.date.year + 10;
      return existing;
    }
    const hook = {
      id: `hk_${this.nextHookId++}`,
      targetId,
      targetName,
      targetIsVassal: Boolean(isVassal),
      type,
      expiresYear: this.state.date.year + 10,
    };
    r.hooks.push(hook);
    return hook;
  }

  // --- Map-Based Civil War System ---

  _spawnCivilWar(r, vassalId = null) {
    if (!r || !r.alive) return null;
    if ((this.state.civilWars || []).some(cw => cw.realmId === r.id)) return null;
    const owned = this.getOwnedProvinces(r.id);
    if (!owned.length) return null;

    const v = r.vassals.find(x => x.id === vassalId) || r.vassals[0] || { id: `${r.id}_reb`, name: '叛亂貴族' };
    const nonCap = owned.find(p => p.id !== r.capital);
    const spawnProv = nonCap || owned[0];
    const cwId = `cw_${this.nextWarId++}`;
    const rebelTag = `REB_${r.id}`;

    const levies = clamp(Math.round(this.getMaxLevies(r.id) * 0.45), 450, 4200);
    const maaMen = Math.min(900, Math.round(this.getTotalMaaMen(r.id) * 0.3));
    const army = {
      id: `army_${this.nextArmyId++}`,
      realmId: rebelTag,
      isRebel: true,
      rebelTargetRealm: r.id,
      civilWarId: cwId,
      name: `${v.name}叛軍`,
      provinceId: spawnProv.id,
      levies,
      maaMen,
      maaSnap: { knights: 1, archers: 1, pikemen: 1, bombards: 0 },
      morale: 100,
      path: [],
      moveProgress: 0,
      inBattle: false,
      crossedSea: false,
      retreatLock: 0,
      defeats: 0,
      sufferingAttrition: false,
    };
    this.state.armies.push(army);

    const cw = {
      id: cwId,
      realmId: r.id,
      vassalId: v.id,
      leaderName: v.name,
      rebelArmyId: army.id,
      startYear: this.state.date.year,
      rebelOccupied: [],
    };
    this.state.civilWars.push(cw);
    this._log('war', `🔥 內戰爆發！「${v.name}」在「${spawnProv.name}」舉旗叛亂，集結了 ${(levies + maaMen).toLocaleString()} 名叛軍！`);
    this._bumpRev('map', 'wars', 'panel');
    return cw;
  }

  _resolveCivilWar(cw, outcome) {
    if (!cw) return;
    const r = this.state.realms[cw.realmId];
    const rebelTag = `REB_${cw.realmId}`;

    // Remove rebel armies & restore rebel-occupied provinces
    this.state.armies = this.state.armies.filter(a => a.civilWarId !== cw.id && a.realmId !== rebelTag);
    for (const p of Object.values(this.state.provinces)) {
      if (p.controller === rebelTag) p.controller = p.owner;
      if (p.siege && p.siege.warId === cw.id) p.siege = null;
    }
    this.state.civilWars = (this.state.civilWars || []).filter(x => x.id !== cw.id);

    if (r && r.alive) {
      if (r.id === this.state.playerId && !this.state.pendingEvent) {
        const won = outcome === 'loyalist_win';
        this.state.paused = true;
        this.state.pendingEvent = {
          id: 'civil_war_end',
          title: won ? '平定封臣內戰：王權凱旋！' : '叛軍攻克都城：被迫簽署貴族憲章',
          category: '內政危機',
          text: won
            ? `王師徹底擊潰了「${cw.leaderName}」的叛亂軍團！全國諸侯屏息以待，等待你對叛逆者降下裁決。`
            : `「${cw.leaderName}」的叛軍攻陷了首都，你已無力再戰，被迫面對貴族們提出的限權條件。`,
          params: { outcome, leaderName: cw.leaderName, vassalId: cw.vassalId },
          choices: won
            ? [
                { actionKey: 'execute_rebels', label: '斬首叛首並抄家充公！', effectText: '金幣 +120，恐怖值 +25，威望 +80，全封臣好感 +15' },
                { actionKey: 'force_contract', label: '饒其一命但強制課以重稅契約', effectText: '叛臣稅率改為「重」（無好感懲罰），威望 +50，全封臣好感 +20' },
              ]
            : [
                { actionKey: 'accept_defeat', label: '屈辱簽署貴族憲章以保王位', effectText: '王權 -1，金幣 -120，威望 -100，全封臣好感 +25' },
              ],
        };
      } else {
        if (outcome === 'loyalist_win') {
          r.prestige += 60;
          r.dread = Math.min(140, r.dread + 15);
          r.vassals.forEach(v => v.opinion = clamp(v.opinion + 18, -100, 100));
        } else {
          r.crownAuth = Math.max(1, r.crownAuth - 1);
          r.vassals.forEach(v => v.opinion = clamp(v.opinion + 25, -100, 100));
        }
      }
    }
    this._bumpRev('map', 'economy', 'wars', 'panel');
  }

  // --- Simulation Tick (1 Day) ---

  tickDay() {
    if (!this.state || this.state.paused || this.state.pendingEvent) return;

    this.state.dayCount += 1;
    const d = this.state.date;
    d.day += 1;
    let isNewMonth = false;
    let isNewYear = false;
    if (d.day > MONTH_DAYS[d.month - 1]) {
      d.day = 1;
      d.month += 1;
      isNewMonth = true;
      if (d.month > 12) {
        d.month = 1;
        d.year += 1;
        isNewYear = true;
      }
    }

    this._tickArmies();
    this._tickBattles();
    this._tickSieges();
    this._tickWarscores();

    if (isNewMonth) {
      this._tickMonthly();
    }
    if (isNewYear) {
      this._tickYearly();
    }

    this.state.eventCooldown -= 1;
    if (this.state.eventCooldown <= 0) {
      this._maybeFirePlayerEvent();
      this.state.eventCooldown = randInt(75, 130);
    }
  }

  _areArmiesHostile(a, b) {
    if (!a || !b) return false;
    if (a.isRebel && b.realmId === a.rebelTargetRealm) return true;
    if (b.isRebel && a.realmId === b.rebelTargetRealm) return true;
    if (a.isRebel || b.isRebel) return false;
    return this.isAtWarWith(a.realmId, b.realmId);
  }

  _areArmiesAlliedForBattle(army, sideRealms, war) {
    if (sideRealms.includes(army.realmId)) return true;
    if (army.isRebel) return false;
    if (war) {
      const sideInA = sideRealms.some(id => war.attackers.includes(id));
      const sideInD = sideRealms.some(id => war.defenders.includes(id));
      if (sideInA && war.attackers.includes(army.realmId)) return true;
      if (sideInD && war.defenders.includes(army.realmId)) return true;
    }
    return false;
  }

  _tickArmies() {
    let anyMoved = false;
    let battleStarted = false;

    for (const army of this.state.armies) {
      if (army.retreatLock > 0) army.retreatLock -= 1;
      if (army.inBattle) continue;
      const curProv = this.state.provinces[army.provinceId];
      if (!curProv) continue;

      const maxMorale = army.isRebel ? 100 : this._getMaxMorale(army.realmId);
      if (army.morale < maxMorale) {
        army.morale = Math.min(maxMorale, army.morale + 1.8);
      }

      if (army.path && army.path.length > 0) {
        const nextId = army.path[0];
        const nextProv = this.state.provinces[nextId];
        if (!nextProv) {
          army.path = [];
          continue;
        }
        const isSea = curProv.seaNeighbors.includes(nextId);
        const speed = this._getHopSpeed(army, curProv, nextProv);
        army.moveProgress += speed;
        anyMoved = true;
        if (army.moveProgress >= 1.0) {
          const prevId = army.provinceId;
          army.provinceId = nextId;
          army.path.shift();
          army.moveProgress = 0;
          army.crossedSea = isSea;
          this._reconcileProvinceSiege(prevId);
        }
      }
    }

    // 1. Multi-army battle joining: attach non-battle armies in same province as an active battle
    for (const army of this.state.armies) {
      if (army.inBattle || army.retreatLock > 0 || (army.levies + army.maaMen) <= 0) continue;
      const bat = this.state.battles.find(b => b.provinceId === army.provinceId);
      if (!bat) continue;
      const war = this.state.wars.find(w => w.id === bat.warId);
      const listA = (bat.armiesA || [bat.armyA]).map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);
      const listB = (bat.armiesB || [bat.armyB]).map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);
      if (!listA.length || !listB.length) continue;

      const realmsA = listA.map(x => x.realmId);
      const realmsB = listB.map(x => x.realmId);
      const hostileToA = listA.some(x => this._areArmiesHostile(army, x));
      const hostileToB = listB.some(x => this._areArmiesHostile(army, x));

      if (!hostileToA && (hostileToB || this._areArmiesAlliedForBattle(army, realmsA, war))) {
        bat.armiesA.push(army.id);
        if (!bat.realmsA.includes(army.realmId)) bat.realmsA.push(army.realmId);
        bat.startMenA += army.levies + army.maaMen;
        army.inBattle = true;
        army.path = [];
        battleStarted = true;
      } else if (!hostileToB && (hostileToA || this._areArmiesAlliedForBattle(army, realmsB, war))) {
        bat.armiesB.push(army.id);
        if (!bat.realmsB.includes(army.realmId)) bat.realmsB.push(army.realmId);
        bat.startMenB += army.levies + army.maaMen;
        army.inBattle = true;
        army.path = [];
        battleStarted = true;
      }
    }

    // 2. Detect new battles between hostile armies sharing a province
    for (let i = 0; i < this.state.armies.length; i++) {
      const a = this.state.armies[i];
      if (a.inBattle || a.retreatLock > 0 || (a.levies + a.maaMen) <= 0) continue;
      for (let j = i + 1; j < this.state.armies.length; j++) {
        const b = this.state.armies[j];
        if (b.inBattle || b.retreatLock > 0 || (b.levies + b.maaMen) <= 0) continue;
        if (a.provinceId === b.provinceId && this._areArmiesHostile(a, b)) {
          const war = (!a.isRebel && !b.isRebel) ? this.getWarBetween(a.realmId, b.realmId) : null;
          const cwId = a.civilWarId || b.civilWarId || null;
          a.inBattle = true;
          b.inBattle = true;
          a.path = [];
          b.path = [];

          const armiesA = [a.id];
          const armiesB = [b.id];
          const realmsA = [a.realmId];
          const realmsB = [b.realmId];
          let startMenA = a.levies + a.maaMen;
          let startMenB = b.levies + b.maaMen;

          // Sweep any other non-battle armies in the same province into the new battle
          for (const c of this.state.armies) {
            if (c.inBattle || c.retreatLock > 0 || c.provinceId !== a.provinceId || (c.levies + c.maaMen) <= 0) continue;
            if (!this._areArmiesHostile(c, a) && (this._areArmiesHostile(c, b) || this._areArmiesAlliedForBattle(c, realmsA, war))) {
              armiesA.push(c.id);
              if (!realmsA.includes(c.realmId)) realmsA.push(c.realmId);
              startMenA += c.levies + c.maaMen;
              c.inBattle = true;
              c.path = [];
            } else if (!this._areArmiesHostile(c, b) && (this._areArmiesHostile(c, a) || this._areArmiesAlliedForBattle(c, realmsB, war))) {
              armiesB.push(c.id);
              if (!realmsB.includes(c.realmId)) realmsB.push(c.realmId);
              startMenB += c.levies + c.maaMen;
              c.inBattle = true;
              c.path = [];
            }
          }

          this.state.battles.push({
            id: `bat_${this.nextBattleId++}`,
            provinceId: a.provinceId,
            warId: war?.id || cwId,
            civilWarId: cwId,
            armyA: a.id,
            armyB: b.id,
            armiesA,
            armiesB,
            realmsA,
            realmsB,
            days: 0,
            startMenA,
            startMenB,
            seaCrossingA: Boolean(a.crossedSea),
            seaCrossingB: Boolean(b.crossedSea),
          });
          battleStarted = true;

          if (realmsA.includes(this.state.playerId) || realmsB.includes(this.state.playerId)) {
            const p = this.state.provinces[a.provinceId];
            const nameA = this.state.realms[a.realmId]?.name || a.name;
            const nameB = this.state.realms[b.realmId]?.name || b.name;
            this._log('battle', `⚔ 「${p.name}」爆發野戰！${nameA} 與 ${nameB} 激戰中！`);
          }
          break;
        }
      }
    }

    if (anyMoved) this._bumpRev('map');
    if (battleStarted) this._bumpRev('map', 'wars', 'panel');
  }

  _aggregateMaaSnap(list) {
    const snap = { knights: 0, archers: 0, pikemen: 0, bombards: 0 };
    for (const a of list) {
      if (!a.maaSnap) continue;
      for (const k of Object.keys(snap)) {
        snap[k] += (a.maaSnap[k] || 0);
      }
    }
    return snap;
  }

  _calcCounterMods(mySnap, enemySnap) {
    // Rock-Paper-Scissors: pikemen > knights > archers > pikemen
    const COUNTER_BY = { knights: 'pikemen', archers: 'knights', pikemen: 'archers' };
    const COUNTERS = { pikemen: 'knights', knights: 'archers', archers: 'pikemen' };
    const mult = { knights: 1.0, archers: 1.0, pikemen: 1.0, bombards: 1.0 };
    const summary = [];
    for (const u of ['knights', 'archers', 'pikemen']) {
      const myCnt = mySnap[u] || 0;
      const enemyCounterCnt = enemySnap[COUNTER_BY[u]] || 0;
      const enemyVictimCnt = enemySnap[COUNTERS[u]] || 0;
      const penalty = (myCnt > 0 && enemyCounterCnt > 0) ? clamp((enemyCounterCnt / myCnt) * 0.22, 0, 0.35) : 0;
      const bonus = (myCnt > 0 && enemyVictimCnt > 0) ? clamp((enemyVictimCnt / myCnt) * 0.18, 0, 0.25) : 0;
      mult[u] = Number((1 + bonus - penalty).toFixed(3));
      if (bonus > 0) {
        summary.push({ unit: u, counters: COUNTERS[u], bonusPct: Math.round(bonus * 100) });
      }
    }
    return { mult, summary };
  }

  _isSideDefendingProvince(sideRealms, prov, war) {
    if (!prov) return false;
    if (sideRealms.includes(prov.controller)) return true;
    if (war) {
      const ctrlInA = war.attackers.includes(prov.controller);
      const ctrlInD = war.defenders.includes(prov.controller);
      if (ctrlInA && sideRealms.some(id => war.attackers.includes(id))) return true;
      if (ctrlInD && sideRealms.some(id => war.defenders.includes(id))) return true;
    }
    return false;
  }

  _resolveBattleDefenders(listA, listB, prov, war) {
    const realmsA = listA.map(a => a.realmId);
    const realmsB = listB.map(a => a.realmId);
    const sideADefending = this._isSideDefendingProvince(realmsA, prov, war);
    const sideBDefending = !sideADefending && this._isSideDefendingProvince(realmsB, prov, war);
    return { sideADefending, sideBDefending };
  }

  _calcArmyCombatPower(army, prov, isDefender, isHolyWar, counterMult = null) {
    const r = this.state.realms[army.realmId];
    const stats = r ? this.getEffectiveStats(army.realmId) : [11, 13, 10, 11, 10];
    const terrain = TERRAIN_INFO[prov?.terrain] || TERRAIN_INFO.plains;
    let power = army.levies * 1.0;
    const maa = army.maaSnap || {};
    const totalSnapMen = Math.max(1, this._getSnapMaaMen(maa));
    const maaRatio = army.maaMen / totalSnapMen;
    for (const [k, cnt] of Object.entries(maa)) {
      const def = MAA_TYPES[k];
      if (!def || cnt <= 0) continue;
      let uPow = def.men * maaRatio * cnt * def.power;
      if (k === 'knights') uPow *= (1 + terrain.cavBonus);
      if (k === 'pikemen' && prov?.terrain === 'mountains') uPow *= 1.2;
      if (k === 'archers' && (prov?.terrain === 'hills' || prov?.terrain === 'forest')) uPow *= 1.18;
      if (counterMult && counterMult[k]) uPow *= counterMult[k];
      power += uPow;
    }

    const milMult = 1 + (stats[1] - 10) * 0.032
      + (r?.council?.marshal === 'discipline' ? 0.14 : 0)
      + (r?.traits?.includes('strategist') ? 0.15 : 0)
      + (isHolyWar && r?.traits?.includes('zealous') ? 0.15 : 0)
      + (r ? this.getLifestyleBonus(r, 'combatMod') : 0)
      - (r?.bankrupt ? 0.20 : 0);
    const terrainMult = isDefender ? (1 + (terrain.defBonus || 0)) : (army.crossedSea ? 0.85 : 1.0);
    const moraleMult = 0.55 + (clamp(army.morale, 0, 130) / 100) * 0.45;
    return Math.max(50, power * Math.max(0.45, milMult) * terrainMult * moraleMult);
  }

  _retreatArmy(army, battleProvId) {
    const curProv = this.state.provinces[battleProvId];
    const r = this.state.realms[army.realmId];
    if (!curProv) return;

    const safeNeighbors = [];
    for (const nid of curProv.neighbors) {
      const np = this.state.provinces[nid];
      if (!np) continue;
      const hasHostile = this.state.armies.some(other =>
        other.id !== army.id && other.provinceId === nid && (other.levies + other.maaMen) > 0 && this._areArmiesHostile(army, other)
      );
      if (hasHostile) continue;
      const isSea = curProv.seaNeighbors.includes(nid);
      let tier = 4;
      if (army.isRebel) {
        tier = np.owner === army.rebelTargetRealm ? 1 : 3;
      } else if (np.owner === army.realmId && np.controller === army.realmId) {
        tier = 1;
      } else if (r && r.allies.includes(np.controller)) {
        tier = 2;
      } else if (!this.isAtWarWith(army.realmId, np.controller)) {
        tier = 3;
      }
      safeNeighbors.push({ id: nid, tier, isSea });
    }

    safeNeighbors.sort((x, y) => (x.tier - y.tier) || ((x.isSea ? 1 : 0) - (y.isSea ? 1 : 0)));

    if (safeNeighbors.length > 0) {
      army.provinceId = safeNeighbors[0].id;
      army.morale = 30;
      army.path = [];
      army.moveProgress = 0;
      army.crossedSea = false;
      army.retreatLock = 5;
      return;
    }

    // Surrounded: encirclement casualties & shatter-disband (never teleport across Europe)
    this._applyCasualties(army, Math.round((army.levies + army.maaMen) * 0.35));
    const idx = this.state.armies.indexOf(army);
    if (r && (army.levies + army.maaMen) >= 80) {
      r.manpowerPool = Math.min(this.getMaxLevies(r.id), r.manpowerPool + Math.round(army.levies * 0.5));
    }
    if (idx >= 0) this.state.armies.splice(idx, 1);
  }

  _tickBattles() {
    let anyBattleChanged = false;
    for (let i = this.state.battles.length - 1; i >= 0; i--) {
      const bat = this.state.battles[i];
      const idsA = bat.armiesA || [bat.armyA];
      const idsB = bat.armiesB || [bat.armyB];
      const listA = idsA.map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);
      const listB = idsB.map(id => this.state.armies.find(x => x.id === id)).filter(Boolean);

      if (!listA.length || !listB.length) {
        for (const a of [...listA, ...listB]) a.inBattle = false;
        this.state.battles.splice(i, 1);
        anyBattleChanged = true;
        continue;
      }

      const prov = this.state.provinces[bat.provinceId];
      const war = this.state.wars.find(w => w.id === bat.warId);
      const isHoly = war?.cb === 'holy';

      const { sideADefending, sideBDefending } = this._resolveBattleDefenders(listA, listB, prov, war);
      const snapA = this._aggregateMaaSnap(listA);
      const snapB = this._aggregateMaaSnap(listB);
      const counterA = this._calcCounterMods(snapA, snapB);
      const counterB = this._calcCounterMods(snapB, snapA);

      const powA = listA.reduce((s, a) => s + this._calcArmyCombatPower(a, prov, sideADefending, isHoly, counterA.mult), 0) * rand(0.9, 1.1);
      const powB = listB.reduce((s, a) => s + this._calcArmyCombatPower(a, prov, sideBDefending, isHoly, counterB.mult), 0) * rand(0.9, 1.1);

      const totalLossB = Math.max(12, Math.round(powA * 0.038));
      const totalLossA = Math.max(12, Math.round(powB * 0.038));

      const hasImpalerA = listA.some(a => this.state.realms[a.realmId]?.traits?.includes('impaler'));
      const hasImpalerB = listB.some(a => this.state.realms[a.realmId]?.traits?.includes('impaler'));

      const applySideDamage = (list, totalLoss, enemyImpaler) => {
        const sideMen = Math.max(1, list.reduce((s, a) => s + a.levies + a.maaMen, 0));
        for (const a of list) {
          const share = (a.levies + a.maaMen) / sideMen;
          const loss = Math.max(1, Math.round(totalLoss * share));
          this._applyCasualties(a, loss);
          const r = this.state.realms[a.realmId];
          const moraleRes = Math.max(0.7, 1 + (r ? this.getTraitBonus(r, 'morale') + this.getLifestyleBonus(r, 'morale') : 0));
          let mDrop = clamp((loss / Math.max(200, a.levies + a.maaMen + loss)) * 125, 4, 24) / moraleRes;
          if (enemyImpaler) mDrop *= 1.12;
          a.morale = Math.max(0, a.morale - mDrop);
        }
      };

      applySideDamage(listA, totalLossA, hasImpalerB);
      applySideDamage(listB, totalLossB, hasImpalerA);
      bat.days += 1;
      anyBattleChanged = true;

      const menA = listA.reduce((s, a) => s + a.levies + a.maaMen, 0);
      const menB = listB.reduce((s, a) => s + a.levies + a.maaMen, 0);
      const aliveMoraleA = listA.some(a => a.morale > 0 && (a.levies + a.maaMen) > 0);
      const aliveMoraleB = listB.some(a => a.morale > 0 && (a.levies + a.maaMen) > 0);

      if (!aliveMoraleA || !aliveMoraleB || menA <= 0 || menB <= 0 || bat.days >= 14) {
        const aWon = (menA > 0 && (!aliveMoraleB || menB <= 0 || powA >= powB));
        const winners = aWon ? listA : listB;
        const losers = aWon ? listB : listA;
        const leadWin = winners[0];
        const leadLose = losers[0];

        for (const a of [...winners, ...losers]) {
          a.inBattle = false;
          a.crossedSea = false;
        }

        const scoreGain = clamp(Math.round(((bat.startMenA + bat.startMenB) / 4000) * 12), 6, 26);
        if (war) {
          if (war.attackers.includes(leadWin.realmId)) war.battleScore = clamp(war.battleScore + scoreGain, -55, 55);
          else war.battleScore = clamp(war.battleScore - scoreGain, -55, 55);
        }

        const winRealms = [...new Set(winners.map(a => a.realmId))];
        const loseRealms = [...new Set(losers.map(a => a.realmId))];
        for (const wrid of winRealms) {
          const wr = this.state.realms[wrid];
          if (wr) wr.prestige += 25;
        }
        for (const lrid of loseRealms) {
          const lr = this.state.realms[lrid];
          if (lr) {
            const exhMult = Math.max(0.5, 1 + this.getLifestyleBonus(lr, 'warExhMod'));
            lr.warExhaustion = clamp(Number((lr.warExhaustion + Math.round(scoreGain * 0.35 * exhMult)).toFixed(1)), 0, 100);
          }
        }

        // Handle losing armies (rebel defeat vs normal retreat/wipe)
        let resolvedCw = null;
        for (const loser of losers) {
          if (loser.isRebel) {
            loser.defeats = (loser.defeats || 0) + 1;
            const cw = (this.state.civilWars || []).find(c => c.id === loser.civilWarId);
            if ((loser.levies + loser.maaMen) < 80 || loser.defeats >= 2) {
              this.state.armies = this.state.armies.filter(x => x.id !== loser.id);
              if (cw) resolvedCw = cw;
            } else {
              this._retreatArmy(loser, bat.provinceId);
            }
          } else if ((loser.levies + loser.maaMen) < 80) {
            this.state.armies = this.state.armies.filter(x => x.id !== loser.id);
          } else {
            this._retreatArmy(loser, bat.provinceId);
          }
        }

        if (winRealms.includes(this.state.playerId) || loseRealms.includes(this.state.playerId)) {
          const wName = this.state.realms[leadWin.realmId]?.name || leadWin.name;
          const lName = this.state.realms[leadLose.realmId]?.name || leadLose.name;
          this._log('battle', `⚑ 「${prov.name}」會戰結束：${wName} 大獲全勝，擊潰 ${lName}！`);
        }

        this.state.battles.splice(i, 1);
        if (resolvedCw) {
          this._resolveCivilWar(resolvedCw, 'loyalist_win');
        }
        this._bumpRev('map', 'economy', 'wars', 'panel');
      }
    }
    if (anyBattleChanged) this._bumpRev('map', 'wars');
  }

  _applyCasualties(army, loss) {
    const total = army.levies + army.maaMen;
    if (total <= 0) return;
    const levyShare = army.levies / total;
    const levyLoss = Math.min(army.levies, Math.round(loss * levyShare * 1.1));
    const maaLoss = Math.min(army.maaMen, Math.max(0, loss - levyLoss));
    army.levies = Math.max(0, army.levies - levyLoss);
    army.maaMen = Math.max(0, army.maaMen - maaLoss);
  }

  _reconcileProvinceSiege(provId) {
    const prov = this.state.provinces[provId];
    if (!prov || !prov.siege) return;
    const s = prov.siege;
    const stillHere = this.state.armies.some(a => {
      if (a.provinceId !== provId || a.inBattle || (a.path && a.path.length > 0)) return false;
      if ((a.levies + a.maaMen) < 120) return false;
      if (s.attackerSide === 'REBEL') return a.isRebel && a.civilWarId === s.warId;
      if (s.attackerSide === 'LOYAL') return !a.isRebel && prov.controller === `REB_${a.realmId}`;
      const war = this.state.wars.find(w => w.id === s.warId);
      if (!war) return false;
      return s.attackerSide === 'A' ? war.attackers.includes(a.realmId) : war.defenders.includes(a.realmId);
    });
    if (!stillHere) {
      prov.siege = null;
    }
  }

  _tickSieges() {
    // Group eligible besieging armies by province
    const byProv = new Map();
    for (const army of this.state.armies) {
      if (army.inBattle || (army.path && army.path.length > 0)) continue;
      if (army.levies + army.maaMen < 120) continue;
      const prov = this.state.provinces[army.provinceId];
      if (!prov) continue;

      let canSiege = false;
      if (army.isRebel) {
        canSiege = (prov.owner === army.rebelTargetRealm && prov.controller === army.rebelTargetRealm);
      } else if (prov.controller === `REB_${army.realmId}`) {
        canSiege = true; // Loyalist liberating rebel-occupied province
      } else if (this.isAtWarWith(army.realmId, prov.controller)) {
        canSiege = true;
      }
      if (!canSiege) continue;

      if (!byProv.has(prov.id)) byProv.set(prov.id, []);
      byProv.get(prov.id).push(army);
    }

    let siegeProgressed = false;

    for (const [provId, armies] of byProv.entries()) {
      const prov = this.state.provinces[provId];
      const first = armies[0];
      let warId = null;
      let attackerSide = null;
      let war = null;
      let sideArmies = [];

      if (first.isRebel) {
        warId = first.civilWarId;
        attackerSide = 'REBEL';
        sideArmies = armies.filter(a => a.isRebel && a.civilWarId === warId);
      } else if (prov.controller === `REB_${first.realmId}`) {
        const cw = (this.state.civilWars || []).find(c => c.realmId === first.realmId);
        warId = cw?.id || `lib_${first.realmId}`;
        attackerSide = 'LOYAL';
        sideArmies = armies.filter(a => !a.isRebel && a.realmId === first.realmId);
      } else {
        war = this.getWarBetween(first.realmId, prov.controller);
        if (!war) continue;
        warId = war.id;
        attackerSide = war.attackers.includes(first.realmId) ? 'A' : 'D';
        const sideSet = attackerSide === 'A' ? war.attackers : war.defenders;
        sideArmies = armies.filter(a => !a.isRebel && sideSet.includes(a.realmId));
      }

      if (!sideArmies.length) continue;

      // Pick lead army (prefer war leader if present, else largest)
      const preferredLeader = war ? (attackerSide === 'A' ? war.leaderA : war.leaderD) : null;
      let leadArmy = sideArmies.find(a => a.realmId === preferredLeader);
      if (!leadArmy) {
        leadArmy = sideArmies.reduce((best, a) => ((a.levies + a.maaMen) > (best.levies + best.maaMen) ? a : best), sideArmies[0]);
      }

      // Preserve progress when same war + same side continues besieging
      if (!prov.siege || prov.siege.warId !== warId || prov.siege.attackerSide !== attackerSide) {
        prov.siege = {
          warId,
          attackerSide,
          leadRealmId: leadArmy.realmId,
          attackerRealm: leadArmy.realmId,
          progress: 0,
        };
      } else {
        prov.siege.leadRealmId = leadArmy.realmId;
        prov.siege.attackerRealm = leadArmy.realmId;
      }

      const fortLv = this.getFortLevel(prov);
      const totalMen = sideArmies.reduce((s, a) => s + a.levies + a.maaMen, 0);
      const totalBombards = Math.min(6, sideArmies.reduce((s, a) => s + (a.maaSnap?.bombards || 0), 0));
      const bestSiegeMod = Math.max(0, ...sideArmies.map(a => {
        const rr = this.state.realms[a.realmId];
        return rr ? (this.getTraitBonus(rr, 'siegeMod') + this.getLifestyleBonus(rr, 'siegeMod')) : 0;
      }));
      const siegeMult = 1 + totalBombards * 0.48 + bestSiegeMod + Math.min(2.0, totalMen / 8000);
      const dailyProgress = (3.4 / (0.65 + fortLv * 0.55)) * siegeMult;
      prov.siege.progress = Math.min(100, prov.siege.progress + dailyProgress);
      siegeProgressed = true;

      if (prov.siege.progress >= 100) {
        if (attackerSide === 'REBEL') {
          prov.controller = leadArmy.realmId;
          prov.siege = null;
          const cw = (this.state.civilWars || []).find(c => c.id === warId);
          if (cw && !cw.rebelOccupied.includes(prov.id)) cw.rebelOccupied.push(prov.id);
          const loyal = this.state.realms[leadArmy.rebelTargetRealm];
          const ownedCount = loyal ? this.getOwnedProvinces(loyal.id).length : 1;
          if (loyal && prov.id === loyal.capital && cw && cw.rebelOccupied.length >= Math.max(1, Math.ceil(ownedCount * 0.5))) {
            this._resolveCivilWar(cw, 'rebel_win');
          }
        } else if (attackerSide === 'LOYAL') {
          prov.controller = prov.owner;
          prov.siege = null;
          const cw = (this.state.civilWars || []).find(c => c.realmId === leadArmy.realmId);
          if (cw) cw.rebelOccupied = cw.rebelOccupied.filter(id => id !== prov.id);
        } else {
          const sameSideOwner = (attackerSide === 'A' && war.attackers.includes(prov.owner)) ||
            (attackerSide === 'D' && war.defenders.includes(prov.owner));
          if (sameSideOwner) {
            prov.controller = prov.owner;
          } else {
            prov.controller = prov.siege.leadRealmId;
            const ownerR = this.state.realms[prov.owner];
            if (ownerR) {
              const exhMult = Math.max(0.5, 1 + this.getLifestyleBonus(ownerR, 'warExhMod'));
              ownerR.warExhaustion = clamp(Number((ownerR.warExhaustion + 3 * exhMult).toFixed(1)), 0, 100);
            }
          }
          prov.siege = null;
          if (leadArmy.realmId === this.state.playerId || prov.owner === this.state.playerId) {
            this._log('war', `🏰 ${this.state.realms[leadArmy.realmId]?.name || leadArmy.name} 攻陷了「${prov.name}」！`);
          }
        }
        this._bumpRev('map', 'economy', 'wars', 'panel');
      }
    }

    // Reconcile any abandoned sieges
    for (const prov of Object.values(this.state.provinces)) {
      if (prov.siege && !byProv.has(prov.id)) {
        this._reconcileProvinceSiege(prov.id);
      }
    }
    if (siegeProgressed) this._bumpRev('map', 'wars');
  }

  _tickWarscores() {
    let changed = false;
    for (const war of this.state.wars) {
      let occScore = 0;
      const defProvs = Object.values(this.state.provinces).filter(p => war.defenders.includes(p.owner));
      const atkProvs = Object.values(this.state.provinces).filter(p => war.attackers.includes(p.owner));
      const defOcc = defProvs.filter(p => war.attackers.includes(p.controller)).length;
      const atkOcc = atkProvs.filter(p => war.defenders.includes(p.controller)).length;

      if (defProvs.length > 0) occScore += (defOcc / defProvs.length) * 85;
      if (atkProvs.length > 0) occScore -= (atkOcc / atkProvs.length) * 85;

      const wg = this.state.provinces[war.warGoal];
      if (wg) {
        if (war.attackers.includes(wg.controller)) occScore += 22;
        else if (war.defenders.includes(wg.controller)) occScore -= 6;
      }

      const nextScore = clamp(Math.round(occScore + war.battleScore), -100, 100);
      if (nextScore !== war.warscore) {
        war.warscore = nextScore;
        changed = true;
      }
    }
    if (changed) this._bumpRev('wars', 'panel');
  }

  _tickSupplyAttrition() {
    // Group non-battle armies by province
    const byProv = new Map();
    for (const a of this.state.armies) {
      if ((a.levies + a.maaMen) <= 0) continue;
      if (!byProv.has(a.provinceId)) byProv.set(a.provinceId, []);
      byProv.get(a.provinceId).push(a);
    }

    let anyAttrition = false;
    for (const [provId, armies] of byProv.entries()) {
      const prov = this.state.provinces[provId];
      if (!prov) continue;
      const supplyLimit = this.getProvinceSupplyLimit(provId);

      // Sum men per realm (and its allies) in this province
      for (const army of armies) {
        if (army.inBattle) { army.sufferingAttrition = false; continue; }
        const r = this.state.realms[army.realmId];
        const sideMen = armies
          .filter(other => other.realmId === army.realmId || (r && r.allies.includes(other.realmId)))
          .reduce((s, x) => s + x.levies + x.maaMen, 0);

        if (sideMen > supplyLimit) {
          const excess = (sideMen - supplyLimit) / Math.max(1, supplyLimit);
          let rate = clamp(0.015 + excess * 0.045, 0.015, 0.08);
          if (prov.controller === army.realmId) rate *= 0.5;
          const loss = Math.max(5, Math.round((army.levies + army.maaMen) * rate));
          this._applyCasualties(army, loss);
          army.sufferingAttrition = true;
          anyAttrition = true;
        } else {
          army.sufferingAttrition = false;
        }
      }
    }
    if (anyAttrition) this._bumpRev('map');
  }

  _tickRebelAI() {
    for (const cw of (this.state.civilWars || [])) {
      const army = this.state.armies.find(a => a.id === cw.rebelArmyId);
      if (!army || army.inBattle || (army.path && army.path.length > 0)) continue;
      const curProv = this.state.provinces[army.provinceId];
      if (curProv?.siege && curProv.siege.warId === cw.id) continue;
      const targetProvs = this.getOwnedProvinces(cw.realmId).filter(p => p.controller === cw.realmId);
      if (!targetProvs.length) continue;
      const loyal = this.state.realms[cw.realmId];
      targetProvs.sort((a, b) => (a.id === loyal?.capital ? -1 : (b.id === loyal?.capital ? 1 : 0)));
      this.orderArmyMove(army.id, targetProvs[0].id);
    }
  }

  _tickMonthly() {
    // HRE monthly Imperial Authority
    const hre = this.state.hre;
    if (hre) {
      const aliveMembers = hre.members.filter(m => this.state.realms[m]?.alive);
      const internalWars = this.state.wars.filter(w => hre.members.includes(w.leaderA) && hre.members.includes(w.leaderD)).length;
      const delta = 0.25 + aliveMembers.length * 0.035 - internalWars * 0.45;
      hre.authority = clamp(Number((hre.authority + delta).toFixed(2)), 0, 100);
      const emp = this.state.realms[hre.emperorId];
      if (emp && emp.alive && hre.reforms.includes('reichsreform')) {
        emp.prestige = Number((emp.prestige + 1.5).toFixed(1));
      }
    }

    // Supply attrition & Rebel AI
    this._tickSupplyAttrition();
    this._tickRebelAI();

    for (const r of Object.values(this.state.realms)) {
      if (!r.alive) continue;
      const eco = this.getEconomyBreakdown(r.id);
      r.gold = Math.max(-200, Number((r.gold + eco.net).toFixed(1)));

      // Bankruptcy state transitions
      const wasBankrupt = Boolean(r.bankrupt);
      if (r.gold <= -100 && !r.bankrupt) {
        r.bankrupt = true;
        if (r.id === this.state.playerId) {
          this._log('economy', `💸 國庫破產！債務突破 -100 金，軍隊士氣、戰力與封臣好感大幅受創！`);
        }
      } else if (r.gold >= 0 && r.bankrupt) {
        r.bankrupt = false;
        if (r.id === this.state.playerId) {
          this._log('economy', `💰 國庫恢復正數，正式擺脫破產危機！`);
        }
      }
      if (wasBankrupt !== Boolean(r.bankrupt)) this._bumpRev('economy', 'panel');

      const stats = this.getEffectiveStats(r.id);
      const provs = this.getOwnedProvinces(r.id);
      const wars = this.getRealmWars(r.id);

      // Finite / decaying bonusLevies
      if (r.bonusLevies > 0) {
        const decay = Math.max(20, Math.ceil(r.bonusLevies * 0.06));
        r.bonusLevies = Math.max(0, r.bonusLevies - decay);
        r.manpowerPool = Math.min(r.manpowerPool, this.getMaxLevies(r.id));
      }

      // War exhaustion tick
      if (wars.length > 0) {
        const occOwn = provs.filter(p => p.controller !== r.id).length;
        const exhMult = Math.max(0.5, 1 + this.getLifestyleBonus(r, 'warExhMod'));
        const gain = (0.6 + (occOwn / Math.max(1, provs.length)) * 2.5) * exhMult;
        r.warExhaustion = clamp(Number(((r.warExhaustion || 0) + gain).toFixed(1)), 0, 100);
      } else if ((r.warExhaustion || 0) > 0) {
        r.warExhaustion = Math.max(0, Number((r.warExhaustion - 1.8).toFixed(1)));
      }

      // Prestige & Piety monthly tick
      const churchBonus = provs.reduce((s, p) => s + (p.buildings.church || 0) * 0.6, 0);
      const chancPres = r.council.chancellor === 'relations' ? 0.5 : 0;
      const bankPres = r.bankrupt ? -3.0 : 0;
      r.prestige = Math.max(0, Number((
        r.prestige + 1.4 + stats[0] * 0.14 + provs.length * 0.25 + chancPres + bankPres + this.getLifestyleBonus(r, 'monthlyPrestige')
      ).toFixed(1)));
      r.piety = Math.max(0, Number((
        r.piety + 1.0 + stats[4] * 0.12 + churchBonus + this.getTraitBonus(r, 'pietyMod') + this.getLifestyleBonus(r, 'monthlyPiety')
      ).toFixed(1)));

      // Lifestyle XP monthly tick
      if (r.lifestyle && LIFESTYLES[r.lifestyle.focus]) {
        const lsDef = LIFESTYLES[r.lifestyle.focus];
        const xpGain = clamp(Math.round(12 + (stats[lsDef.statIdx] - 10) * 0.8 + (r.traits.includes('scholar') ? 3 : 0)), 8, 28);
        r.lifestyle.xp = Math.min(500, r.lifestyle.xp + xpGain);
      }

      // Natural dread drift toward dreadBonus floor
      const natDread = this.getTraitBonus(r, 'dreadBonus') + this.getLifestyleBonus(r, 'dreadBonus');
      const dreadCap = Math.min(140, 100 + natDread);
      if (r.dread < natDread) r.dread = Math.min(natDread, Number((r.dread + 0.5).toFixed(1)));
      else if (r.dread > natDread + 10) r.dread = Math.max(natDread, Number((r.dread - 0.5).toFixed(1)));
      r.dread = Math.min(dreadCap, r.dread);

      // Manpower pool reinforcement
      const maxL = this.getMaxLevies(r.id);
      const fieldLevies = this.state.armies.filter(a => a.realmId === r.id && !a.isRebel).reduce((s, a) => s + a.levies, 0);
      const deficit = Math.max(0, maxL - fieldLevies - r.manpowerPool);
      if (deficit > 0) {
        const baseRate = r.council.marshal === 'levies' ? 0.085 : 0.06;
        const rate = baseRate * (1 + this.getLifestyleBonus(r, 'manpowerRecMod'));
        r.manpowerPool = Math.min(maxL - fieldLevies, r.manpowerPool + Math.max(30, Math.round(maxL * rate)));
      }

      // Reinforce stationary friendly armies (using each army's own maaSnap cap)
      for (const a of this.state.armies) {
        if (a.realmId === r.id && !a.isRebel && !a.inBattle && this.state.provinces[a.provinceId]?.owner === r.id) {
          const armyMaxMaa = this._getSnapMaaMen(a.maaSnap);
          if (a.maaMen < armyMaxMaa) a.maaMen = Math.min(armyMaxMaa, a.maaMen + 35);
          if (r.manpowerPool > 40 && a.levies < maxL) {
            const add = Math.min(r.manpowerPool, 140);
            a.levies += add;
            r.manpowerPool -= add;
          }
        }
      }

      // AE decay
      if (r.ae > 0) {
        const decay = 0.65 + (r.council.chancellor === 'ae' ? 0.55 : 0)
          + (r.traits.includes('diplomat') ? 0.35 : 0)
          + this.getLifestyleBonus(r, 'aeDecay');
        r.ae = Math.max(0, Number((r.ae - decay).toFixed(2)));
      }

      // Council passive effects
      if (r.council.chancellor === 'vassals') {
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 0.8, -100, 100));
      } else if (r.council.chancellor === 'relations') {
        const relTargets = new Set(r.allies);
        for (const pid of this.getNeighborForeignProvinces(r.id)) {
          const own = this.state.provinces[pid]?.owner;
          if (own) relTargets.add(own);
        }
        for (const tid of relTargets) {
          const tr = this.state.realms[tid];
          if (tr && tr.alive && !this.isAtWarWith(r.id, tid)) {
            const cur = tr.opinions[r.id] || 0;
            if (cur < 50) tr.opinions[r.id] = Math.min(50, Number((cur + 1.2).toFixed(1)));
          }
        }
      }

      if (r.council.steward === 'dev') {
        const devChance = 0.08 * (1 + this.getTraitBonus(r, 'devMod') + this.getLifestyleBonus(r, 'devMod'));
        if (Math.random() < devChance) {
          const cap = this.state.provinces[r.capital];
          if (cap) { cap.dev += 1; this._bumpRev('map'); }
        }
      }

      // Stress tick
      if (r.traits.includes('ambitious')) r.stress = clamp(r.stress + 0.6, 0, 100);
      if (r.traits.includes('paranoid')) r.stress = clamp(r.stress + 0.8, 0, 100);
      const stressDecay = this.getLifestyleBonus(r, 'stressDecay');
      if (stressDecay > 0) r.stress = Math.max(0, Number((r.stress - stressDecay).toFixed(1)));

      // Faction discontent & rebellion
      const facPow = this.getFactionPowerPct(r.id);
      if (facPow >= 80) {
        r.factionDiscontent = Math.min(100, r.factionDiscontent + 14);
        if (r.factionDiscontent >= 100) {
          this._triggerVassalUltimatum(r);
        }
      } else {
        r.factionDiscontent = Math.max(0, r.factionDiscontent - 8);
      }

      this._tickSchemes(r);

      if (r.id !== this.state.playerId) {
        this._tickAI(r);
      }
    }
    this._bumpRev('economy', 'panel');
  }

  _tickSchemes(r) {
    const stats = this.getEffectiveStats(r.id);
    const powMod = 1 + this.getTraitBonus(r, 'schemePow') + this.getLifestyleBonus(r, 'schemePow');
    const lsSpeed = 1 + this.getLifestyleBonus(r, 'schemeSpeedMod');

    for (let i = r.schemes.length - 1; i >= 0; i--) {
      const s = r.schemes[i];
      let targetSpeedMult = 1.0;
      if (s.type === 'murder' || s.type === 'dissent' || s.type === 'fabricate_hook') {
        const tr = this.state.realms[s.targetId];
        if (tr) targetSpeedMult = this._getTargetSchemeDefense(tr).speedMult;
      } else if (s.type === 'claim') {
        const p = this.state.provinces[s.targetId];
        const tr = p ? this.state.realms[p.owner] : null;
        if (tr) targetSpeedMult = this._getTargetSchemeDefense(tr).speedMult;
      }

      const rawSpd = (11 + (stats[3] - 10) * 0.7 + (r.council.spymaster === 'scheme' ? 4 : 0)) * powMod * lsSpeed * targetSpeedMult;
      s.progress = Math.min(100, s.progress + Math.max(5, rawSpd));

      if (s.progress >= 100) {
        const ok = Math.random() * 100 <= s.chance;
        if (s.type === 'claim') {
          if (ok && this.state.provinces[s.targetId] && this.state.provinces[s.targetId].owner !== r.id) {
            if (!r.claims.includes(s.targetId)) r.claims.push(s.targetId);
            if (r.id === this.state.playerId) {
              this._log('intrigue', `📜 宣稱偽造成功！已取得「${this.state.provinces[s.targetId]?.name}」的合法宣稱權！`);
            }
          } else if (r.id === this.state.playerId) {
            this._log('intrigue', `⚠ 偽造「${this.state.provinces[s.targetId]?.name}」宣稱的文書被識破，計謀失敗。`);
          }
        } else if (s.type === 'murder') {
          const tr = this.state.realms[s.targetId];
          if (ok && tr && tr.alive) {
            const victimName = tr.ruler;
            this._handleMonarchDeath(tr, true);
            if (r.id === this.state.playerId) {
              this.state.score.assassinations += 1;
              r.dread = Math.min(140, r.dread + 15);
              this._log('intrigue', `🗡 暗殺成功！${tr.name} 的「${victimName}」暴斃於密室，其王國陷入繼承動盪！`);
            }
          } else if (tr && r.id === this.state.playerId) {
            tr.opinions[r.id] = clamp((tr.opinions[r.id] || 0) - 50, -100, 100);
            r.ae += 6;
            this._log('intrigue', `⚠ 針對 ${tr.name} 君主的暗殺失手並暴露主謀，兩國關係破裂！`);
          }
        } else if (s.type === 'dissent') {
          const tr = this.state.realms[s.targetId];
          if (ok && tr && tr.alive) {
            tr.vassals.forEach(v => v.opinion = clamp(v.opinion - 24, -100, 100));
            if (tr.allies.length) {
              const dropped = tr.allies.pop();
              if (this.state.realms[dropped]) {
                this.state.realms[dropped].allies = this.state.realms[dropped].allies.filter(x => x !== tr.id);
              }
            }
            if (r.id === this.state.playerId) {
              this._log('intrigue', `🗡 離間計奏效！${tr.name} 內部封臣人心浮動且失去一名盟友！`);
            }
          }
        } else if (s.type === 'sway') {
          const v = r.vassals.find(x => x.id === s.targetId);
          const tr = !v ? this.state.realms[s.targetId] : null;
          if (ok) {
            if (v) {
              v.opinion = clamp(v.opinion + 25, -100, 100);
              if (r.id === this.state.playerId) this._log('diplomacy', `🕊 外交安撫成功！封臣「${v.name}」好感 +25。`);
            } else if (tr && tr.alive) {
              tr.opinions[r.id] = clamp((tr.opinions[r.id] || 0) + 25, -100, 100);
              r.opinions[tr.id] = clamp((r.opinions[tr.id] || 0) + 15, -100, 100);
              if (r.id === this.state.playerId) this._log('diplomacy', `🕊 外交拉攏成功！${tr.name} 對你好感 +25。`);
            }
          }
        } else if (s.type === 'fabricate_hook') {
          const v = r.vassals.find(x => x.id === s.targetId);
          const tr = !v ? this.state.realms[s.targetId] : null;
          if (ok && (v || (tr && tr.alive))) {
            const hType = (stats[3] >= 16 && Math.random() < 0.35) ? 'strong' : 'weak';
            const hk = this._addHook(r.id, s.targetId, hType, Boolean(v));
            if (r.id === this.state.playerId && hk) {
              this._log('intrigue', `🗝 羅織把柄成功！你掌握了「${hk.targetName}」的${hType === 'strong' ? '強' : '弱'}把柄！`);
            }
          } else if (r.id === this.state.playerId) {
            this._log('intrigue', `⚠ 羅織把柄的密探暴露行蹤，計謀無功而返。`);
          }
        }
        r.schemes.splice(i, 1);
      }
    }
  }

  _triggerVassalUltimatum(r) {
    r.factionDiscontent = 0;
    const leader = r.vassals[0] || { id: `${r.id}_v0`, name: '叛亂貴族' };
    if (r.id === this.state.playerId && !this.state.pendingEvent) {
      this.state.paused = true;
      this.state.pendingEvent = {
        id: 'vassal_ultimatum',
        title: '封臣派系最後通牒！',
        category: '內政危機',
        text: `以「${leader.name}」為首的不滿封臣集結了大批私兵包圍宮廷，要求你立刻降低王權並交出 120 金幣補償，否則將起兵反叛！`,
        params: { vassalId: leader.id, leaderName: leader.name },
        choices: [
          {
            actionKey: 'compromise',
            label: '暫時妥協退讓，降低王權並分發金幣安撫',
            effectText: '王權 -1，金幣 -120，威望 -80，全封臣好感 +32',
          },
          {
            actionKey: 'crush',
            label: '絕不屈服！處決使者，在戰場上以鐵血平定叛亂！',
            effectText: '爆發真實內戰：叛軍軍團將在地圖上起兵，擊潰叛軍即可重振王威！',
          },
        ],
      };
      this._bumpRev('panel');
    } else {
      if (Math.random() < 0.35 && !(this.state.civilWars || []).some(cw => cw.realmId === r.id)) {
        this._spawnCivilWar(r, leader.id);
      } else {
        r.crownAuth = Math.max(1, r.crownAuth - 1);
        r.vassals.forEach(v => v.opinion = clamp(v.opinion + 25, -100, 100));
      }
    }
  }

  _calcYearlyDeathChance(r) {
    const ageChance = r.age >= 72 ? 0.28 : (r.age >= 60 ? 0.10 : 0.012);
    const healthChance = r.health <= 15 ? 0.40 : (r.health <= 25 ? 0.25 : (r.health <= 40 ? 0.08 : 0));
    return Math.min(0.85, Math.max(ageChance, healthChance) + (r.age >= 60 && r.health <= 25 ? 0.12 : 0));
  }

  _tickYearly() {
    for (const r of Object.values(this.state.realms)) {
      if (!r.alive) continue;
      r.age += 1;
      r.heirAge += 1;
      const agingMult = Math.max(0.4, 1 + this.getLifestyleBonus(r, 'agingMod'));
      if (r.age >= 50) r.health -= rand(2.5, 6.5) * agingMult;
      if (r.stress >= 85) r.health -= 5;
      r.health = Math.max(5, r.health);

      // Prune expired hooks
      if (r.hooks && r.hooks.length) {
        r.hooks = r.hooks.filter(h => h.expiresYear > this.state.date.year);
      }

      if (Math.random() < this._calcYearlyDeathChance(r)) {
        this._handleMonarchDeath(r, false);
      }
    }
    this._bumpRev('panel');
  }

  _electHreEmperor() {
    const hre = this.state.hre;
    if (!hre) return;
    const candidates = hre.members.filter(m => this.state.realms[m]?.alive && this.state.realms[m].religion === 'catholic');
    if (!candidates.length) return;
    const prevEmp = hre.emperorId;
    const aliveElectors = hre.electors.filter(e => this.state.realms[e]?.alive);
    const votes = {};
    for (const cid of candidates) votes[cid] = 0;

    if (aliveElectors.length) {
      for (const eid of aliveElectors) {
        const el = this.state.realms[eid];
        let bestCid = candidates[0];
        let bestScore = -Infinity;
        for (const cid of candidates) {
          const c = this.state.realms[cid];
          const sc = (el.opinions[cid] || 0) + (cid === prevEmp ? 25 : 0) + Math.min(40, c.prestige / 15) + this.getEffectiveStats(cid)[0] * 1.5;
          if (sc > bestScore) { bestScore = sc; bestCid = cid; }
        }
        votes[bestCid] = (votes[bestCid] || 0) + 1;
      }
    } else {
      votes[candidates[0]] = 1;
    }

    let winner = candidates[0];
    let maxV = -1;
    for (const [cid, v] of Object.entries(votes)) {
      if (v > maxV) { maxV = v; winner = cid; }
    }
    hre.emperorId = winner;
    hre.authority = Math.min(100, Number((hre.authority + 8).toFixed(2)));
    const wr = this.state.realms[winner];
    if (wr) wr.prestige += 100;
    this._log('historic', `🦅 選帝侯團推舉「${wr?.name || winner}」加冕為新任神聖羅馬皇帝！`);
    this._bumpRev('panel');
  }

  _handleMonarchDeath(r, assassinated = false) {
    const oldRuler = r.ruler;
    const firsts = FIRST_NAMES[r.religion] || FIRST_NAMES.catholic;
    r.excommunicated = false;

    const traitKeys = Object.keys(TRAITS);
    const focusOrder = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning'];

    if (r.successionLaw === 'elective') {
      // Generate 3 candidates and elect the highest-scoring one
      const cands = [0, 1, 2].map(spec => {
        const st = [randInt(9, 15), randInt(9, 15), randInt(9, 15), randInt(9, 15), randInt(9, 15)];
        st[spec] = clamp(st[spec] + 3, 6, 20);
        const score = st.reduce((a, b) => a + b, 0) + randInt(0, 6);
        return { name: `${pick(firsts)}・${r.dynasty.split(' ')[0].replace(/家族|王朝/g, '')}`, stats: st, score };
      });
      cands.sort((a, b) => b.score - a.score);
      const best = cands[0];
      r.ruler = best.name;
      r.age = randInt(24, 42);
      r.stats = best.stats;
      r.prestige = Math.round(r.prestige * 0.90);
      r.vassals.forEach(v => v.opinion = clamp(v.opinion - 2, -100, 100)); // Net +12 elective legitimacy vs -14 short reign
    } else {
      r.ruler = r.heir || `${pick(firsts)}世`;
      r.age = Math.max(14, r.heirAge || randInt(16, 28));
      r.stats = [
        clamp(randInt(9, 16), 6, 20),
        clamp(randInt(9, 16) + (r.heirFocus === 'mil' ? 3 : 0), 6, 20),
        clamp(randInt(9, 16) + (r.heirFocus === 'ste' ? 3 : 0), 6, 20),
        clamp(randInt(9, 16) + (r.heirFocus === 'int' ? 3 : 0), 6, 20),
        clamp(randInt(9, 16), 6, 20),
      ];
      if (r.successionLaw === 'primogeniture') {
        r.prestige = Math.round(r.prestige * 0.85);
        r.vassals.forEach(v => v.opinion = clamp(v.opinion - 10, -100, 100));
      } else {
        // Partition succession
        r.vassals.forEach(v => v.opinion = clamp(v.opinion - 14, -100, 100));
        const owned = this.getOwnedProvinces(r.id);
        if (owned.length >= 4) {
          r.vassals.forEach(v => v.opinion = clamp(v.opinion - 12, -100, 100));
          r.prestige = Math.round(r.prestige * 0.65);
          r.factionDiscontent = Math.min(100, (r.factionDiscontent || 0) + 35);
          r.manpowerPool = Math.round(r.manpowerPool * 0.85);
        }
      }
    }

    r.heir = `${pick(firsts)}・${r.dynasty.split(' ')[0].replace(/家族|王朝/g, '')}`;
    r.heirAge = Math.max(0, r.age - randInt(18, 25));
    r.health = randInt(80, 96);
    r.stress = 10;
    r.traits = [pick(traitKeys), pick(traitKeys)].filter((v, idx, a) => a.indexOf(v) === idx);
    const natDread = this.getTraitBonus(r, 'dreadBonus');
    r.dread = Math.max(natDread, Math.round(r.dread * 0.35));
    r.spouse = this._generateSpouse(r.religion);

    let bestIdx = 0;
    for (let i = 1; i < 5; i++) if (r.stats[i] > r.stats[bestIdx]) bestIdx = i;
    r.lifestyle = { focus: focusOrder[bestIdx], xp: 25, perks: [] };

    // Handle Personal Unions where r is Senior
    for (let i = (this.state.personalUnions || []).length - 1; i >= 0; i--) {
      const pu = this.state.personalUnions[i];
      if (pu.senior !== r.id) continue;
      const jr = this.state.realms[pu.junior];
      if (!jr || !jr.alive) {
        this.state.personalUnions.splice(i, 1);
        continue;
      }
      if ((jr.opinions[r.id] || 0) < -15) {
        this.state.personalUnions.splice(i, 1);
        jr.ruler = `${pick(firsts)}（獨立新王）`;
        this._log('historic', `👑 ${r.name} 與 ${jr.name} 的共主聯邦因失和而宣告解體！`);
      } else {
        jr.ruler = r.ruler;
        jr.age = r.age;
        jr.dynasty = r.dynasty;
      }
    }

    // Trigger HRE Emperor election if r was Emperor (and not hereditary)
    if (this.state.hre && this.state.hre.emperorId === r.id && !this.state.hre.hereditary) {
      this._electHreEmperor();
    }

    if (r.id === this.state.playerId) {
      const lawTag = r.successionLaw === 'elective' ? '（選舉繼承）' : (r.successionLaw === 'partition' ? '（分割繼承動盪）' : '');
      this._log('historic', `👑 「${oldRuler}」${assassinated ? '遇刺身亡' : '駕崩'}，新君「${r.ruler}」登基${lawTag}！`);
      this.state.score.monarchsRuled += 1;
    }
    this._bumpRev('economy', 'panel');
  }

  _maybeFirePlayerEvent() {
    if (this.state.pendingEvent) return;
    const r = this.state.realms[this.state.playerId];
    if (!r || !r.alive) return;
    const api = this._eventApi();
    const eligible = EVENTS_POOL.filter(ev => {
      if (ev.minYear && this.state.date.year < ev.minYear) return false;
      if (ev.maxYear && this.state.date.year > ev.maxYear) return false;
      if (ev.once && this.state.firedEvents[ev.id]) return false;
      if (ev.realms && !ev.realms.includes(r.id)) return false;
      return !ev.cond || ev.cond(this.state, r, api);
    });
    if (!eligible.length) return;

    let chosen = null;
    if (r.stress >= 78) {
      chosen = eligible.find(e => e.id === 'stress_breakdown');
    }
    if (!chosen) {
      const realmSpecific = eligible.filter(e => e.realms && e.realms.includes(r.id));
      if (realmSpecific.length && Math.random() < 0.70) {
        chosen = pick(realmSpecific);
      } else {
        const nonRepeat = eligible.filter(e => e.id !== this.state.lastEventId);
        chosen = pick(nonRepeat.length ? nonRepeat : eligible);
      }
    }
    if (chosen) {
      this._openEventFromDef(chosen, r);
    }
  }

  // --- Autonomous Smart AI Brain ---

  _tickAI(r) {
    // 0. Trait-driven council & lifestyle perk spending
    const facPow = this.getFactionPowerPct(r.id);
    const wars = this.getRealmWars(r.id);
    if (r.ae >= 20) r.council.chancellor = 'ae';
    else if (facPow >= 50) r.council.chancellor = 'vassals';
    else r.council.chancellor = 'relations';

    if (wars.length > 0) r.council.marshal = 'discipline';
    else if (facPow >= 50) r.council.marshal = 'control';
    else r.council.marshal = 'levies';

    if (r.traits.includes('scholar')) r.council.steward = 'dev';
    else if (r.gold > 220) r.council.steward = 'build';
    else r.council.steward = 'tax';

    r.council.spymaster = r.traits.includes('paranoid') ? 'disrupt' : 'scheme';

    if (r.lifestyle && r.lifestyle.xp >= 100) {
      const lsDef = LIFESTYLES[r.lifestyle.focus];
      const nextPerk = lsDef?.perks?.find(p => !r.lifestyle.perks.includes(p.id));
      if (nextPerk) this.unlockLifestylePerk(r.id, nextPerk.id);
    }

    // HRE Emperor AI reform
    if (this.state.hre && this.state.hre.emperorId === r.id) {
      const nextRf = HRE_CONFIG.reforms.find(rf => !this.state.hre.reforms.includes(rf.id));
      if (nextRf && this.state.hre.authority >= nextRf.cost) {
        this.performHreAction(r.id, 'pass_reform');
      }
    }

    // 1. Wartime AI: Anti-stalemate Peace, Multi-Army, Home Defense & Strength Avoidance
    if (wars.length > 0) {
      const war = wars[0];
      const isAtk = war.attackers.includes(r.id);
      const myScore = isAtk ? war.warscore : -war.warscore;
      const isLeader = war.leaderA === r.id || war.leaderD === r.id;
      const enemyIsPlayer = war.leaderA === this.state.playerId || war.leaderD === this.state.playerId;
      const warYears = (this._currentTotalMonths() - (war.startMonths || this._currentTotalMonths())) / 12;

      if (isLeader && !enemyIsPlayer) {
        if (myScore >= 65 || (warYears >= 3 && myScore >= 35) || (warYears >= 5 && myScore >= 25)) {
          const loserId = isAtk ? war.leaderD : war.leaderA;
          const occ = Object.values(this.state.provinces)
            .filter(p => p.owner === loserId && (isAtk ? war.attackers.includes(p.controller) : war.defenders.includes(p.controller)))
            .map(p => p.id);
          this.negotiatePeace(war.id, r.id, 'enforce', occ.length ? occ : [war.warGoal]);
          return;
        }
        if (myScore <= -70 || (myScore <= -45 && r.warExhaustion >= 50) || (warYears >= 6 && myScore <= -30)) {
          this.negotiatePeace(war.id, r.id, 'surrender');
          return;
        }
        if ((warYears >= 4 && Math.abs(myScore) <= 20 && r.warExhaustion >= 25) || (warYears >= 7 && myScore < 25 && myScore > -30)) {
          this.negotiatePeace(war.id, r.id, 'white');
          return;
        }
      } else if (!isLeader && !enemyIsPlayer) {
        const capOcc = this.state.provinces[r.capital]?.controller !== r.id;
        if (capOcc && r.warExhaustion >= 40) {
          this.negotiatePeace(war.id, r.id, myScore >= -20 ? 'white' : 'surrender');
          return;
        }
      }

      // Raise 1st (or 2nd) army
      const myArmies = this.state.armies.filter(a => a.realmId === r.id && !a.isRebel);
      const availMen = r.manpowerPool + this._getUnraisedMaaMen(r.id);
      const eco = this.getEconomyBreakdown(r.id);
      if (myArmies.length === 0 && availMen >= 350) {
        this.raiseArmy(r.id);
      } else if (myArmies.length === 1 && r.manpowerPool >= 1800 && r.gold > 100 && eco.net > -2) {
        this.raiseArmy(r.id);
      }

      const mySide = isAtk ? 'A' : 'D';
      const enemySide = isAtk ? war.defenders : war.attackers;
      const ownProvs = this.getOwnedProvinces(r.id);

      const hostileMenAt = (pid) => this.state.armies
        .filter(x => x.provinceId === pid && enemySide.includes(x.realmId))
        .reduce((s, x) => s + x.levies + x.maaMen, 0);

      for (const army of this.state.armies.filter(a => a.realmId === r.id && !a.isRebel)) {
        if (army.inBattle || (army.path && army.path.length > 0)) continue;
        const curProv = this.state.provinces[army.provinceId];
        if (!curProv) continue;
        if (curProv.siege && curProv.siege.warId === war.id && curProv.siege.attackerSide === mySide) continue;

        const myMen = army.levies + army.maaMen;

        // Priority 1: Home Defense (relieve siege or liberate own province)
        const homeThreats = ownProvs
          .filter(p => p.controller !== r.id || (p.siege && p.siege.attackerSide !== mySide))
          .filter(p => hostileMenAt(p.id) <= myMen * 1.2)
          .sort((a, b) => (a.id === r.capital ? -1 : (b.id === r.capital ? 1 : Math.hypot(a.x - curProv.x, a.y - curProv.y) - Math.hypot(b.x - curProv.x, b.y - curProv.y))));

        if (homeThreats.length && homeThreats[0].id !== curProv.id) {
          this.orderArmyMove(army.id, homeThreats[0].id);
          continue;
        }

        // Priority 2: Safe Offense (avoid superior stacks, especially in mountains)
        const targets = Object.values(this.state.provinces)
          .filter(p => enemySide.includes(p.controller))
          .filter(p => {
            const hMen = hostileMenAt(p.id);
            const mult = p.terrain === 'mountains' ? 0.90 : 1.20;
            return hMen <= myMen * mult;
          });

        if (targets.length) {
          targets.sort((a, b) => {
            const sa = Math.hypot(a.x - curProv.x, a.y - curProv.y) - (a.id === war.warGoal ? 200 : 0) + this.getFortLevel(a) * 18;
            const sb = Math.hypot(b.x - curProv.x, b.y - curProv.y) - (b.id === war.warGoal ? 200 : 0) + this.getFortLevel(b) * 18;
            return sa - sb;
          });
          if (targets[0].id !== curProv.id) {
            this.orderArmyMove(army.id, targets[0].id);
          }
        }
      }
      return;
    }

    // 1b. Civil War AI defense
    const activeCw = (this.state.civilWars || []).find(cw => cw.realmId === r.id);
    if (activeCw) {
      let myArmy = this.state.armies.find(a => a.realmId === r.id && !a.isRebel);
      if (!myArmy && r.manpowerPool + this._getUnraisedMaaMen(r.id) >= 300) {
        myArmy = this.raiseArmy(r.id).army;
      }
      const rebArmy = this.state.armies.find(a => a.id === activeCw.rebelArmyId);
      if (myArmy && rebArmy && !myArmy.inBattle && !myArmy.path.length && myArmy.provinceId !== rebArmy.provinceId) {
        this.orderArmyMove(myArmy.id, rebArmy.provinceId);
      }
      return;
    }

    // 2. Peacetime AI: Disband field armies to save gold
    for (const a of this.state.armies.filter(x => x.realmId === r.id && !x.isRebel && !x.inBattle)) {
      this.disbandArmy(a.id);
    }

    // 3. Multi-Province Economic Investments (Building, Development & Solvency-Safe MAA)
    const ownedProvs = this.getOwnedProvinces(r.id);
    const eco = this.getEconomyBreakdown(r.id);

    if (!r.bankrupt && r.gold > 140 && ownedProvs.length) {
      const buildProb = r.gold > 260 ? 0.55 : 0.28;
      if (Math.random() < buildProb) {
        // Pick best upgradeable province across ALL owned provinces (not just capital!)
        const sortedByDev = [...ownedProvs].sort((a, b) => b.dev - a.dev);
        const preferredOrder = (r.traits.includes('zealous') || r.gov === 'theocracy')
          ? ['market', 'church', 'barracks', 'castle']
          : ['market', 'barracks', 'castle', 'church'];
        let built = false;
        for (const p of sortedByDev) {
          for (const bKey of preferredOrder) {
            const c = this.getBuildingCost(r.id, p.id, bKey);
            if (c.ok) {
              this.buildInProvince(r.id, p.id, bKey);
              built = true;
              break;
            }
          }
          if (built) break;
        }
      }
    }

    if (!r.bankrupt && r.gold > (r.traits.includes('scholar') ? 140 : 210) && ownedProvs.length && Math.random() < 0.35) {
      const cheapest = [...ownedProvs].sort((a, b) => a.dev - b.dev)[0];
      if (cheapest) this.developProvince(r.id, cheapest.id);
    }

    const totalMaa = Object.values(r.maa).reduce((a, b) => a + b, 0);
    if (!r.bankrupt && r.gold > 200 && eco.net > 2.5 && totalMaa < Math.min(10, ownedProvs.length * 2 + 2) && Math.random() < 0.20) {
      const maaChoice = (r.maa.bombards || 0) === 0 ? 'bombards' : pick(['knights', 'archers', 'pikemen']);
      this.recruitMaa(r.id, maaChoice);
    }

    // Laws
    if (r.prestige > 360 && r.crownAuth < 2 && facPow < 30) {
      this.changeLaw(r.id, 'crownAuth', r.crownAuth + 1);
    }

    // 4. Trait-Driven Diplomacy, Schemes & Opportunistic Wars
    const desiredAllies = (r.traits.includes('diplomat') || r.traits.includes('gregarious')) ? 3 : 2;
    if (r.allies.length < desiredAllies && Math.random() < 0.12) {
      const cands = Object.values(this.state.realms).filter(o =>
        o.alive && o.id !== r.id && o.id !== this.state.playerId
        && !r.allies.includes(o.id) && !r.rivals.includes(o.id)
        && this.canArrangeMarriage(r.id, o.id).ok
      );
      if (cands.length) this.arrangeMarriage(r.id, pick(cands).id);
    }

    if (!r.bankrupt && (r.traits.includes('deceitful') || r.traits.includes('cruel')) && r.gold > 120 && r.schemes.length === 0 && Math.random() < 0.08) {
      const rival = (r.rivals || []).find(id => this.state.realms[id]?.alive);
      if (rival) this.startScheme(r.id, pick(['murder', 'dissent']), rival);
    }

    r.aiCooldown -= 1;
    if (r.aiCooldown > 0 || this.state.wars.length >= 6) return;
    r.aiCooldown = randInt(10, 26);

    const myStr = this.getTotalMilitaryStrength(r.id);
    const neighborProvs = this.getNeighborForeignProvinces(r.id);
    if (!neighborProvs.length) return;

    let bestTarget = null;
    for (const pid of neighborProvs) {
      const p = this.state.provinces[pid];
      const tr = this.state.realms[p.owner];
      if (!tr || !tr.alive || r.allies.includes(tr.id) || this.hasTruce(r.id, tr.id) || this._arePUPartners(r.id, tr.id)) continue;
      if (this.getRealmWars(tr.id).length >= 2) continue;
      const hasClaim = r.claims.includes(pid);
      const isDiffRel = r.religion !== tr.religion && r.piety >= 90;
      const isHighAE = tr.ae >= 38;
      if (!hasClaim && !isDiffRel && !isHighAE) continue;

      const enemyStr = this.getTotalMilitaryStrength(tr.id)
        + tr.allies.reduce((s, aid) => s + this.getTotalMilitaryStrength(aid) * 0.65, 0);
      if (myStr > enemyStr * 1.15 || (isHighAE && myStr > enemyStr * 0.85)) {
        const cb = hasClaim ? 'claim' : (isDiffRel ? 'holy' : 'nocb');
        if (this.canDeclareWar(r.id, tr.id, cb, pid).ok) {
          bestTarget = { defenderId: tr.id, provId: pid, cb };
          break;
        }
      }
    }

    if (bestTarget && Math.random() < 0.35) {
      this.declareWar(r.id, bestTarget.defenderId, bestTarget.cb, bestTarget.provId);
    } else if (!r.bankrupt && r.claims.length < 3 && r.schemes.length === 0 && r.gold > 100 && Math.random() < 0.22) {
      const pid = pick(neighborProvs);
      if (!r.allies.includes(this.state.provinces[pid].owner)) {
        this.startScheme(r.id, 'claim', pid);
      }
    }
  }

  _log(type, text) {
    const d = this.state.date;
    const ds = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    this.state.chronicle.unshift({ date: ds, type, text });
    if (this.state.chronicle.length > 60) this.state.chronicle.length = 60;
  }

  serialize() {
    return JSON.stringify({
      state: this.state,
      nextArmyId: this.nextArmyId,
      nextWarId: this.nextWarId,
      nextSchemeId: this.nextSchemeId,
      nextBattleId: this.nextBattleId,
      nextHookId: this.nextHookId,
    });
  }

  deserialize(jsonStr) {
    const obj = JSON.parse(jsonStr);
    this.state = obj.state;
    this.nextArmyId = obj.nextArmyId || 100;
    this.nextWarId = obj.nextWarId || 100;
    this.nextSchemeId = obj.nextSchemeId || 100;
    this.nextBattleId = obj.nextBattleId || 100;
    this.nextHookId = obj.nextHookId || 100;

    // Backfill newer fields cleanly for older saves
    if (!this.state._rev) {
      this.state._rev = { map: 0, economy: 0, panel: 0, wars: 0 };
    } else {
      this.state._rev.map = this.state._rev.map || 0;
      this.state._rev.economy = this.state._rev.economy || 0;
      this.state._rev.panel = this.state._rev.panel || 0;
      this.state._rev.wars = this.state._rev.wars || 0;
    }
    if (!this.state.civilWars) this.state.civilWars = [];
    if (!this.state.personalUnions) this.state.personalUnions = [];
    if (!this.state.firedEvents) this.state.firedEvents = {};
    if (!this.state.eventFlags) this.state.eventFlags = {};
    if (!this.state.hre) {
      this.state.hre = {
        emperorId: HRE_CONFIG.emperor,
        electors: [...HRE_CONFIG.electors],
        members: [...HRE_CONFIG.members],
        authority: 25,
        reforms: [],
        hereditary: false,
      };
    }
    for (const r of Object.values(this.state.realms || {})) {
      if (typeof r.warExhaustion !== 'number') r.warExhaustion = 0;
      if (typeof r.bankrupt !== 'boolean') r.bankrupt = false;
      if (!r.hooks) r.hooks = [];
      if (!r.lifestyle) r.lifestyle = { focus: 'diplomacy', xp: 0, perks: [] };
      for (const v of (r.vassals || [])) {
        if (!v.taxLevel) v.taxLevel = 'normal';
        if (!v.levyLevel) v.levyLevel = 'normal';
        if (typeof v.contractOp !== 'number') v.contractOp = 0;
      }
    }
    return this.state;
  }
}
