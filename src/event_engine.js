/**
 * EventEngine — Data-Driven Narrative & Chained Event Engine for CK1444 (Phase 3A)
 */

export class EventEngine {
  constructor(gameEngine, eventPacks = [], cultureAudioMap = null) {
    this.engine = gameEngine;
    this.cultureMap = cultureAudioMap;
    this.eventsById = new Map();
    this.entryEvents = [];
    for (const pack of (eventPacks || [])) {
      for (const ev of (pack.events || [])) {
        this.eventsById.set(ev.id, ev);
        if (ev.entryPoint) this.entryEvents.push(ev);
      }
    }
    this.reset();
    this._onChange = null;
  }

  reset() {
    this.activeEvent = null; // { def, actors, title, body, options }
    this.queue = [];
    this.scheduledEvents = []; // [{ eventId, dueDay, chainId }]
    this.flags = new Set();
    this.chainActors = new Map(); // chainId -> { alias: actorObj }
    this.cooldownUntil = new Map(); // eventId -> dayNumber
    this.firedForRuler = new Set(); // `${rulerName}:${eventId}`
    this.historyCount = 0;
    this.dayCounter = 0;
  }

  onChange(fn) {
    this._onChange = fn;
  }

  _emit() {
    if (typeof this._onChange === 'function') {
      try { this._onChange(this.getState()); } catch (_) {}
    }
  }

  _getPlayerRealm() {
    const s = this.engine?.state;
    return s ? s.realms[s.playerId] : null;
  }

  _resolveActorSource(alias, spec, resolvedMap, chainId) {
    const r = this._getPlayerRealm();
    if (!r) return null;
    const excludedIds = new Set((spec.excludeAliases || []).map(a => resolvedMap[a]?.id).filter(Boolean));
    const vassals = r.vassals || [];

    if (spec.source === 'inherit_from_chain') {
      const saved = chainId ? this.chainActors.get(chainId)?.[alias] : null;
      if (saved) {
        if (saved.anonymous) return saved;
        const stillExists = saved.isVassal ? vassals.some(v => v.id === saved.id) : true;
        if (stillExists) return saved;
      }
      if (spec.onInvalid === 'fallback_anonymous') {
        return { id: `anon_${alias}`, name: '匿名宮廷官員', title: '宮廷官員', isVassal: false, anonymous: true };
      }
      return null;
    }

    if (spec.source === 'councilor_steward' || spec.source === 'councilor_spymaster') {
      const preferredIdx = spec.source === 'councilor_steward' ? 0 : 1;
      const candidates = vassals.filter(v => !excludedIds.has(v.id));
      const picked = candidates[preferredIdx] || candidates[0];
      if (picked) {
        return {
          id: picked.id,
          name: `${picked.title}・${picked.name}`,
          rawName: picked.name,
          title: spec.source === 'councilor_steward' ? '財政總管' : '間諜總管',
          isVassal: true,
          anonymous: false,
        };
      }
      if (spec.onInvalid === 'fallback_anonymous') {
        return {
          id: `anon_${alias}`,
          name: spec.source === 'councilor_spymaster' ? '匿名密探首領' : '宮廷帳房書記',
          title: spec.source === 'councilor_spymaster' ? '間諜總管' : '財政總管',
          isVassal: false,
          anonymous: true,
        };
      }
      return null;
    }
    return null;
  }

  _resolveActors(def) {
    const resolved = {};
    const specs = def.actors || {};
    for (const [alias, spec] of Object.entries(specs)) {
      const actor = this._resolveActorSource(alias, spec, resolved, def.chainId);
      if (!actor) return null;
      resolved[alias] = actor;
    }
    if (def.chainId) {
      const prev = this.chainActors.get(def.chainId) || {};
      this.chainActors.set(def.chainId, { ...prev, ...resolved });
    }
    return resolved;
  }

  _interpolate(text, actors) {
    if (!text) return '';
    const r = this._getPlayerRealm();
    return String(text)
      .replace(/\{\{realm\.name\}\}/g, r?.name || '王國')
      .replace(/\{\{actor\.([a-zA-Z0-9_]+)\.name\}\}/g, (_, alias) => actors?.[alias]?.name || '宮廷大臣');
  }

  _findHook(r, targetId, minStrength = 'weak', readyOnly = true) {
    if (!r || !targetId) return null;
    const hk = (r.hooks || []).find(h => h.targetId === targetId);
    if (!hk) return null;
    if (minStrength === 'strong' && hk.type !== 'strong') return null;
    if (readyOnly && (hk.cooldownDays || 0) > 0) return null;
    return hk;
  }

