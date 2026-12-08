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
//   - moves:     the last 16 learned up to the level (+ its TMs, at the TM's own power, their cooldown from that power), cooldown × moves.cooldownScale
//   - choice:    a super-effective move first, then neutral, then resisted; damage breaks ties; a better-group move coming off cooldown within 4 s is waited for
//   - speed:     one attack every attackIntervalMaxMs − (max − min) × min(1, Spe / attackIntervalFastestSpe) ms; ~4 s walking between two kills
//   - XP a kill: killXpCurve.fixedKillXp by the HUNT's level (in between: straight line; below the first point: in proportion), × highLevelCut from its level on
//   - XP / hour: kills/h × XP a kill × the XP bonus (1 + VIP + the rest) × the tipo do dia bonus when the hunt's type is one of the day's × 1.384, the guide's measured
//                correction of the kill rate (one-shot hunts measured ~930 kills/h against the model's ~672)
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
  const WALK_MS = 4000;                 // walking / respawn between two kills (measured 3.8–4.5 s depending on the map)
  const DEFER_MS = 4000;                // a better-group move this close to coming off cooldown is waited for
  const KILL_RATE = 1.384;              // the guide's correction of the kill rate, measured in the game's Hunt Analyzer
  const KILLS = 60;                     // kills simulated per wild species (cooldowns carry over from one kill to the next)
  const MAX_HITS = 400;                 // a kill that takes more hits than this: the hunt is out of reach (it is left out)
  const WINDOW_BELOW = 430, WINDOW_ABOVE = 60;          // hunts looked at: from the Pokémon's level − 430 to its level + 60 (the guide's window)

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
    // Gold mode: the gold one kill brings = its coins (the region's range for the hunt's level, its middle) + its loot sold to the NPC (rare drops of $10,000+
    // left out; the tipo do dia's +25% loot chance on the day's hunts) + its captures sold, less the balls (auto-catch: one ball a kill). A ball catches with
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
    function xpFor(L) {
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
    // the moves a Pokémon uses at level L: the last 16 damaging ones it learned, and its TMs
    function movesOf(id, L, tms) {
      const sp = D.species[id]; if (!sp) return [];
      let list = (sp.l || []).filter(e => e[1] <= L && D.moves[e[0]]).map(e => { const m = D.moves[e[0]]; return { id: e[0], name: m[3], type: m[0], cat: m[1], power: m[2], cd: e[2] * cdScale }; }).filter(m => m.power > 0).slice(-maxMoves);
      const taught = (Array.isArray(tms) ? tms : []).map(tmOf).filter(Boolean);
      taught.forEach(t => { list = list.filter(m => m.id !== t.move); list.push({ id: t.move, name: (D.moves[t.move] && D.moves[t.move][3]) || t.move, type: t.type, cat: t.cat, power: t.power, cd: tmCooldown(t.power), tm: true }); });
      if (!list.length) { const f = MV.fallbackMove || 'tackle', m = D.moves[f]; if (m) list.push({ id: f, name: m[3], type: m[0], cat: m[1], power: m[2], cd: (MV.fallbackCooldownMs || 15000) * cdScale }); }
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
    // the hunts ranked for one Pokémon. opts: { daily: the day's types, or null to leave the tipo do dia out; bonus: the XP multiplier without the tipo do dia (1.5 = +50%);
    // item: an item id: EVERY hunt that drops it (not only those in reach; one out of reach gets 0 kills and 0 XP), with its chance a kill and items an hour (the tipo do dia's
    // +25% loot chance on the day's hunts; boosts left out); sort: 'item' ranks them by items an hour instead of XP an hour;
    // maxUnlock: the trainer level: a hunt that opens above it is left out (owner, 2026-12-07: the player cannot enter it; with an item too);
    // goal: 'gold' ranks by gold an hour (goldH; capturesH with the ball 'ball', the Ultra Ball when none is said, null: auto-catch off; catchOnly: the species
    // ids auto-catch is limited to; coinBonus: the share added to the coins, the Golden Amulet 0.2 alone) instead of XP an hour;
    // speciesBonus: { speciesId: share } for the bonuses that count on one species only (Prey: +0.2 on it), added on the hunts of that species (a hunt of several species: in proportion) }
    function rank(p, opts) {
      opts = opts || {};
      const me = p && p.moves ? p : pokemon(p || {}); if (!me) return null;
      const idx = opts.item !== undefined && opts.item !== null ? itemAt[opts.item] : undefined, byItem = idx !== undefined, gold = opts.goal === 'gold', ballId = opts.ball === null ? null : (opts.ball || 'ultra-ball'), catchOnly = Array.isArray(opts.catchOnly) && opts.catchOnly.length ? opts.catchOnly.map(Number) : null, coinBonus = Number(opts.coinBonus) > 0 ? Number(opts.coinBonus) : 0;
      const lo = byItem ? -Infinity : (opts.lo !== undefined ? opts.lo : me.L - WINDOW_BELOW), hi = byItem ? Infinity : (opts.hi !== undefined ? opts.hi : me.L + WINDOW_ABOVE);
      const dayTypes = Array.isArray(opts.daily) ? opts.daily : null, bonus = Number(opts.bonus) > 0 ? Number(opts.bonus) : 1, only = opts.speciesBonus && typeof opts.speciesBonus === 'object' ? opts.speciesBonus : {};
      const rows = [];
      for (const h of D.hunts) {
        if (h.level < lo || h.level > hi || !Array.isArray(h.ids) || !h.ids.length) continue;
        if (typeof opts.maxUnlock === 'number' && (h.unlock || h.level) > opts.maxUnlock) continue;
        const drop = byItem ? dropOf(h, idx) : null;
        if (byItem && !drop) continue;
        let tms = 0, hpk = 0, out = false;
        for (const id of h.ids) { const w = wildOf(id), r = w ? killSim(me, w) : null; if (!r) { out = true; break; } tms += r.ms; hpk += r.hpk; }
        if (out && !byItem) continue;
        if (out) { const isD = !!dayTypes && dayTypes.indexOf(h.type) >= 0, lb = isD ? 1 + dailyLoot : 1;          // (with an item: out of reach, still listed)
          rows.push({ id: h.id, name: h.name, level: h.level, unlock: h.unlock, type: h.type, daily: isD, hpk: null, killsH: 0, xpKill: Math.round(xpFor(h.level)), extra: 0, xph: 0, reach: false, goldH: 0, capturesH: 0, goldKill: 0,
            itemChance: drop.chance * lb, itemPerKill: drop.per * lb, itemH: 0 });
          continue; }
        tms /= h.ids.length; hpk /= h.ids.length;
        const isDaily = !!dayTypes && dayTypes.indexOf(h.type) >= 0, killsH = 3.6e6 / tms * KILL_RATE, xpKill = xpFor(h.level);
        const extra = h.ids.reduce((s, id) => s + (Number(only[id]) > 0 ? Number(only[id]) : 0), 0) / h.ids.length;
        rows.push({ id: h.id, name: h.name, level: h.level, unlock: h.unlock, type: h.type, daily: isDaily, hpk: Math.round(hpk * 100) / 100, killsH: Math.round(killsH),
          xpKill: Math.round(xpKill), extra: extra, xph: killsH * xpKill * (bonus + extra) * (isDaily ? 1 + dailyBonus : 1), reach: true });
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
    return { eff, lvAdv, xpFor, statsOf, wildOf, movesOf, pokemon, killSim, dayAt, rank, tmOf, dexStars, dexShare, dailyBonus: dailyBonus, vipBonus: cfg.vipXpBonus === undefined ? 0.5 : cfg.vipXpBonus };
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

  return { make, bonusFrom, STATS, KILL_RATE, WALK_MS, WINDOW_BELOW, WINDOW_ABOVE };
});
