// roster.js (lang-79): every Pokémon of each account, for the Leveling tool (the button beside Analyzer). Kept from the game's own messages, as team.js keeps the team:
//   - "ready" (once at login): the whole roster. Each Pokémon: id, speciesId, level, quality, growth (the IVs), shiny, nickname, teamSlot, tms...
//   - "pokemon-update": one Pokémon changed (its level, its TMs, it joined or left the team, it evolved)
//   - "catch-result": a new Pokémon
//   - "character": which one is the active (leading) Pokémon
//   - "kill": the XP the Pokémon got for the kill and its bonuses, apart (xp.pokemon, xpBonus.pokemon: vip, boost, guild...); the tool reads the account's XP bonus
//     from it. Only one kill every few seconds is read (the others are not even opened).
// Nothing is sent anywhere: the window asks for one account's list when the tool is open ('roster:get'). Nothing is asked of the game.

'use strict';
let electron = null;
try { electron = require('electron'); } catch (e) { electron = null; }

const KILL_EVERY_MS = 5000;          // a kill message is read at most this often per account
const MAX_POKEMON = 40000;           // per account (an account with thousands of captures: every one is kept; the team and the active one are never left out)
const SHOWN = 300;                   // the Pokémon outside the team that the window gets at a time: the highest levels first (a search finds the others)
const accounts = {};
const FIGHT_KEPT = 12;               // lang-81: the measured fights kept per account (one per hunt and Pokémon), the newest first
const ENGAGE_MAX_MS = 15000, SAMPLES = 400;
const state = a => accounts[a] || (accounts[a] = { mons: {}, activeId: null, readyAt: 0, kill: null, killAt: 0, killShape: null, kills: 0, dexShape: null, dex: {}, bestiary: {}, gym: {}, session: null, party: 1,
  slots: {}, fights: [], lastOwnKill: 0, lastOwnHit: null, hitShape: null });

// every record that looks like a Pokémon (an id, a speciesId and a teamSlot field) anywhere inside a message
function findPokemon(root) {
  const found = [], stack = [root];
  let budget = 60000;
  while (stack.length && budget-- > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      if (v.length && v[0] && typeof v[0] === 'object' && 'speciesId' in v[0] && 'teamSlot' in v[0]) { v.forEach(x => { if (x && typeof x === 'object') found.push(x); }); continue; }
      for (let i = 0; i < v.length; i++) if (v[i] && typeof v[i] === 'object') stack.push(v[i]);
    } else if (v && typeof v === 'object') {
      for (const k in v) if (v[k] && typeof v[k] === 'object') stack.push(v[k]);
    }
  }
  return found;
}
const num = v => (typeof v === 'number' && isFinite(v) ? v : undefined);
function growthOf(g) {
  if (!g || typeof g !== 'object') return undefined;
  const o = {}; ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].forEach(k => { o[k] = num(g[k]) || 0; }); return o;
}
function tmsOf(t) {
  if (!Array.isArray(t)) return undefined;
  return t.slice(0, 8).map(x => (typeof x === 'string' ? x.slice(0, 40) : (x && typeof x === 'object') ? ['id', 'tm', 'tmId', 'item', 'move', 'moveId'].reduce((o, k) => { if (typeof x[k] === 'string') o[k] = x[k].slice(0, 40); return o; }, {}) : null)).filter(x => x !== null);
}
// the fields of a Pokémon record that the tool uses, taken from whatever came with this message
function take(m, p) {
  if (num(p.speciesId) !== undefined) m.speciesId = p.speciesId;
  ['level', 'quality'].forEach(k => { if (num(p[k]) !== undefined) m[k] = p[k]; });
  if (p.growth !== undefined) { const g = growthOf(p.growth); if (g) m.growth = g; }
  if (p.shiny !== undefined) m.shiny = !!p.shiny;
  if (p.nickname !== undefined) m.nickname = p.nickname ? String(p.nickname).slice(0, 40) : null;
  if (p.teamSlot !== undefined) m.slot = p.teamSlot === null ? null : num(p.teamSlot);
  if (p.tms !== undefined) m.tms = tmsOf(p.tms) || [];
  return m;
}

