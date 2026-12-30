/**
 * AudioDirector — Dynamic Cultural BGM System for CK1444
 * Pure file:// compatible (dual HTMLAudioElement Deck A / Deck B, zero fetch/decodeAudioData).
 */

const AUDIO_STORE = (() => {
  const mem = {};
  let ls = null;
  try { ls = window.localStorage; ls.getItem('__t'); } catch (_) { ls = null; }
  return {
    get: (k) => { try { return ls ? ls.getItem(k) : (k in mem ? mem[k] : null); } catch (_) { return k in mem ? mem[k] : null; } },
    set: (k, v) => { try { if (ls) { ls.setItem(k, String(v)); return; } } catch (_) {} mem[k] = String(v); },
  };
})();

export class AudioDirector {
  constructor(cultureMap) {
    this.map = cultureMap || { pools: { default: { label: '預設', realms: [], peace: [], war: [] } } };
    this.realmToRegion = new Map();
    const pools = this.map.pools || {};
    for (const [regKey, cfg] of Object.entries(pools)) {
      for (const rid of (cfg.realms || [])) {
        this.realmToRegion.set(rid, regKey);
      }
    }

    const savedMuted = AUDIO_STORE.get('ck1444_bgm_muted');
    const savedVol = parseFloat(AUDIO_STORE.get('ck1444_bgm_vol'));
    this.muted = savedMuted === '1';
    this.volume = Number.isFinite(savedVol) ? Math.min(1, Math.max(0, savedVol)) : 0.45;

    this.unlocked = false;
    this.introSuspended = false;
    this.state = 'idle'; // idle | playing | fading | silence | muted
    this.activeRegion = 'default';
    this.mood = 'peace'; // peace | war
    this.currentTrack = null;
    this.inSilenceGap = false;

    this._fadeMs = 1500;
    this._debounceMs = 600;
    this._debounceTimer = null;
    this._silenceTimer = null;
    this._fadeRaf = 0;
    this._onChange = null;
    this._lastTrackByKey = new Map();

    // Dual-deck HTMLAudioElement (pure file:// compatible)
    this._decks = [this._createDeck(), this._createDeck()];
    this._activeIdx = 0;
  }

  _createDeck() {
    try {
      const a = new Audio();
      a.preload = 'none';
      a.loop = false;
      a.volume = 0;
      a.addEventListener('ended', () => this._handleTrackEnded(a));
      a.addEventListener('error', () => this._handleDeckError(a));
      return a;
    } catch (_) {
      return null;
    }
  }

  onChange(fn) {
    this._onChange = fn;
  }

  _emit() {
    if (typeof this._onChange === 'function') {
      try { this._onChange(this.getState()); } catch (_) {}
    }
  }

  resolveRegion(realmId) {
    if (!realmId) return 'default';
    return this.realmToRegion.get(realmId) || 'default';
  }

  getRegionLabel(regionKey = this.activeRegion) {
    return this.map.pools?.[regionKey]?.label || '預設';
  }

  resolveTrackPool(regionKey, mood) {
    const pools = this.map.pools || {};
    const reg = pools[regionKey] || pools.default || { peace: [], war: [] };
    if (mood === 'war' && Array.isArray(reg.war) && reg.war.length > 0) return reg.war;
    if (Array.isArray(reg.peace) && reg.peace.length > 0) return reg.peace;
    const def = pools.default || { peace: [], war: [] };
    if (mood === 'war' && Array.isArray(def.war) && def.war.length > 0) return def.war;
    return Array.isArray(def.peace) ? def.peace : [];
  }

  _pickNextTrack(regionKey, mood) {
    const pool = this.resolveTrackPool(regionKey, mood);
    if (!pool.length) return null;
    if (pool.length === 1) return pool[0];
    const key = `${regionKey}:${mood}`;
    const last = this._lastTrackByKey.get(key);
    const candidates = pool.filter(t => t !== last);
    const list = candidates.length ? candidates : pool;
    const picked = list[Math.floor(Math.random() * list.length)];
    this._lastTrackByKey.set(key, picked);
    return picked;
  }

  unlock(startPlayback = true) {
    if (!this.unlocked) this.unlocked = true;
    if (startPlayback && !this.muted && !this.inSilenceGap && !this.introSuspended) {
      this._scheduleSwitch(true);
    } else {
      this._emit();
    }
  }

  setIntroSuspended(flag) {
    this.introSuspended = Boolean(flag);
    if (this.introSuspended) {
      if (this._debounceTimer) { clearTimeout(this._debounceTimer); this._debounceTimer = null; }
      this._clearSilenceTimer();
      for (const d of this._decks) {
        if (d) { try { d.pause(); d.volume = 0; } catch (_) {} }
      }
      if (!this.muted) this.state = 'idle';
      this._emit();
    } else if (this.unlocked && !this.muted && !this.inSilenceGap) {
      this._scheduleSwitch(true);
    }
  }

  setContext(realmId, mood = 'peace') {
    const nextRegion = this.resolveRegion(realmId);
    const nextMood = mood === 'war' ? 'war' : 'peace';
    const changed = nextRegion !== this.activeRegion || nextMood !== this.mood;
    this.activeRegion = nextRegion;
    this.mood = nextMood;
    if (!changed) return;
    this._emit();
    if (!this.unlocked || this.muted || this.introSuspended) return;
    this._scheduleSwitch(false);
  }

