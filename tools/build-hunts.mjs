import { writeFileSync, readFileSync } from 'fs';
import { loadGame } from './game-exports.mjs';
import { chartFor } from './type-chart.mjs';
import { createRequire } from 'module';
const FS = createRequire(import.meta.url)('../field-sim.js');
// (the game's data is found by its content, not by the short names of its exports: see game-exports.mjs)
const g = await loadGame();
const G = { B: g.cfg, I: g.items, H: g.hunts, j: g.species, am: g.moves, a: g.speciesById, s: g.regionOf, aa: g.drops, h: g.unlockOf };
console.log('found in game-data.mjs: ' + Object.entries(g.names).map(([k, v]) => k + '=' + v).join(', '));

const cfg = G.B;
const price = {};
for (const it of G.I) price[it.id] = it.npcPrice || 0;

const QUALITY = [[0.05,0.85],[0.05,0.95],[0.3403846,1.05],[0.20,1.15],[0.10,1.25],
                 [0.10,1.35],[0.10,1.45],[0.05,1.55],[0.0067308,1.75],[0.0028846,1.8]];
const qualityAvg = QUALITY.reduce((s, [p, q]) => s + p * q, 0);

const JACKPOT_FROM = 10000;
// lang-82 (owner): the loot a kill is worth counts every drop at its NPC price, the valuable ones too (Escamas Belas, Fóssil Armadura...), except these two
const LOOT_LEFT_OUT = ['adupoke', 'eevee-fur'];
const bands = cfg.killXpHuntLevelBands || [];

function xpPerKill(h) {
  // since the game's update of 2026-11-03: a fixed XP per kill for the hunts of Nv. 150 and up (killXpCurve.fixedKillXp, the "EXP por abate" of
  // the Hunts panel); below that the game works it out from its minutes-per-level curve in code that is not in this file, so it is left empty
  // (4horizon itself does not use the XP per kill: it only uses the names, levels, unlock levels and Pokémon of the hunts)
  if (cfg.killXpCurve && Array.isArray(cfg.killXpCurve.fixedKillXp)) { const f = cfg.killXpCurve.fixedKillXp.find(x => x.level === h.level); return f ? f.xp : null; }
  const sp = G.a(h.species[0]);
  const base = cfg.killXpByHuntLevel[h.level] ?? sp.experience * cfg.killXpMultiplier;
  const band = bands.find(b => h.level >= b.minLevel && h.level <= b.maxLevel);
  return base * (band ? band.multiplier : 1) * cfg.regionKillXpMultiplier[G.s(h.species[0])];
}

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
// lang-79 (the Leveling tool's Gold mode): the gold coins of one kill, by the hunt's region and level (loot.regionGold: the middle of its range; Kanto has none)
function coinBand(region, level) {
  const bands = ((cfg.loot || {}).regionGold || {})[region] || [];
  let band = null; for (const b of bands) if (level >= b.fromLevel && (!band || b.fromLevel > band.fromLevel)) band = b;
  return band;
}
const coinsOf = (region, level) => { const b = coinBand(region, level); return b ? (b.min + b.max) / 2 : 0; };
const coinRange = (region, level) => { const b = coinBand(region, level); return b ? [b.min, b.max] : [0, 0]; };          // (the check of the Diagnostics: is a session's coins a kill inside it)
// lang-82: the base XP of a kill, as the game counts it: a table by hunt level (every level a hunt has). A level of killXpCurve.fixedKillXp takes the last
// fixed value at or below it; any other level gets the XP that levels a Pokémon from the hunt's unlock level to the next hunt level in the curve's minutes
// at its kills an hour (VIP on), × xpMultiplier; then highLevelCut from its level on. A kill gives the value of the highest level at or below its species' level.
function killXpTable() {
  const C = cfg.killXpCurve, pts = C.minutesPerLevel, last = pts[pts.length - 1];
  const minutesOf = L => { if (L >= last.level) return C.fromLastPoint.minutes + C.fromLastPoint.growthPerLevel * (L - last.level);
    const i = pts.findIndex(p => L <= p.level); if (i <= 0) return pts[0].minutes; const a = pts[i - 1], b = pts[i]; return a.minutes + (b.minutes - a.minutes) * (L - a.level) / (b.level - a.level); };
  const fixedAt = L => { let x = null; for (const f of C.fixedKillXp || []) { if (f.level > L) break; x = f.xp; } return x; };
  const toNext = L => 50 * L * L - 150 * L + 200;
  const hs = G.H.filter(h => !h.fishing), levels = [...new Set(hs.map(h => h.level))].sort((a, b) => a - b), t = [];
  levels.forEach((L, i) => {
    const f = fixedAt(L); if (f !== null) { t.push([L, f]); return; }
    const from = Math.min(...hs.filter(h => h.level === L).map(h => G.h(h))), to = levels[i + 1] ?? L + (L - (levels[i - 1] ?? 0));
    let xp = 0, min = 0; for (let x = from; x < to; x++) { xp += toNext(x); min += minutesOf(x); }
    t.push([L, Math.max(1, Math.round(xp / ((1 + cfg.vipXpBonus) * C.killsPerHour * (min / 60)) * C.xpMultiplier))]);
  });
  const cut = C.highLevelCut; if (cut) t.forEach(e => { if (e[0] >= cut.fromHuntLevel) e[1] = Math.max(1, Math.round(e[1] * cut.multiplier)); });
  return t;
}
const out = [];