// lang-81: the speed boosts on at a moment ('item', 'event', 'craft')
const speedNames = (st, t) => Object.keys(st.speedUntil || {}).filter(k => st.speedUntil[k] > t).sort();
function handle(account, type, msg, now) {
  if (!msg || typeof msg !== 'object') return;
  const st = state(account), t = now === undefined ? Date.now() : now;
  // lang-79: the session of the hunt (its coins and kills: the Diagnostics check of the coins a kill) and the size of the party (the session's kills are the party's)
  if (type === 'hunt-session') {
    const s = msg.session || {}, prev = st.session;
    // lang-81: the time spent under each set of speed boosts during this session (the Leveling tool takes them out of the measured walk)
    const same = prev && prev.startedAt !== undefined && prev.startedAt === num(s.startedAt) && prev.huntId === s.huntId;
    const speedTime = same ? prev.speedTime : {}, key = speedNames(st, t).join('+');
    if (same && prev.at) { const dt = Math.min(120000, Math.max(0, t - prev.at)); speedTime[key] = (speedTime[key] || 0) + dt; }
    st.session = { huntId: typeof s.huntId === 'string' ? s.huntId.slice(0, 60) : null, gold: num(s.gold), kills: num(s.kills), party: st.party, elapsedMs: num(s.elapsedMs), startedAt: num(s.startedAt), speedTime: speedTime, at: t };
    return;
  }
  if (type === 'party' || type === 'party-leave') { const p = type === 'party' ? msg.party : null, mem = p && Array.isArray(p.members) ? p.members.filter(m => m && m.withParty !== false) : []; st.party = Math.max(1, mem.length); return; }
  if (type === 'character') { const c = msg.character; if (c && c.activePokemonId != null) st.activeId = String(c.activePokemonId); if (c && typeof c.goldenAmuletUntil === 'number') st.amuletUntil = c.goldenAmuletUntil > 1e12 ? c.goldenAmuletUntil : c.goldenAmuletUntil * 1000;
    // lang-81: the speed boosts (walking only): the item, the event, the profession's craft
    if (c) { const ms = v => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : (v === null ? 0 : undefined)); st.speedUntil = st.speedUntil || {};
      [['item', 'speedBoostUntil'], ['event', 'eventSpeedBoostUntil'], ['craft', 'craftSpeedUntil']].forEach(([k, f]) => { const v = ms(c[f]); if (v !== undefined) st.speedUntil[k] = v; }); }
    return; }
  if (type === 'ready') {
    const all = findPokemon(msg);
    if (!all.length) return;                                   // no roster in this message: keep what we have
    st.mons = {}; st.readyAt = Date.now();
    const c = msg.character; if (c && c.activePokemonId != null) st.activeId = String(c.activePokemonId);
    const inTeam = p => p && (p.teamSlot !== null && p.teamSlot !== undefined || (st.activeId && String(p.id) === st.activeId));
    const keep = all.length > MAX_POKEMON ? all.filter(inTeam).concat(all.filter(p => !inTeam(p)).slice(0, MAX_POKEMON)) : all;          // (over the cap: the team and the active one first)
    for (const p of keep) if (p && p.id != null && num(p.speciesId) !== undefined) st.mons[String(p.id)] = take({ id: String(p.id) }, p);
    // the Pokédex of the account (a map of species): how many, and the KINDS of the fields of one entry, for the report (its stars give +2% XP a star on that species)
    if (msg.dex && typeof msg.dex === 'object') {
      const ks = Object.keys(msg.dex); st.dexShape = { entries: ks.length, entry: ks.length ? shapeOf(msg.dex[ks[0]], 0) : null };
      // lang-79: the kills of each species (a Pokédex star every 15,000 of them, +2% XP a star on that species)
      st.dex = {}; ks.slice(0, 2000).forEach(k => { const e = msg.dex[k], kills = e && typeof e === 'object' ? num(e.kills) : undefined; if (/^\d+$/.test(k) && kills !== undefined) st.dex[k] = kills; });
    }
    return;
  }
  if (type === 'pokemon-update' || (type === 'catch-result' && msg.success)) {
    const p = msg.pokemon;
    if (!p || p.id == null) return;
    const id = String(p.id), m = st.mons[id];
    if (m) take(m, p);
    else if (num(p.speciesId) !== undefined && (Object.keys(st.mons).length < MAX_POKEMON || (p.teamSlot !== null && p.teamSlot !== undefined))) st.mons[id] = take({ id: id }, p);
  }
}