  evaluateRequirement(req, actors = {}) {
    if (!req) return true;
    const s = this.engine?.state;
    const r = this._getPlayerRealm();
    if (!s || !r) return false;

    const year = s.date?.year || 1444;
    if (req.minYear != null && year < req.minYear) return false;
    if (req.maxYear != null && year > req.maxYear) return false;
    if (req.governments && !req.governments.includes(r.gov)) return false;
    if (req.isAtWar != null) {
      const atWar = (s.wars || []).some(w => w.attackers.includes(r.id) || w.defenders.includes(r.id));
      if (atWar !== req.isAtWar) return false;
    }
    if (req.minGold != null && r.gold < req.minGold) return false;
    if (req.maxGold != null && r.gold > req.maxGold) return false;
    if (req.minPrestige != null && r.prestige < req.minPrestige) return false;
    if (req.councilTask) {
      const { role, taskId, minDaysActive } = req.councilTask;
      if (r.council?.[role] !== taskId) return false;
      const days = r.councilDays?.[role] || 0;
      if (minDaysActive != null && days < minDaysActive) return false;
    }
    if (req.hasFlags && !req.hasFlags.every(f => this.flags.has(f))) return false;
    if (req.notFlags && req.notFlags.some(f => this.flags.has(f))) return false;
    if (req.hasAnyFlag && !req.hasAnyFlag.some(f => this.flags.has(f))) return false;
    if (req.hasHookOn) {
      const actor = actors[req.hasHookOn.actor];
      if (!actor || !this._findHook(r, actor.id, req.hasHookOn.minStrength || 'weak', req.hasHookOn.readyOnly !== false)) {
        return false;
      }
    }
    return true;
  }

  _buildActivePayload(def, actors) {
    const p = def.presentation || {};
    const options = (def.options || []).map(opt => {
      const unlocked = this.evaluateRequirement(opt.requirement, actors);
      const visible = unlocked || opt.showWhenLocked !== false;
      return {
        id: opt.id,
        label: this._interpolate(opt.label, actors),
        badge: opt.badge || 'default',
        flavorText: this._interpolate(opt.flavorText || '', actors),
        tooltip: this._interpolate(opt.tooltip || '', actors),
        unlocked,
        visible,
        lockedHint: opt.lockedHint || '',
        raw: opt,
      };
    }).filter(o => o.visible);

    return {
      id: def.id,
      chainId: def.chainId || null,
      act: def.act || 1,
      theme: p.theme || 'court',
      title: this._interpolate(p.title || '', actors),
      body: this._interpolate(p.body || '', actors),
      portraitActor: p.portraitActor ? actors[p.portraitActor] || null : null,
      secondaryActor: p.secondaryActor ? actors[p.secondaryActor] || null : null,
      actors,
      options,
      def,
    };
  }

  triggerEventById(eventId, options = {}) {
    const def = this.eventsById.get(eventId);
    if (!def) return { ok: false, msg: `找不到事件 ${eventId}` };
    const actors = this._resolveActors(def);
    if (!actors) return { ok: false, msg: `事件 ${eventId} 角色解析失敗` };

    const payload = this._buildActivePayload(def, actors);
    if (this.activeEvent && !options.forceImmediate) {
      this.queue.push(payload);
    } else {
      this.activeEvent = payload;
    }
    const r = this._getPlayerRealm();
    if (def.cooldownDays) this.cooldownUntil.set(def.id, this.dayCounter + def.cooldownDays);
    if (def.oncePerRuler && r) this.firedForRuler.add(`${r.ruler}:${def.id}`);
    this.historyCount += 1;
    this._emit();
    return { ok: true, event: payload };
  }