// lang-82, the Leveling tool's field simulation: every hunt's map, ready to use (start tile found, closed-off pockets walled), only walls
// kept, packed as run lengths (FIELD_SIM.packMap). Hunts with a drawn map share it; a hunt without one gets the map the game makes from its id.
// Since the game's update of 2026-12-08 its drawn maps are in files of their own (loaded when a hunt opens), not in its data module: then the maps
// already in hunt-data.js are kept (a map does not change with a data update); a hunt on a map that is not there yet stops the build and says which.
const maps = {};
let oldMaps = null;
const keptMaps = () => { if (oldMaps === null) { oldMaps = {}; try { const t = readFileSync('hunt-data.js', 'utf8'); oldMaps = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).maps || {}; } catch (e) { oldMaps = {}; } } return oldMaps; };
const mapKey = h => {
  const key = h.map ? h.map : 'gen:' + h.id;
  if (maps[key]) return key;
  if (!h.map) maps[key] = FS.packMap(FS.generatedMap(h.id, h.theme));
  else if (g.mapOf) maps[key] = FS.packMap(FS.drawnMap(g.mapOf(h.map), cfg.population.minEntranceScore));
  else if (keptMaps()[key]) maps[key] = keptMaps()[key];
  else throw new Error('the map "' + h.map + '" of the hunt ' + h.id + ' is new: it is not in hunt-data.js yet and the game keeps its maps in files of their own now (see tools/README.md)');
  return key;
};

for (const h of G.H) {
  if (h.fishing) continue;
  let loot = 0, rare = 0;
  for (const id of h.species) {
    for (const d of G.aa(id)) {
      const p = d.chance / 1e5, qty = (d.min + d.max) / 2, v = price[d.item] || 0;
      if (v >= JACKPOT_FROM) rare += p;          // ('rare': the chance of a drop worth $10,000+, as before)
      if (LOOT_LEFT_OUT.indexOf(d.item) < 0) loot += p * qty * v;
    }
  }
  const n = h.species.length;
  out.push({
    id: h.id, name: h.name, level: h.level, unlock: G.h(h), type: h.type, site: h.site, site: h.site,
    region: G.s(h.species[0]),
    species: h.species.map(id => G.a(id).name),
    ids: h.species,
    xp: (x => (x === null ? null : round(x)))(xpPerKill(h)), loot: round(loot / n, 2), rare: round(rare / n, 6), coins: round(coinsOf(G.s(h.species[0]), h.level), 1), coinR: coinRange(G.s(h.species[0]), h.level),
    sells: h.species.map(id => G.a(id).sellValue),
    map: mapKey(h)
  });
}

// every species: types, base stats (hp, atk, def, spa, spd, spe), what it learns at which level, and (lang-79) the level it has in the wild (its hunts)
const species = {};
for (const s of G.j) {
  species[s.id] = {
    n: s.name, t: s.types,
    b: [s.base.hp, s.base.atk, s.base.def, s.base.spa, s.base.spd, s.base.spe],
    l: s.learnset.map(e => [e.move, e.level, e.cooldownMs]),
    h: s.huntLevel
  };
}

// lang-82: the moves a wild Pokémon uses (its own-type damaging moves first, in the order it learns them, then the others, up to wild.moves;
// a species with none uses moves.fallbackMove). The simulation only needs them to know when a wild can strike back.
const moveById = {}; for (const m of G.am) moveById[m.id] = m;
const damaging = id => { const m = moveById[id]; return m && m.category !== 'STATUS' && m.power > 0; };
function wildMoves(s) {
  const skip = ((cfg.wild.excludedMoves || []).find(x => x.species === s.id) || {}).moves || [], seen = new Set(), all = [];
  for (const e of s.learnset) { if (seen.has(e.move)) continue; seen.add(e.move); if (damaging(e.move) && !skip.includes(e.move)) all.push(e); }
  all.sort((a, b) => a.level - b.level);
  const own = all.filter(e => s.types.includes(moveById[e.move].type)), list = [...own, ...all.filter(e => !own.includes(e))].slice(0, cfg.wild.moves).map(e => e.move);
  return list.length ? list : [cfg.moves.fallbackMove];
}
for (const h of G.H) if (!h.fishing) for (const id of h.species) if (species[id] && !species[id].w) species[id].w = wildMoves(G.a(id));