// the KINDS of the values of the kill's XP fields (for the Diagnostics report: is a bonus a share, 0.5, or an amount of XP), never the values themselves
function shapeOf(o, depth) {
  if (o === null) return 'null';
  if (typeof o === 'number') return (Number.isInteger(o) ? 'whole' : 'decimal') + '(' + String(Math.abs(Math.trunc(o))).length + ' digits)';
  if (typeof o === 'boolean') return 'bool';
  if (typeof o === 'string') return 'text';
  if (Array.isArray(o)) return 'list(' + o.length + ')';
  if (typeof o === 'object') { if (depth > 1) return 'object'; const r = {}; Object.keys(o).slice(0, 16).forEach(k => { r[k] = shapeOf(o[k], depth + 1); }); return r; }
  return typeof o;
}
// is the next kill message of this account worth opening?
function wantKill(account, now) { const st = state(account), t = now === undefined ? Date.now() : now; if (t - st.killAt < KILL_EVERY_MS) return false; st.killAt = t; return true; }
function kill(account, msg, now) {
  if (!msg || typeof msg !== 'object') return;
  const st = state(account), xp = msg.xp && typeof msg.xp === 'object' ? msg.xp : null, xb = msg.xpBonus && typeof msg.xpBonus === 'object' ? msg.xpBonus : null;
  const pb = xb ? xb.pokemon : undefined;
  const bonus = {};
  if (pb && typeof pb === 'object') Object.keys(pb).slice(0, 20).forEach(k => { if (num(pb[k]) !== undefined) bonus[k] = pb[k]; });
  st.kills++;
  // every kill read counts for its species' Pokédex, and the kill says the game's own Pokédex XP bonus of that species (bestiary: 0.1 = +10%)
  const sid = num(msg.speciesId);
  if (sid !== undefined) { const k = String(sid); if (st.dex[k] !== undefined) st.dex[k]++; if (num(msg.bestiary) !== undefined && msg.bestiary >= 0 && msg.bestiary < 5) st.bestiary[k] = msg.bestiary;
    if (num(msg.gym) !== undefined && msg.gym >= 0 && msg.gym < 5) st.gym[k] = msg.gym; }          // lang-82: the gym badges' XP bonus on that species (gym: 0.16 = +16%)
  st.kill = { at: now === undefined ? Date.now() : now, xp: xp ? num(xp.pokemon) : undefined, bonus: (pb && typeof pb === 'object') ? bonus : null, total: num(pb), typeDay: msg.typeDay === undefined ? undefined : !!msg.typeDay,
    speciesId: num(msg.speciesId), bestiary: num(msg.bestiary), gym: num(msg.gym), huntId: st.session ? st.session.huntId : null };          // (the species killed: a Prey bonus counts only on it)
  if (!st.killShape) st.killShape = { xp: xp ? shapeOf(xp, 0) : null, xpBonus: xb ? shapeOf(xb, 0) : null, typeDay: msg.typeDay === undefined ? null : shapeOf(msg.typeDay, 0), speciesId: msg.speciesId === undefined ? null : shapeOf(msg.speciesId, 0), gym: msg.gym === undefined ? null : shapeOf(msg.gym, 0), bestiary: msg.bestiary === undefined ? null : shapeOf(msg.bestiary, 0) };
}