  chooseOption(optionId) {
    if (!this.activeEvent) return { ok: false, msg: '目前沒有開啟的事件' };
    const opt = this.activeEvent.options.find(o => o.id === optionId);
    if (!opt) return { ok: false, msg: '找不到對應選項' };
    if (!opt.unlocked) return { ok: false, msg: opt.lockedHint || '尚未滿足選項條件' };

    const s = this.engine.state;
    const r = this._getPlayerRealm();
    const actors = this.activeEvent.actors;
    const rawOpt = opt.raw;

    for (const ef of (rawOpt.effects || [])) {
      if (ef.type === 'addGold') {
        r.gold += ef.amount;
      } else if (ef.type === 'addPrestige') {
        r.prestige = Math.max(0, r.prestige + ef.amount);
      } else if (ef.type === 'addOpinion') {
        const actor = actors[ef.actor];
        const v = actor && (r.vassals || []).find(x => x.id === actor.id);
        if (v) v.opinion = Math.max(-100, Math.min(100, (v.opinion || 0) + ef.amount));
      } else if (ef.type === 'grantHook') {
        const actor = actors[ef.actor];
        if (actor) {
          r.hooks = r.hooks || [];
          const idx = r.hooks.findIndex(h => h.targetId === actor.id);
          const entry = {
            targetId: actor.id,
            targetName: actor.rawName || actor.name,
            targetIsVassal: Boolean(actor.isVassal),
            type: ef.strength === 'strong' ? 'strong' : 'weak',
            reason: ef.reason || '宮廷把柄',
            cooldownDays: 0,
          };
          if (idx >= 0) r.hooks[idx] = entry;
          else r.hooks.push(entry);
        }
      } else if (ef.type === 'consumeHook') {
        const actor = actors[ef.actor];
        if (actor && r.hooks) {
          const idx = r.hooks.findIndex(h => h.targetId === actor.id);
          if (idx >= 0) {
            if (r.hooks[idx].type === 'strong') r.hooks[idx].type = 'weak';
            else r.hooks.splice(idx, 1);
          }
        }
      } else if (ef.type === 'setFlag') {
        this.flags.add(ef.flag);
      } else if (ef.type === 'clearFlag') {
        this.flags.delete(ef.flag);
      } else if (ef.type === 'addRealmModifier') {
        r.realmModifiers = r.realmModifiers || [];
        r.realmModifiers = r.realmModifiers.filter(m => m.id !== ef.id);
        r.realmModifiers.push({
          id: ef.id,
          label: ef.label,
          stat: ef.stat,
          amount: ef.amount,
          remainingDays: ef.durationDays || 180,
        });
      } else if (ef.type === 'logChronicle') {
        const txt = this._interpolate(ef.text, actors);
        if (typeof this.engine._log === 'function') {
          this.engine._log(ef.category || 'intrigue', txt);
        }
      }
    }

    if (rawOpt.nextEventId) {
      const [minD, maxD] = Array.isArray(rawOpt.delayDays) ? rawOpt.delayDays : [15, 30];
      const delay = minD + Math.floor(Math.random() * Math.max(1, maxD - minD + 1));
      this.scheduledEvents.push({
        eventId: rawOpt.nextEventId,
        dueDay: this.dayCounter + delay,
        chainId: this.activeEvent.chainId,
      });
    }

    if (typeof this.engine._bumpRev === 'function') {
      this.engine._bumpRev('economy', 'panel');
    }

    this.activeEvent = this.queue.length > 0 ? this.queue.shift() : null;
    this._emit();
    return { ok: true };
  }

  onDayTick() {
    this.dayCounter += 1;
    // Check scheduled events
    const due = [];
    const remain = [];
    for (const item of this.scheduledEvents) {
      if (item.dueDay <= this.dayCounter) due.push(item);
      else remain.push(item);
    }
    this.scheduledEvents = remain;
    for (const item of due) {
      const def = this.eventsById.get(item.eventId);
      if (def && this.evaluateRequirement(def.trigger)) {
        this.triggerEventById(item.eventId);
      }
    }

    // Weekly weighted check for entryPoint events
    if (this.dayCounter % 7 === 0 && !this.activeEvent) {
      const r = this._getPlayerRealm();
      if (!r) return;
      const eligible = this.entryEvents.filter(ev => {
        if ((this.cooldownUntil.get(ev.id) || 0) > this.dayCounter) return false;
        if (ev.oncePerRuler && this.firedForRuler.has(`${r.ruler}:${ev.id}`)) return false;
        return this.evaluateRequirement(ev.trigger);
      });
      if (eligible.length > 0 && Math.random() < 0.12) {
        const totalW = eligible.reduce((s, e) => s + (e.weight || 10), 0);
        let roll = Math.random() * totalW;
        for (const ev of eligible) {
          roll -= (ev.weight || 10);
          if (roll <= 0) {
            this.triggerEventById(ev.id);
            break;
          }
        }
      }
    }
  }

  flushScheduledEvents() {
    if (!this.scheduledEvents.length) return { ok: false, count: 0 };
    const next = this.scheduledEvents.shift();
    this.dayCounter = Math.max(this.dayCounter, next.dueDay);
    const res = this.triggerEventById(next.eventId);
    return { ok: res.ok, triggered: next.eventId };
  }

  getState() {
    const r = this._getPlayerRealm();
    return {
      activeEvent: this.activeEvent ? {
        id: this.activeEvent.id,
        title: this.activeEvent.title,
        act: this.activeEvent.act,
        actors: this.activeEvent.actors,
      } : null,
      queueLength: this.queue.length,
      scheduledEvents: this.scheduledEvents.map(x => ({ ...x })),
      flags: [...this.flags],
      realmModifiers: (r?.realmModifiers || []).map(m => ({ ...m })),
      historyCount: this.historyCount,
    };
  }
}
