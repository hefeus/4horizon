// leveling.js (lang-79): the model behind the Leveling tool (the button beside Analyzer in the top bar). For one Pokémon it works out, hunt by hunt, how many hits a
// kill takes, how many kills an hour that makes and so how much Pokémon XP an hour, and ranks the hunts. Solo play, Pokémon XP only (no money, no loot), the
// trainer level is not a limit, fainting is not weighed.
//
// It is the model of the owner's hunt guide (poke-horizon-hunt-guide.md), with every number taken from the game's own data (hunt-data.js, built from the game's
// data module by tools/build-hunts.mjs) instead of written in:
//   - stats:     HP and Speed round((base + 2·IV) × L/100 × quality^0.95), the others ^0.8; a shiny ×1.063 on every stat
//   - wild:      the species' hunt level, IV 16 (growth), quality 1; battle HP = HP stat × 12 × wild.hpMultiplier (× wild.levelHp for the lowest levels)
//   - damage:    ((2L/5 + 2) × power × A/D / 50 + 2) × STAB × type × level advantage × player damage scale / wild defense × average roll × average crit
//   - type:      the chart multiplied over both defending types, then stretched: ×m above 1 → 1 + amplification × (m − 1), below 1 → m / amplification, 0 → immuneRaw first
//   - moves:     the game's own list (lang-82): the most recent 16 damaging moves learned up to the level, its first own-type move counting as learned at
//                Lv 1 (+ its TMs, at the TM's own power, their cooldown from that power), cooldown × moves.cooldownScale
//   - choice:    a super-effective move first, then neutral, then resisted; damage breaks ties; a better-group move coming off cooldown within 4 s is waited for
//   - speed:     one attack every attackIntervalMaxMs − (max − min) × min(1, Spe / attackIntervalFastestSpe) ms; ~4 s walking between two kills
//   - XP a kill: killXpCurve.fixedKillXp by the HUNT's level (in between: straight line; below the first point: in proportion), × highLevelCut from its level on
//   - XP / hour: kills/h × XP a kill. lang-82: the XP of a kill as the game counts it, rounded down at each step: × (1 + VIP + the other shared bonuses
//                + Prey on its species), then × the tipo do dia bonus, then × the bestiary bonus of the species, then × the gym bonus
//   - kills / h: lang-82: the hunts shown are simulated on their own map (field-sim.js: the walk, the chase, the move ranges, as the game plays them);
//                the others (and the order before the simulation is done) come from the quick estimate above with a 3.6 s walk between kills
// Works in the window (window.LEVELING) and in Node (require), for the tests. No game request is ever made: everything comes from hunt-data.js.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LEVELING = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const BATTLE_HP = 12;                 // battle HP = HP stat × 12 (the game's code)
  const SHINY = 1.063;
  const WALK_MS = 3600;                 // lang-81: walking from one kill to the next with no speed boost, until the account's own is measured (owner's Gliscor on Bosque dos Nuzleaf,
                                        // 2026-12-08: 726 kills/h solo, 4.96 s a kill − 1.32 s for its one hit). The game respawns 8 wild 12–20 tiles away on EVERY hunt
                                        // (cfg.population), so the walk is about the same everywhere; a speed boost divides it (706 ms a tile ÷ (1 + bonus), the game's code)
  const DEFER_MS = 4000;                // a better-group move this close to coming off cooldown is waited for
  const KILL_RATE = 1.384;              // the guide's old correction of the kill rate (most likely measured with a speed boost on): no longer applied (lang-81); kept for the check against the guide
  const KILLS = 60;                     // kills simulated per wild species (cooldowns carry over from one kill to the next)
  const MAX_HITS = 400;                 // a kill that takes more hits than this: the hunt is out of reach (it is left out)
  const WINDOW_BELOW = 430, WINDOW_ABOVE = 60;          // hunts looked at: from the Pokémon's level − 430 to its level + 60 (the guide's window)

  // lang-82: the hunt simulation (field-sim.js: window.FIELD_SIM, or require in Node)
  const FSIM = typeof FIELD_SIM !== 'undefined' ? FIELD_SIM : (typeof require === 'function' ? (() => { try { return require('./field-sim'); } catch (e) { return null; } })() : null);

  function make(D) {
    if (!D || !D.cfg || !D.species || !D.hunts) throw new Error('leveling: no hunt data');
    const cfg = D.cfg, C = cfg.combat || {}, W = cfg.wild || {}, MV = cfg.moves || {}, chart = cfg.typeChart || {}, TMC = cfg.tm || {};
    const curve = cfg.killXpCurve || {}, fixed = (curve.fixedKillXp || []).slice().sort((a, b) => a.level - b.level);
    const amp = C.typeAmplification || 1.5, immune = C.immuneRawMultiplier === undefined ? 0.25 : C.immuneRawMultiplier;
    const perLv = C.levelAdvantagePerLevel === undefined ? 0.04 : C.levelAdvantagePerLevel, advMin = C.levelAdvantageMin || 0.5, advMax = C.levelAdvantageMax || 2;
    const scale = (C.playerDamageScale || 10) / (W.defenseMultiplier || 7.7);
    const roll = (1 + (C.randomMin === undefined ? 0.85 : C.randomMin)) / 2, crit = 1 + (C.critChance || 0) * ((C.critMultiplier || 1) - 1);
    const stab = C.stab || 1.5, cdScale = MV.cooldownScale === undefined ? 0.15 : MV.cooldownScale, maxMoves = MV.maxActive || 16;
    const ivMax = MV.attackIntervalMaxMs || 1800, ivMin = MV.attackIntervalMinMs || 900, ivSpe = MV.attackIntervalFastestSpe || 5000;
    const wildIv = W.growth === undefined ? 16 : W.growth, wildQ = W.quality || 1, wildHp = W.hpMultiplier || 5;
    const daily = cfg.dailyTypes || {}, dailyBonus = daily.xpBonus === undefined ? 0.25 : daily.xpBonus, dailyLoot = daily.lootChanceBonus === undefined ? 0.25 : daily.lootChanceBonus;
    const itemAt = {}; (D.dropItems || []).forEach((it, i) => { itemAt[it[0]] = i; });
    // Gold mode: the gold one kill brings = its coins (the region's range for the hunt's level, its middle) + its loot sold to the NPC (lang-82: every drop,
    // Adupoke and Pelo de Eevee left out; the tipo do dia's +25% loot chance on the day's hunts) + its captures sold, less the balls (auto-catch: one ball a kill). A ball catches with
    // baseCatchChance x its catchRate; each ball that fails adds its value to the species' meter, and the catch is sure when the meter reaches the Pokémon's
    // price: balls a capture = (1 - (1 - p)^N) / p with N = price / ball value (rounded up). A Luxury Ball costs diamonds: $0 of gold.
    const baseCatch = (cfg.capture && cfg.capture.baseCatchChance) || 0.001, balls = {}; (D.balls || []).forEach(b => { balls[b.id] = b; });
    // (lang-79: as the account plays: ballId null = auto-catch off, no captures and no balls; only = the species auto-catch is limited to, the others are not thrown at)
    function captureOf(h, ballId, only) {
      if (ballId === null) return { perKill: 0, gold: 0 };
      const b = balls[ballId] || balls['ultra-ball']; if (!b) return { perKill: 0, gold: 0 };
      const p = Math.min(1, baseCatch * (b.catchRate || 1)), cost = b.diamonds ? 0 : (b.price || 0);
      let per = 0, gold = 0;
      h.ids.forEach((id, i) => {
        if (only && only.indexOf(id) < 0) return;
        const price = Array.isArray(h.sells) ? Number(h.sells[i]) || 0 : 0;
        if (price <= 0 || !(b.captureValue > 0)) { gold -= cost; return; }
        const n = Math.ceil(price / b.captureValue), ballsEach = (1 - Math.pow(1 - p, n)) / p;
        per += 1 / ballsEach; gold += price / ballsEach - cost;
      });
      return { perKill: per / h.ids.length, gold: gold / h.ids.length };
    }
    // one item in a hunt: its chance a kill and how many drop a kill on average (a hunt of several species: each species as often)
    function dropOf(h, idx) {
      let chance = 0, per = 0, any = false;
      for (const id of h.ids) { const sp = D.species[id]; for (const d of (sp && sp.d) || []) if (d[0] === idx) { any = true; chance += d[1] / 1e5; per += d[1] / 1e5 * (d[2] + d[3]) / 2; } }
      return any ? { chance: chance / h.ids.length, per: per / h.ids.length } : null;
    }
    const tmById = {}, tmByMove = {};
    (D.tms || []).forEach(t => { const o = { id: t[0], move: t[1], type: t[2], cat: t[3], power: t[4] }; tmById[o.id] = o; tmByMove[o.move] = o; });

    // the type multiplier of a move of type t against the types dT, amplified as the game does
    function eff(t, dT) {
      let m = 1;
      for (const x of dT || []) { const v = chart[t] && chart[t][x]; m *= v === undefined ? 1 : v; }
      if (m === 0) m = immune;
      return m > 1 ? 1 + amp * (m - 1) : (m < 1 ? m / amp : 1);
    }
    const lvAdv = (a, b) => Math.min(advMax, Math.max(advMin, 1 + perLv * (a - b)));
    // the XP of one kill at a hunt of level L (before any bonus)
    // lang-82: the game's own table (cfg.killXpTable, built by tools/build-hunts.mjs): the value of the highest hunt level at or below L
    const XPT = Array.isArray(cfg.killXpTable) && cfg.killXpTable.length ? cfg.killXpTable : null;
    function xpFor(L) {
      if (XPT) { let x = 0; for (const e of XPT) { if (e[0] > L) break; x = e[1]; } return x || XPT[0][1]; }
      if (!fixed.length) return 0;
      let x;
      if (L <= fixed[0].level) x = fixed[0].xp * L / fixed[0].level;
      else {
        const i = fixed.findIndex(p => p.level >= L);
        if (i < 0) x = fixed[fixed.length - 1].xp;
        else { const a = fixed[i - 1], b = fixed[i]; x = a.xp + (b.xp - a.xp) * (L - a.level) / (b.level - a.level); }
      }
      const cut = curve.highLevelCut;
      return x * (cut && L >= cut.fromHuntLevel ? cut.multiplier : 1);
    }
    // the stats of a Pokémon of a species at a level, with its IVs (growth) and quality
    function statsOf(id, L, quality, growth, shiny) {
      const sp = D.species[id]; if (!sp) return null;
      const q = Number(quality) > 0 ? Number(quality) : 1, g = growth || {}, o = {};
      STATS.forEach((k, i) => { const e = (k === 'hp' || k === 'spe') ? 0.95 : 0.8, iv = Number(g[k]) || 0; o[k] = Math.round((sp.b[i] + 2 * iv) * L / 100 * Math.pow(q, e) * (shiny ? SHINY : 1)); });
      return o;
    }
    const wilds = {};
    function wildOf(id) {
      if (wilds[id]) return wilds[id];
      const sp = D.species[id]; if (!sp) return null;
      const L = sp.h || 1, o = {};
      STATS.forEach((k, i) => { o[k] = Math.round((sp.b[i] + 2 * wildIv) * L / 100 * wildQ); });
      const band = (W.levelHp || []).find(b => L >= b.minLevel && L <= b.maxLevel);
      return (wilds[id] = { id: id, L: L, o: o, types: sp.t, hp: o.hp * BATTLE_HP * wildHp * (band ? band.multiplier : 1) });
    }
    // a TM as the game records it on a Pokémon: its id ("tm-take-down"), its move ("take-down"), or an object with one of them
    function tmOf(x) {
      if (x === null || x === undefined) return null;
      if (typeof x === 'string') return tmById[x] || tmByMove[x] || null;
      if (typeof x === 'object') { for (const k of ['id', 'tm', 'tmId', 'item', 'move', 'moveId']) { const r = typeof x[k] === 'string' ? tmOf(x[k]) : null; if (r) return r; } }
      return null;
    }
    function tmCooldown(power) {
      const list = TMC.cooldownByPower || []; let ms = list.length ? list[0][1] : 15000;
      list.forEach(p => { if (power >= p[0]) ms = p[1]; });
      return ms * cdScale;
    }
    // the moves a Pokémon uses at level L, as the game lists them (lang-82): its first damaging move of its own type counts as learned at Lv 1 (none: the
    // type's starter move); when Lv 1 has only basic moves (Tackle...), its first real damaging move is learned at Lv 1 too; then the most recent 16
    // damaging moves learned up to L, the newest first. Then its TMs.
    const dmgMove = id => { const m = D.moves[id]; return !!m && m[2] > 0; }, basic = id => (MV.basicMoves || []).indexOf(id) >= 0;
    function learnList(sp) {
      const l = (sp.l || []).map(e => ({ move: e[0], level: e[1], cd: e[2] }));
      const own = l.find(e => dmgMove(e.move) && sp.t.indexOf(D.moves[e.move][0]) >= 0);
      const first = own ? Object.assign({}, own, { level: 1 }) : { move: (MV.typeStarters || {})[sp.t[0]], level: 1, cd: MV.fallbackCooldownMs || 15000 };
      const rest = l.filter(e => e.move !== first.move), lv1 = rest.filter(e => e.level <= 1).concat([first]);
      const more = lv1.every(e => !dmgMove(e.move) || basic(e.move)) ? rest.find(e => e.level > 1 && !basic(e.move) && dmgMove(e.move)) : undefined;
      if (more) lv1.push(Object.assign({}, more, { level: 1 }));
      return lv1.concat(rest.filter(e => e.level > 1 && e.move !== (more && more.move)));
    }
    const moveOf = (id, cd, extra) => { const m = D.moves[id]; return Object.assign({ id: id, name: m[3], type: m[0], cat: m[1], power: m[2], cd: cd, range: m[4] === undefined ? null : m[4], line: m[5] === undefined ? null : m[5] }, extra || {}); };
    function movesOf(id, L, tms) {
      const sp = D.species[id]; if (!sp) return [];
      let list = []; const seen = {};
      for (const e of learnList(sp).reverse()) {
        if (e.level > L || seen[e.move]) continue; seen[e.move] = true;
        if (dmgMove(e.move)) list.push(moveOf(e.move, (e.cd === undefined ? MV.fallbackCooldownMs || 15000 : e.cd) * cdScale));
        if (list.length >= maxMoves) break;
      }
      const taught = (Array.isArray(tms) ? tms : []).map(tmOf).filter(Boolean);
      taught.forEach(t => { list = list.filter(m => m.id !== t.move); const m = D.moves[t.move]; list.push({ id: t.move, name: (m && m[3]) || t.move, type: t.type, cat: t.cat, power: t.power, cd: tmCooldown(t.power), tm: true, range: m && m[4] !== undefined ? m[4] : null, line: m && m[5] !== undefined ? m[5] : null }); });
      if (!list.length) { const f = MV.fallbackMove || 'tackle'; if (D.moves[f]) list.push(moveOf(f, (MV.fallbackCooldownMs || 15000) * cdScale)); }
      return list;
    }
    // a Pokémon ready for the simulation: { id, L, types, o (stats), moves }
    function pokemon(p) {
      const sp = D.species[p.speciesId]; if (!sp) return null;
      const L = Math.max(1, Math.round(Number(p.level) || 1));
      return { id: p.speciesId, name: sp.n, L: L, types: sp.t, o: p.stats || statsOf(p.speciesId, L, p.quality, p.growth, p.shiny), moves: movesOf(p.speciesId, L, p.tms) };
    }
    // the kill simulation: the average time a kill takes (with the walk) and the hits it needs
    function killSim(me, w, walk, n) {
      walk = walk === undefined ? WALK_MS : walk; n = n || KILLS;
      const ms = me.moves, interval = ivMax - (ivMax - ivMin) * Math.min(1, me.o.spe / ivSpe), ready = ms.map(() => -1e9);
      const grp = ms.map(m => { const e = eff(m.type, w.types); return e > 1 ? 2 : (e < 1 ? 0 : 1); });
      const dmg = ms.map(m => {
        const atk = m.cat === 'P' ? me.o.atk : me.o.spa, df = m.cat === 'P' ? w.o.def : w.o.spd;
        return ((2 * me.L / 5 + 2) * m.power * atk / Math.max(1, df) / 50 + 2) * (me.types.indexOf(m.type) >= 0 ? stab : 1) * eff(m.type, w.types) * lvAdv(me.L, w.L) * scale * roll * crit;
      });
      let t = 0, hits = 0;
      for (let k = 0; k < n; k++) {
        let hp = w.hp, h = 0;
        while (hp > 0) {
          let best = -1;
          for (let i = 0; i < ms.length; i++) if (ready[i] <= t && (best < 0 || grp[i] > grp[best] || (grp[i] === grp[best] && dmg[i] > dmg[best]))) best = i;
          let wait = null;
          for (let i = 0; i < ms.length; i++) if (ready[i] > t && ready[i] - t <= DEFER_MS && grp[i] > (best >= 0 ? grp[best] : -1)) wait = Math.min(wait === null ? 1e15 : wait, ready[i]);
          if (wait !== null) { t = wait; continue; }
          if (best < 0) { t = Math.min.apply(null, ready); continue; }
          hp -= dmg[best]; ready[best] = t + ms[best].cd; hits++; h++; t += interval;
          if (h > MAX_HITS) return null;
        }
        t += walk;
      }
      return { ms: t / n, hpk: hits / n };
    }
    // the game day's types (it changes at midnight in the game's time zone, Brasília) at a moment, and when it changes next
    function dayAt(when) {
      const at = when === undefined ? Date.now() : Number(when), tz = daily.timeZone || 'America/Sao_Paulo', sched = daily.schedule || [];
      let wd = null, h = 0, mi = 0, s = 0;
      try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(at));
        const get = k => (parts.find(x => x.type === k) || {}).value;
        wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')); h = Number(get('hour')) % 24; mi = Number(get('minute')); s = Number(get('second'));
      } catch (e) { wd = null; }
      if (wd === null || wd < 0) { const d = new Date(at - 3 * 3600e3); wd = (d.getUTCDay() + 6) % 7; h = d.getUTCHours(); mi = d.getUTCMinutes(); s = d.getUTCSeconds(); }          // (Brasília is UTC−3 all year)
      const next = at + ((24 - h) * 3600 - mi * 60 - s) * 1000 - (at % 1000);
      return { weekday: wd, types: (sched[wd] || []).slice(), next: next };
    }
    // lang-82: the XP of one kill as the game counts it (checked on real kills, 2026-12-06/08): the base × (1 + the shared bonuses), rounded down, then
    // × the tipo do dia, rounded down, then × the bestiary, rounded down, then × the gym, rounded down
    function xpOfKill(base, shared, day, dexShare, gymShare) {
      let x = Math.floor(Math.round(base) * shared + 1e-9);
      x = Math.floor(x * (1 + (day || 0)) + 1e-9);
      x = Math.floor(x * (1 + (dexShare || 0)) + 1e-9);
      return Math.floor(x * (1 + (gymShare || 0)) + 1e-9);
    }
    // lang-82: what field-sim.js needs to simulate one hunt for one Pokémon (plain data: it can go to a worker). null: the hunt has no map in the data.
    const FIELD = cfg.field || null, EXP = { hp: 0.95, atk: 0.8, def: 0.8, spa: 0.8, spd: 0.8, spe: 0.95 };
    function simWild(id) {
      const sp = D.species[id]; if (!sp) return null;
      const L = sp.h || 1, o = {};
      STATS.forEach((k, i) => { o[k] = Math.max(1, Math.round(L / 100 * (sp.b[i] + 2 * wildIv) * Math.pow(wildQ, EXP[k]))); });
      const band = (W.levelHp || []).find(b => L >= b.minLevel && L <= (b.maxLevel === undefined || b.maxLevel === null ? Infinity : b.maxLevel));
      const hp = Math.round(Math.max(24, Math.round(o.hp * BATTLE_HP)) * wildHp * (band ? band.multiplier : 1));
      return { id: Number(id), level: L, types: sp.t, stats: o, hp: hp, moves: (sp.w || []).filter(m => D.moves[m]).map(m => simMove(moveOf(m, 0))) };
    }
    const simMove = m => ({ id: m.id, type: m.type, category: m.cat === 'S' ? 'SPECIAL' : 'PHYSICAL', power: m.power, cooldownMs: m.cd, range: m.range === undefined ? null : m.range, line: m.line !== null && m.line !== undefined, halfWidth: m.line || 0 });
    function simInput(p, huntId, o) {
      o = o || {};
      const me = p && p.moves ? p : pokemon(p || {}), h = D.hunts.find(x => x.id === huntId);
      if (!me || !h || !FIELD || !D.maps || !D.maps[h.map] || !Array.isArray(h.ids) || !h.ids.length) return null;
      const species = h.ids.map(simWild); if (species.some(x => !x)) return null;
      return { cfg: { tickMs: FIELD.tickMs, corpseMs: FIELD.corpseMs, population: FIELD.population, movement: FIELD.movement, combat: C, wild: W, moves: MV }, chart: chart,
        hunt: { id: h.id, map: D.maps[h.map], species: species },
        fighter: { level: me.L, types: me.types, stats: me.o, moves: me.moves.map(simMove), speedBonus: Number(o.speedBonus) || 0, talent: o.talent || {} },
        opt: { ms: o.ms || 3.6e6, seed: o.seed || 12345 } };
    }
    // the hunts ranked for one Pokémon. opts: { daily: the day's types, or null to leave the tipo do dia out; bonus: the XP multiplier without the tipo do dia (1.5 = +50%);
    // item: an item id: EVERY hunt that drops it (not only those in reach; one out of reach gets 0 kills and 0 XP), with its chance a kill and items an hour (the tipo do dia's
    // +25% loot chance on the day's hunts; boosts left out); sort: 'item' ranks them by items an hour instead of XP an hour;
    // maxUnlock: the trainer level: a hunt that opens above it is left out (owner, 2026-12-07: the player cannot enter it; with an item too);
    // goal: 'gold' ranks by gold an hour (goldH; capturesH with the ball 'ball', the Ultra Ball when none is said, null: auto-catch off; catchOnly: the species
    // ids auto-catch is limited to; coinBonus: the share added to the coins, the Golden Amulet 0.2 alone) instead of XP an hour;
    // speciesBonus: { speciesId: share } for the bonuses that count on one species only (Prey: +0.2 on it), added to the shared bonus on that species;
    // lang-82: dex / gym: { speciesId: share }, the bestiary and the gym bonus of each species, each its own step of the XP (see the top);
    // sim: { huntId: { killsH, hpk } }, the hunts already simulated on their map (field-sim.js): their kills an hour and hits a kill replace the quick estimate }
    function rank(p, opts) {
      opts = opts || {};
      const me = p && p.moves ? p : pokemon(p || {}); if (!me) return null;
      const idx = opts.item !== undefined && opts.item !== null ? itemAt[opts.item] : undefined, byItem = idx !== undefined, gold = opts.goal === 'gold', ballId = opts.ball === null ? null : (opts.ball || 'ultra-ball'), catchOnly = Array.isArray(opts.catchOnly) && opts.catchOnly.length ? opts.catchOnly.map(Number) : null, coinBonus = Number(opts.coinBonus) > 0 ? Number(opts.coinBonus) : 0;
      const lo = byItem ? -Infinity : (opts.lo !== undefined ? opts.lo : me.L - WINDOW_BELOW), hi = byItem ? Infinity : (opts.hi !== undefined ? opts.hi : me.L + WINDOW_ABOVE);
      const dayTypes = Array.isArray(opts.daily) ? opts.daily : null, bonus = Number(opts.bonus) > 0 ? Number(opts.bonus) : 1, only = opts.speciesBonus && typeof opts.speciesBonus === 'object' ? opts.speciesBonus : {};
      const walk = Number(opts.walk) > 0 ? Number(opts.walk) : WALK_MS, krate = Number(opts.killRate) > 0 ? Number(opts.killRate) : 1;          // (the quick estimate's walk between kills, speed boosts in it)
      const dex = opts.dex && typeof opts.dex === 'object' ? opts.dex : {}, gym = opts.gym && typeof opts.gym === 'object' ? opts.gym : {}, sim = opts.sim && typeof opts.sim === 'object' ? opts.sim : {};
      const rows = [];
      for (const h of D.hunts) {
        if (h.level < lo || h.level > hi || !Array.isArray(h.ids) || !h.ids.length) continue;
        if (typeof opts.maxUnlock === 'number' && (h.unlock || h.level) > opts.maxUnlock) continue;
        const drop = byItem ? dropOf(h, idx) : null;
        if (byItem && !drop) continue;
        let tms = 0, hpk = 0, out = false;
        const S = sim[h.id] && sim[h.id].killsH > 0 ? sim[h.id] : null;
        if (S) { tms = 3.6e6 / S.killsH * h.ids.length; hpk = S.hpk * h.ids.length; }
        else for (const id of h.ids) { const w = wildOf(id), r = w ? killSim(me, w, walk) : null; if (!r) { out = true; break; } tms += r.ms; hpk += r.hpk; }
        if (out && !byItem) continue;
        if (out) { const isD = !!dayTypes && dayTypes.indexOf(h.type) >= 0, lb = isD ? 1 + dailyLoot : 1;          // (with an item: out of reach, still listed)
          rows.push({ id: h.id, name: h.name, level: h.level, unlock: h.unlock, type: h.type, daily: isD, hpk: null, killsH: 0, xpKill: Math.round(xpFor(h.level)), extra: 0, xph: 0, reach: false, goldH: 0, capturesH: 0, goldKill: 0,
            itemChance: drop.chance * lb, itemPerKill: drop.per * lb, itemH: 0 });
          continue; }
        tms /= h.ids.length; hpk /= h.ids.length;
        const isDaily = !!dayTypes && dayTypes.indexOf(h.type) >= 0, killsH = 3.6e6 / tms * (S ? 1 : krate), xpKill = xpFor(h.level);
        const extra = h.ids.reduce((s, id) => s + (Number(only[id]) > 0 ? Number(only[id]) : 0), 0) / h.ids.length;
        const spXp = id => xpFor((D.species[id] && D.species[id].h) || h.level);          // (lang-82: the game counts the XP by the species' own level)
        const gain = h.ids.reduce((s, id) => s + xpOfKill(spXp(id), bonus + (Number(only[id]) > 0 ? Number(only[id]) : 0), isDaily ? dailyBonus : 0, Number(dex[id]) || 0, Number(gym[id]) || 0), 0) / h.ids.length;
        rows.push({ id: h.id, name: h.name, level: h.level, unlock: h.unlock, type: h.type, daily: isDaily, hpk: Math.round(hpk * 100) / 100, killsH: Math.round(killsH),
          xpKill: Math.round(xpKill), extra: extra, gain: gain, xph: killsH * gain, reach: true, sim: !!S });
        if (drop) { const lb = isDaily ? 1 + dailyLoot : 1, r = rows[rows.length - 1]; r.itemChance = drop.chance * lb; r.itemPerKill = drop.per * lb; r.itemH = killsH * drop.per * lb; }
        { const r = rows[rows.length - 1], cap = captureOf(h, ballId, catchOnly), goldKill = (h.coins || 0) * (1 + coinBonus) + (h.loot || 0) * (isDaily ? 1 + dailyLoot : 1) + cap.gold;
          r.goldKill = goldKill; r.goldH = killsH * goldKill; r.capturesH = killsH * cap.perKill; }
      }
      const key = byItem && opts.sort === 'item' ? 'itemH' : (gold ? 'goldH' : 'xph');
      // by items an hour: as shown (2 decimals), so that hunts that show the same items an hour are a tie, and the mode's own measure (XP an hour, or gold an hour) decides
      // between them (owner, 2026-12-07); by XP or gold an hour: the other one breaks a tie
      const main = r => (key === 'itemH' ? Math.round((r.itemH || 0) * 100) / 100 : r[key]), mode = gold ? 'goldH' : 'xph', second = key === 'itemH' ? mode : (gold ? 'xph' : 'goldH');
      rows.sort((a, b) => (main(b) - main(a)) || (b[second] - a[second]) || ((b.itemChance || 0) - (a.itemChance || 0)));
      return { pokemon: { id: me.id, name: me.name, L: me.L, stats: me.o, moves: me.moves.map(m => m.name + (m.tm ? ' (TM)' : '')) }, rows: rows,
        item: byItem ? { id: opts.item, name: D.dropItems[idx][1], hunts: rows.length } : null,
        daily: dayTypes ? rows.filter(r => r.daily).slice(0, byItem ? 10 : 6) : [], other: rows.filter(r => !r.daily).slice(0, byItem ? 30 : (dayTypes ? 8 : 10)) };
    }
    // the Pokédex stars of a species from its kills (dexMastery: one star every 15,000 kills, at most 5), and the XP bonus they give on that species (+2% a star)
    const DM = cfg.dexMastery || {};
    const dexStars = kills => Math.max(0, Math.min(DM.maxStars || 5, Math.floor((Number(kills) || 0) / (DM.killsPerStar || 15000))));
    const dexShare = kills => dexStars(kills) * (DM.xpPerStar === undefined ? 0.02 : DM.xpPerStar);
    // the speed boosts the game adds up (the speed item, the event, the profession's craft): the share for a list of their names
    const SPEED = Object.assign({ item: 0.5, event: 0.2, craft: 0.2 }, cfg.speedBoost || {});
    const speedOf = names => (Array.isArray(names) ? names : []).reduce((a, k) => a + (Number(SPEED[k]) || 0), 0);
    return { eff, lvAdv, xpFor, statsOf, wildOf, movesOf, pokemon, killSim, dayAt, rank, speedOf, xpOfKill, simInput, tmOf, dexStars, dexShare, dailyBonus: dailyBonus, vipBonus: cfg.vipXpBonus === undefined ? 0.5 : cfg.vipXpBonus };
  }

  // The XP bonus a Pokémon gets, without the tipo do dia: 1 + VIP + the rest. The rest is read from the latest kill of the account (its xpBonus.pokemon parts, the
  // reader keeps them: roster.js), when there is one; the VIP part follows the switch. A part is either a share (0.5 = +50%) or, if the game sends XP amounts,
  // it is turned into a share of the XP of the kill without its bonuses. Parts named for the tipo do dia are left out (the tool adds the day's bonus itself).
  // A part that counts on one species only (Prey; a Pokédex-star part if the game ever lists one) is not in the total: it is in 'only', for the species of that kill.
  const ONE_SPECIES = /^(prey|bestiary|dex|star|mastery)/i;
  function bonusFrom(kill, vipOn, vipShare) {
    const vip = vipOn ? (vipShare === undefined ? 0.5 : vipShare) : 0, parts = {}, only = {};
    let rest = 0, read = false;
    const b = kill && kill.bonus && typeof kill.bonus === 'object' ? kill.bonus : null;
    if (b) {
      const keys = Object.keys(b).filter(k => typeof b[k] === 'number' && isFinite(b[k]) && b[k] >= 0);
      const amounts = keys.some(k => b[k] > 5), sum = keys.reduce((s, k) => s + b[k], 0), base = amounts && typeof kill.xp === 'number' ? kill.xp - sum : null;
      if (!amounts || (base && base > 0)) {
        read = true;
        keys.forEach(k => { if (k === 'vip' || /type|day|daily|tipo/i.test(k)) return; const share = amounts ? b[k] / base : b[k]; if (!(share > 0)) return;
          if (ONE_SPECIES.test(k)) { only[k] = share; return; }
          parts[k] = share; rest += share; });
      }
    }
    return { total: 1 + vip + rest, vip: vip, rest: rest, parts: parts, read: read, only: only, onlySpecies: kill && typeof kill.speciesId === 'number' ? kill.speciesId : null };
  }

  // lang-83 (owner, 1.1.2): the "new best hunt" alert. The window checks each account at every even hour of this computer's clock (00:00, 02:00...) and a minute
  // after the tipo do dia changes; this is the rule of one check. prev: what was kept for the account { best: the best daily-type hunt of the last check, told: the hunt
  // the last alert named, flag: the alert not seen yet }; now: { best: { id, name, xph } the best daily-type hunt now, cur: { id, xph } the hunt it is on,
  // told: { id, xph } the hunt the last alert named, worked out now (or null), at: the time }. The "!" lights only for a hunt that is not where the account farms,
  // that was not the best at the last check, and that makes at least 5% more Pokémon XP an hour than the hunt it is on AND than the hunt of the last alert (no flip-flop).
  const ALERT_GAIN = 0.05;
  const evenSlot = ms => { const d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + '-' + Math.floor(d.getHours() / 2); };
  function alertStep(prev, now) {
    const p = prev || {}, s = { best: p.best || null, told: p.told || null, flag: p.flag || null }, best = now && now.best, cur = now && now.cur;
    if (!best || !cur) return s;
    if (s.flag && s.flag.id === cur.id) s.flag = null;                         // (the account went there: nothing to say any more)
    if (best.id === cur.id) { s.best = best.id; s.told = cur.id; s.flag = null; return s; }
    const isNew = best.id !== p.best; s.best = best.id;
    if (!isNew || !(cur.xph > 0) || !(best.xph >= cur.xph * (1 + ALERT_GAIN))) return s;
    const told = now.told;
    if (told && told.xph > 0 && best.xph < told.xph * (1 + ALERT_GAIN)) return s;
    s.flag = { id: best.id, name: best.name, pct: Math.round((best.xph / cur.xph - 1) * 100), at: now.at || 0 }; s.told = best.id;
    return s;
  }

  return { make, bonusFrom, alertStep, evenSlot, ALERT_GAIN, STATS, KILL_RATE, WALK_MS, WINDOW_BELOW, WINDOW_ABOVE };
});