// lang-81: the fight as it really happens, from EVERY hit and kill message. A hit says who hit whom: "active" (this account's Pokémon), a number (a wild
// Pokémon's slot) or { ally } (another player). Only this account's own hits on a wild it alone fought count. Kept per hunt and active Pokémon:
// its hits a kill, the time between two of its hits, the time from its kill to its next first hit (the walk, as the game plays it), the damage and crits
// of each move, and the HP of each wild species (its damage + the HP left after the first hit on it). The Leveling tool checks its model with these.
const med = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length; return m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2; };
const push = (a, v) => { a.push(v); if (a.length > SAMPLES) a.shift(); };
function fightOf(st) {
  const hunt = st.session && st.session.huntId, pid = st.activeId; if (!hunt || !pid) return null;
  let f = st.fights.find(x => x.hunt === hunt && x.pokemon === pid);
  if (!f) { const m = st.mons[pid] || {}; f = { hunt: hunt, pokemon: pid, speciesId: m.speciesId, level: m.level, kills: 0, hits: 0, engage: [], interval: [], species: {}, moves: {}, since: Date.now(), last: 0 }; st.fights.unshift(f); if (st.fights.length > FIGHT_KEPT) st.fights.pop(); }
  const m = st.mons[pid]; if (m && m.level) f.level = m.level;
  return f;
}
function fight(account, type, msg, now) {
  if (!msg || typeof msg !== 'object') return;
  const st = state(account), t = now === undefined ? Date.now() : now;
  if (type === 'hit') {
    if (!st.hitShape) st.hitShape = { from: Array.isArray(msg.from) ? 'list' : msg.from === null ? 'null' : typeof msg.from, to: msg.to === null ? 'null' : typeof msg.to, amount: typeof msg.amount, targetHp: typeof msg.targetHp };
    if (typeof msg.to === 'number') {
      const s = st.slots[msg.to] || (st.slots[msg.to] = { own: 0, other: 0, hp: null, first: null });
      if (msg.from !== 'active') { s.other++; return; }
      const f = fightOf(st); if (!f) return;
      if (s.own === 0 && s.other === 0 && typeof msg.amount === 'number' && typeof msg.targetHp === 'number' && msg.targetHp > 0) s.hp = msg.amount + msg.targetHp;          // (its full HP: nobody hit it before; lang-82: not from a one-hit kill, whose damage goes past the HP)
      if (s.own === 0) { s.first = t; if (s.other === 0 && st.lastOwnKill && t - st.lastOwnKill <= ENGAGE_MAX_MS && (!st.lastOwnHit || st.lastOwnHit.t <= st.lastOwnKill)) push(f.engage, t - st.lastOwnKill); }
      else if (st.lastOwnHit && st.lastOwnHit.slot === msg.to) push(f.interval, t - st.lastOwnHit.t);
      s.own++; st.lastOwnHit = { t: t, slot: msg.to };
      const id = typeof msg.moveId === 'string' ? msg.moveId.slice(0, 40) : '?', mv = f.moves[id] || (f.moves[id] = { n: 0, dmg: 0, crit: 0, eff: 0 });
      mv.n++; if (typeof msg.amount === 'number') mv.dmg += msg.amount; if (msg.crit) mv.crit++; if (typeof msg.eff === 'number') mv.eff += msg.eff;
    }
    return;
  }
  if (type === 'kill') {
    const s = st.slots[msg.slot]; delete st.slots[msg.slot];
    if (!s || s.own === 0 || s.other > 0) return;          // (another player's kill, or a shared one: not counted)
    const f = fightOf(st); if (!f) return;
    f.kills++; f.hits += s.own; f.last = t; st.lastOwnKill = t;
    const sid = num(msg.speciesId); if (sid !== undefined) { const sp = f.species[sid] || (f.species[sid] = { kills: 0, hits: 0, hp: [] }); sp.kills++; sp.hits += s.own; if (s.hp !== null) push(sp.hp, s.hp); }
    if (Object.keys(st.slots).length > 200) st.slots = {};          // (slots of wild that were never killed by us: forgotten now and then)
  }
}
function fightsOut(st) {
  return st.fights.map(f => ({ hunt: f.hunt, pokemon: f.pokemon, speciesId: f.speciesId, level: f.level, kills: f.kills, hits: f.hits, since: f.since, last: f.last,
    engageMs: med(f.engage), engageN: f.engage.length, intervalMs: med(f.interval), intervalN: f.interval.length,
    species: Object.keys(f.species).reduce((o, k) => { const x = f.species[k]; o[k] = { kills: x.kills, hits: x.hits, hp: med(x.hp), hpN: x.hp.length }; return o; }, {}),
    moves: Object.keys(f.moves).reduce((o, k) => { const x = f.moves[k]; o[k] = { n: x.n, dmg: x.n ? x.dmg / x.n : 0, crit: x.n ? x.crit / x.n : 0, eff: x.n ? x.eff / x.n : 0 }; return o; }, {}) }));
}

