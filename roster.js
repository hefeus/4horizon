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
const state = a => accounts[a] || (accounts[a] = { mons: {}, activeId: null, readyAt: 0, kill: null, killAt: 0, killShape: null, kills: 0, dexShape: null, dex: {}, bestiary: {}, session: null, party: 1 });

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

function handle(account, type, msg) {
  if (!msg || typeof msg !== 'object') return;
  const st = state(account);
  // lang-79: the session of the hunt (its coins and kills: the Diagnostics check of the coins a kill) and the size of the party (the session's kills are the party's)
  if (type === 'hunt-session') { const s = msg.session || {}; st.session = { huntId: typeof s.huntId === 'string' ? s.huntId.slice(0, 60) : null, gold: num(s.gold), kills: num(s.kills), party: st.party }; return; }
  if (type === 'party' || type === 'party-leave') { const p = type === 'party' ? msg.party : null, mem = p && Array.isArray(p.members) ? p.members.filter(m => m && m.withParty !== false) : []; st.party = Math.max(1, mem.length); return; }
  if (type === 'character') { const c = msg.character; if (c && c.activePokemonId != null) st.activeId = String(c.activePokemonId); if (c && typeof c.goldenAmuletUntil === 'number') st.amuletUntil = c.goldenAmuletUntil > 1e12 ? c.goldenAmuletUntil : c.goldenAmuletUntil * 1000; return; }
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
  if (sid !== undefined) { const k = String(sid); if (st.dex[k] !== undefined) st.dex[k]++; if (num(msg.bestiary) !== undefined && msg.bestiary >= 0 && msg.bestiary < 5) st.bestiary[k] = msg.bestiary; }
  st.kill = { at: now === undefined ? Date.now() : now, xp: xp ? num(xp.pokemon) : undefined, bonus: (pb && typeof pb === 'object') ? bonus : null, total: num(pb), typeDay: msg.typeDay === undefined ? undefined : !!msg.typeDay,
    speciesId: num(msg.speciesId) };          // (the species killed: a Prey bonus counts only on it)
  if (!st.killShape) st.killShape = { xp: xp ? shapeOf(xp, 0) : null, xpBonus: xb ? shapeOf(xb, 0) : null, typeDay: msg.typeDay === undefined ? null : shapeOf(msg.typeDay, 0), speciesId: msg.speciesId === undefined ? null : shapeOf(msg.speciesId, 0), bestiary: msg.bestiary === undefined ? null : shapeOf(msg.bestiary, 0) };
}

// one account, for the window: its team (by slot) and its active Pokémon, always; then the others, highest level first (then the best quality), at most 300 of them.
// q (the search box): { text: a piece of a nickname, ids: the species whose name matches, keep: the id of the one chosen } narrows the others down. total / others: how many there are in all / that match.
function get(account, q) {
  const st = accounts[account];
  if (!st) return { pokemon: [], activeId: null, readyAt: 0, kill: null, total: 0, others: 0, dex: {}, bestiary: {} };
  const isTeam = m => m.slot !== null && m.slot !== undefined;
  const text = q && typeof q.text === 'string' ? q.text.trim().toLowerCase().slice(0, 40) : '', ids = q && Array.isArray(q.ids) ? new Set(q.ids.slice(0, 2000).map(Number)) : null;
  const match = m => (!text && !ids) || (ids && ids.has(m.speciesId)) || (text && m.nickname && String(m.nickname).toLowerCase().indexOf(text) >= 0);
  const all = Object.keys(st.mons).map(k => st.mons[k]);
  const team = all.filter(isTeam).sort((a, b) => a.slot - b.slot), active = st.activeId && st.mons[st.activeId] && !isTeam(st.mons[st.activeId]) ? [st.mons[st.activeId]] : [];
  const keep = q && q.keep != null ? String(q.keep) : null;          // (the Pokémon chosen in the list stays in it while searching)
  const rest = all.filter(m => !isTeam(m) && String(m.id) !== st.activeId && (match(m) || String(m.id) === keep)).sort((a, b) => ((b.level || 0) - (a.level || 0)) || ((b.quality || 0) - (a.quality || 0)));
  const shown = rest.slice(0, SHOWN), kept = keep && st.mons[keep] && shown.indexOf(st.mons[keep]) < 0 && rest.indexOf(st.mons[keep]) >= 0 ? [st.mons[keep]] : [];
  const list = team.concat(active, shown, kept);
  return { pokemon: list.map(m => Object.assign({}, m)), activeId: st.activeId, readyAt: st.readyAt, kill: st.kill ? Object.assign({}, st.kill) : null, total: all.length, others: rest.length,
    dex: Object.assign({}, st.dex), bestiary: Object.assign({}, st.bestiary) };
}

function info() {
  return Object.keys(accounts).map(n => { const st = accounts[n], list = Object.keys(st.mons).map(k => st.mons[k]);
    return { n: Number(n), pokemon: list.length, team: list.filter(m => m.slot !== null && m.slot !== undefined).length, withGrowth: list.filter(m => m.growth).length, withQuality: list.filter(m => m.quality !== undefined).length,
      withTms: list.filter(m => m.tms && m.tms.length).length, active: !!(st.activeId && st.mons[st.activeId]), readyAgeSec: st.readyAt ? Math.round((Date.now() - st.readyAt) / 1000) : null,
      killsRead: st.kills, killShape: st.killShape, dexShape: st.dexShape, coins: coinsCheck(st.session, st.amuletUntil > Date.now() ? 0.2 : 0) };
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
}

module.exports = { init, handle, kill, wantKill, get, info, findPokemon, coinsCheck, KILL_EVERY_MS, SHOWN, _setCoinRanges: m => { coinRanges = m; }, _state: accounts, _reset: () => { Object.keys(accounts).forEach(k => delete accounts[k]); } };