// lang-79, the Leveling tool's item filter: what each species of a hunt drops, [item (its place in dropItems), chance in 100,000, min, max], and the items
// that drop ([id, name, kind]), toys left out; their pictures are item-icons/<id>.png (tools/fetch-item-icons.mjs)
const dropItems = [], dropAt = {}, itemById = {};
for (const it of G.I) itemById[it.id] = it;
const huntSpecies = new Set(); for (const h of G.H) if (!h.fishing) h.species.forEach(id => huntSpecies.add(id));
for (const id of huntSpecies) {
  if (!species[id]) continue;
  species[id].d = G.aa(id).filter(d => d.chance > 0 && (itemById[d.item] || {}).kind !== 'toy').map(d => {          // (toys left out: the owner does not want them in the list)
    if (dropAt[d.item] === undefined) { const it = itemById[d.item] || {}; dropAt[d.item] = dropItems.length; dropItems.push([d.item, it.name || d.item, it.kind || '']); }
    return [dropAt[d.item], d.chance, d.min, d.max];
  });
}

// lang-79, the Leveling tool: the TMs ([id, move, type, P or S, power]: a taught TM hits with the TM's own power), the week of the tipos do dia, and the type chart
if (!g.tms || !g.dailySchedule) throw new Error('game-data.mjs: could not find ' + (!g.tms ? 'the TMs (number, move, power, fragment)' : 'the tipos do dia (timeZone, schedule)') + ' (see tools/README.md)');
const tms = g.tms.map(t => [t.id, t.move, t.type, t.category === 'SPECIAL' ? 'S' : 'P', t.power]);
const tc = chartFor();
console.log('type chart: ' + tc.source + (tc.diffs.length ? ', DIFFERENT from the standard one in ' + tc.diffs.length + ': ' + tc.diffs.slice(0, 8).join(', ') : ''));

// every damaging move: [type, P(hysical) or S(pecial), power, name, range, line]
const moves = {};
for (const m of G.am) {
  if (m.power > 0 && m.category !== 'STATUS') moves[m.id] = [m.type, m.category === 'SPECIAL' ? 'S' : 'P', m.power, m.name,
    m.range != null ? m.range : null, g.moveLine(m.id) ? g.moveLineWidth(m.id) : null];          // lang-82: [4] its own range (null: the default), [5] aimed in a line: the line's half width
}


const wanted = ['poke-ball', 'great-ball', 'ultra-ball', 'luxury-ball'];
const balls = G.I.filter(x => wanted.includes(x.id)).map(x => ({
  id: x.id, name: x.name, captureValue: x.captureValue,
  price: x.buyPrice || 0, diamonds: x.id === 'luxury-ball', catchRate: x.catchRate || 1
}));

writeFileSync('hunt-data.js', 'window.HUNT_DATA = ' + JSON.stringify({
  qualityAvg: round(qualityAvg, 4), jackpotFrom: JACKPOT_FROM, balls: balls, hunts: out,
  species: species, moves: moves, tms: tms, dropItems: dropItems, maps: maps,
  cfg: { wild: cfg.wild, combat: cfg.combat, moves: cfg.moves, capture: { baseCatchChance: (cfg.capture || {}).baseCatchChance },
    tm: cfg.tm, killXpCurve: cfg.killXpCurve, killXpTable: killXpTable(), vipXpBonus: cfg.vipXpBonus, dexMastery: cfg.dexMastery, goldenAmulet: cfg.goldenAmulet, dailyTypes: Object.assign({}, cfg.dailyTypes, g.dailySchedule), entryPenalty: cfg.entryPenalty,
    typeChart: tc.chart,
    field: { tickMs: cfg.tickMs, corpseMs: cfg.corpseMs, population: cfg.population, movement: cfg.movement },          // lang-82: the field simulation
    speedBoost: { item: (cfg.boost || {}).speedBonus, event: (cfg.boost || {}).eventSpeedBonus, craft: ((cfg.professions || {}).buffs || {}).speed } }          // lang-81: the speed boosts (walking only), for the Leveling tool
}) + ';');

console.log('maps: ' + Object.keys(maps).length + ', ' + 'hunts: ' + out.length + ', species: ' + Object.keys(species).length + ', damaging moves: ' + Object.keys(moves).length + ', items that drop: ' + dropItems.length);
console.log('Haunter at Lv 89 can use: ' + species[93].l.filter(e => e[1] <= 89 && moves[e[0]]).map(e => moves[e[0]][3]).join(', '));