// one account, for the window: its team (by slot) and its active Pokémon, always; then the others, highest level first (then the best quality), at most 300 of them.
// q (the search box): { text: a piece of a nickname, ids: the species whose name matches, keep: the id of the one chosen } narrows the others down. total / others: how many there are in all / that match.
function get(account, q) {
  const st = accounts[account];
  if (!st) return { pokemon: [], activeId: null, readyAt: 0, kill: null, total: 0, others: 0, dex: {}, bestiary: {}, gym: {} };
  const isTeam = m => m.slot !== null && m.slot !== undefined;
  const text = q && typeof q.text === 'string' ? q.text.trim().toLowerCase().slice(0, 40) : '', ids = q && Array.isArray(q.ids) ? new Set(q.ids.slice(0, 2000).map(Number)) : null;
  const match = m => (!text && !ids) || (ids && ids.has(m.speciesId)) || (text && m.nickname && String(m.nickname).toLowerCase().indexOf(text) >= 0);
  const all = Object.keys(st.mons).map(k => st.mons[k]);
  const team = all.filter(isTeam).sort((a, b) => a.slot - b.slot), active = st.activeId && st.mons[st.activeId] && !isTeam(st.mons[st.activeId]) ? [st.mons[st.activeId]] : [];
  const keep = q && q.keep != null ? String(q.keep) : null;          // (the Pokémon chosen in the list stays in it while searching)
  const rest = all.filter(m => !isTeam(m) && String(m.id) !== st.activeId && (match(m) || String(m.id) === keep)).sort((a, b) => ((b.level || 0) - (a.level || 0)) || ((b.quality || 0) - (a.quality || 0)));
  const shown = rest.slice(0, SHOWN), kept = keep && st.mons[keep] && shown.indexOf(st.mons[keep]) < 0 && rest.indexOf(st.mons[keep]) >= 0 ? [st.mons[keep]] : [];
  const list = team.concat(active, shown, kept);
  const activeMon = st.activeId && st.mons[st.activeId] ? Object.assign({}, st.mons[st.activeId]) : null;          // (lang-81: the one hunting, for the measured walk)
  return { pokemon: list.map(m => Object.assign({}, m)), activeId: st.activeId, readyAt: st.readyAt, kill: st.kill ? Object.assign({}, st.kill) : null, total: all.length, others: rest.length,
    dex: Object.assign({}, st.dex), bestiary: Object.assign({}, st.bestiary), gym: Object.assign({}, st.gym), activeMon: activeMon,
    fights: fightsOut(st),          // lang-81: the measured fights (the Leveling tool)
    session: st.session ? { huntId: st.session.huntId, kills: st.session.kills, elapsedMs: st.session.elapsedMs, party: st.session.party, speedTime: Object.assign({}, st.session.speedTime) } : null, speedNow: speedNames(st, Date.now()), party: st.party || 1 };          // (lang-83: the party now: the best-hunt alert skips an account in a party)
}