  _scheduleSwitch(immediate = false) {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    const run = () => {
      this._debounceTimer = null;
      if (!this.unlocked || this.muted || this.introSuspended) return;
      this._clearSilenceTimer();
      this.inSilenceGap = false;
      const track = this._pickNextTrack(this.activeRegion, this.mood);
      if (!track) {
        this.state = 'idle';
        this.currentTrack = null;
        this._emit();
        return;
      }
      if (track === this.currentTrack && this.state === 'playing') return;
      this._crossfadeTo(track);
    };
    if (immediate) run();
    else this._debounceTimer = setTimeout(run, this._debounceMs);
  }

  _crossfadeTo(trackPath) {
    const oldDeck = this._decks[this._activeIdx];
    const nextIdx = 1 - this._activeIdx;
    const newDeck = this._decks[nextIdx];
    this._activeIdx = nextIdx;
    this.currentTrack = trackPath;

    if (!newDeck) {
      this.state = 'idle';
      this._emit();
      return;
    }

    if (this._fadeRaf) {
      cancelAnimationFrame(this._fadeRaf);
      this._fadeRaf = 0;
    }

    try {
      newDeck.src = trackPath;
      newDeck.currentTime = 0;
      newDeck.volume = 0;
      const p = newDeck.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Silently handle autoplay block or missing local file
          this.state = 'idle';
          this._emit();
        });
      }
    } catch (_) {
      this.state = 'idle';
      this._emit();
      return;
    }

    const startVolOld = oldDeck ? oldDeck.volume : 0;
    const targetVol = this.muted ? 0 : this.volume;
    const t0 = performance.now();
    this.state = 'fading';
    this._emit();

    const step = (now) => {
      const k = Math.max(0, Math.min(1, (now - t0) / this._fadeMs));
      if (oldDeck) oldDeck.volume = Math.max(0, Math.min(1, startVolOld * (1 - k)));
      if (newDeck) newDeck.volume = Math.max(0, Math.min(1, (this.muted ? 0 : this.volume) * k));
      if (k < 1) {
        this._fadeRaf = requestAnimationFrame(step);
      } else {
        this._fadeRaf = 0;
        if (oldDeck) {
          try { oldDeck.pause(); oldDeck.currentTime = 0; } catch (_) {}
        }
        this.state = this.muted ? 'muted' : 'playing';
        this._emit();
      }
    };
    this._fadeRaf = requestAnimationFrame(step);
  }

  _handleTrackEnded(deck) {
    if (deck !== this._decks[this._activeIdx]) return;
    this._enterSilenceGap();
  }

  _handleDeckError(deck) {
    // Missing MP3 or decode error: silently fall back to idle without throwing
    if (deck === this._decks[this._activeIdx]) {
      this.state = 'idle';
      this._emit();
    }
  }

  _clearSilenceTimer() {
    if (this._silenceTimer) {
      clearTimeout(this._silenceTimer);
      this._silenceTimer = null;
    }
  }

  _enterSilenceGap() {
    this._clearSilenceTimer();
    this.inSilenceGap = true;
    this.state = 'silence';
    this._emit();
    const gapMs = 4000 + Math.floor(Math.random() * 4001); // 4-8s silence gap
    this._silenceTimer = setTimeout(() => {
      this._silenceTimer = null;
      this.inSilenceGap = false;
      if (!this.unlocked || this.muted) {
        this.state = this.muted ? 'muted' : 'idle';
        this._emit();
        return;
      }
      const next = this._pickNextTrack(this.activeRegion, this.mood);
      if (next) this._crossfadeTo(next);
      else { this.state = 'idle'; this._emit(); }
    }, gapMs);
  }

  simulateTrackEnded() {
    const active = this._decks[this._activeIdx];
    if (active) {
      try { active.pause(); } catch (_) {}
    }
    this._enterSilenceGap();
    return this.getState();
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    AUDIO_STORE.set('ck1444_bgm_muted', this.muted ? '1' : '0');
    if (this.muted) {
      this._clearSilenceTimer();
      this.inSilenceGap = false;
      for (const d of this._decks) {
        if (d) { try { d.pause(); d.volume = 0; } catch (_) {} }
      }
      this.state = 'muted';
    } else {
      if (this.unlocked) this._scheduleSwitch(true);
      else this.state = 'idle';
    }
    this._emit();
  }

  toggleMute() {
    this.setMuted(!this.muted);
  }

  setVolume(val) {
    const v = Math.min(1, Math.max(0, Number(val)));
    if (!Number.isFinite(v)) return;
    this.volume = v;
    AUDIO_STORE.set('ck1444_bgm_vol', v.toFixed(2));
    const active = this._decks[this._activeIdx];
    if (active && !this.muted && this.state === 'playing') {
      active.volume = this.volume;
    }
    if (this.volume > 0 && this.muted) {
      this.setMuted(false);
      return;
    }
    this._emit();
  }

  getState() {
    const trackName = this.currentTrack ? this.currentTrack.split('/').pop() : null;
    return {
      unlocked: this.unlocked,
      state: this.state,
      activeRegion: this.activeRegion,
      regionLabel: this.getRegionLabel(this.activeRegion),
      mood: this.mood,
      currentTrack: trackName,
      muted: this.muted,
      volume: this.volume,
      inSilenceGap: this.inSilenceGap,
    };
  }
}