// lang-82: the Leveling tool's own numbers for the hunt an account is on and the Pokémon hunting (the window sends them), for the Diagnostics check
function predict(account, p) {
  if (!p || typeof p !== 'object' || !Number.isInteger(account) || account < 1 || account > 4) return;
  const n = v => (typeof v === 'number' && isFinite(v) ? v : null);
  state(account).predict = { at: Date.now(), hunt: typeof p.hunt === 'string' ? p.hunt.slice(0, 60) : null, pokemon: typeof p.pokemon === 'string' ? p.pokemon.slice(0, 40) : null, level: n(p.level),
    killsH: n(p.killsH), hpk: n(p.hpk), xpKill: n(p.xpKill), xph: n(p.xph), sim: !!p.sim, speed: n(p.speed) };
}
// lang-82: what the Diagnostics report needs to check the Leveling tool against the game: the session, the Pokémon hunting (as the model sees it),
// the latest kill's XP with every part, and the tool's prediction. Game numbers only (no names).
function checkOf(st) {
  const s = st.session, m = st.activeId ? st.mons[st.activeId] : null, k = st.kill, P = st.predict;
  return { session: s ? { hunt: s.huntId, minutes: s.elapsedMs ? Math.round(s.elapsedMs / 6000) / 10 : null, kills: s.kills === undefined ? null : s.kills, party: s.party || 1,
      killsH: s.kills && s.elapsedMs ? Math.round(s.kills / s.elapsedMs * 3.6e6) : null, speed: Object.keys(s.speedTime || {}).map(key => (key || 'none') + ' ' + Math.round(s.speedTime[key] / 6000) / 10 + ' min') } : null,
    pokemon: m ? { id: m.id, speciesId: m.speciesId, level: m.level, quality: m.quality, growth: m.growth || null, shiny: !!m.shiny, tms: m.tms || [] } : null,
    kill: k ? { xp: k.xp, bonus: k.bonus, typeDay: k.typeDay, bestiary: k.bestiary, gym: k.gym, speciesId: k.speciesId, hunt: k.huntId || null, ageSec: Math.round((Date.now() - k.at) / 1000) } : null,
    predict: P && m && P.pokemon === String(m.id) ? Object.assign({ ageSec: Math.round((Date.now() - P.at) / 1000) }, P) : null };
}
function info() {
  return Object.keys(accounts).map(n => { const st = accounts[n], list = Object.keys(st.mons).map(k => st.mons[k]);
    return { n: Number(n), pokemon: list.length, team: list.filter(m => m.slot !== null && m.slot !== undefined).length, withGrowth: list.filter(m => m.growth).length, withQuality: list.filter(m => m.quality !== undefined).length,
      withTms: list.filter(m => m.tms && m.tms.length).length, active: !!(st.activeId && st.mons[st.activeId]), readyAgeSec: st.readyAt ? Math.round((Date.now() - st.readyAt) / 1000) : null,
      killsRead: st.kills, killShape: st.killShape, dexShape: st.dexShape, coins: coinsCheck(st.session, st.amuletUntil > Date.now() ? 0.2 : 0),
      // lang-81, the Leveling tool: the measured fights (counts only)
      fights: st.fights.slice(0, 3).map(f => ({ hunt: f.hunt, kills: f.kills, hitsPerKill: f.kills ? Math.round(f.hits / f.kills * 100) / 100 : null, engageMs: med(f.engage), intervalMs: med(f.interval),
        species: Object.keys(f.species).length, hpKnown: Object.keys(f.species).filter(k => f.species[k].hp.length).length, moves: Object.keys(f.moves).map(k => k + ' ' + Math.round(f.moves[k].n / Math.max(1, f.hits) * 100) + '%').slice(0, 6),
        // lang-82: each move's average damage, crit share and type multiplier, and each wild species' HP (median), for the check of the damage model
        damage: Object.keys(f.moves).slice(0, 10).map(k => { const x = f.moves[k]; return k + ' ' + Math.round(x.dmg / Math.max(1, x.n)) + ' (' + x.n + ' hits, crit ' + Math.round(x.crit / Math.max(1, x.n) * 100) + '%, ×' + (Math.round(x.eff / Math.max(1, x.n) * 100) / 100) + ')'; }),
        hp: Object.keys(f.species).slice(0, 6).map(k => k + ': ' + (f.species[k].hp.length ? Math.round(med(f.species[k].hp)) + ' HP (' + f.species[k].hp.length + ')' : '?')) })),
      hitShape: st.hitShape, check: checkOf(st) };
  });
}

// lang-79: are the coins a kill of the current hunt (the session's coins / its own kills) inside the game's range for that hunt (hunt-data.js coinR)? Words only, no amounts.
let coinRanges = null;
function coinRangeOf(huntId) {
  if (coinRanges === null) { coinRanges = {}; try { const t = require('fs').readFileSync(require('path').join(__dirname, 'hunt-data.js'), 'utf8').replace(/^\s*window\.HUNT_DATA\s*=\s*/, '').replace(/;\s*$/, ''); (JSON.parse(t).hunts || []).forEach(h => { if (Array.isArray(h.coinR)) coinRanges[h.id] = h.coinR; }); } catch (e) {} }
  return coinRanges[huntId] || null;
}
function coinsCheck(s, amulet) {
  const k = 1 + (amulet || 0), am = amulet ? ' (Golden Amulet on: +' + Math.round(amulet * 100) + '%)' : '', party = s && s.party > 1 ? ' (in a party of ' + s.party + ': the tool counts solo play)' : '';
  if (!s || !s.huntId) return null;
  const r = coinRangeOf(s.huntId), own = s.kills !== undefined ? s.kills / (s.party || 1) : undefined;
  if (!r) return { hunt: s.huntId, state: 'hunt not in the data' };
  if (s.gold === undefined) return { hunt: s.huntId, state: 'the session sends no coins' };
  if (!(own >= 20)) return { hunt: s.huntId, state: 'not yet (fewer than 20 kills)' };
  const per = s.gold / own;
  if (r[1] === 0) return { hunt: s.huntId, state: per === 0 ? 'none, as the game data says (no coins in this region)' : 'coins, but the game data says none here' };
  return { hunt: s.huntId, state: (per < r[0] * k * 0.95 ? 'BELOW the game\u2019s range' : per > r[1] * k * 1.05 ? 'ABOVE the game\u2019s range' : 'inside the game\u2019s range') + am + party };
}

let started = false;
function init() {
  if (started || !electron || !electron.ipcMain || !electron.ipcMain.handle) return;
  started = true;
  let S = null; try { S = require('./settings'); } catch (e) { S = null; }
  const ours = e => !!(S && S.fromOurWindow && S.fromOurWindow(e));          // only the app's own window, never a game panel
  electron.ipcMain.handle('roster:get', (e, n, q) => { n = Number(n); return (ours(e) && Number.isInteger(n) && n >= 1 && n <= 4) ? get(n, q && typeof q === 'object' ? q : null) : null; });
  electron.ipcMain.handle('roster:predict', (e, n, p) => { if (ours(e)) predict(Number(n), p); return null; });          // lang-82: the Leveling tool's numbers, for Diagnostics
}

module.exports = { init, handle, kill, wantKill, get, info, fight, predict, findPokemon, coinsCheck, KILL_EVERY_MS, SHOWN, _setCoinRanges: m => { coinRanges = m; }, _state: accounts, _reset: () => { Object.keys(accounts).forEach(k => delete accounts[k]); } };
