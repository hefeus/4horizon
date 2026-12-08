import { writeFileSync } from 'fs';
import { loadGame } from './game-exports.mjs';
import { chartFor } from './type-chart.mjs';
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
const out = [];

for (const h of G.H) {
  if (h.fishing) continue;
  let loot = 0, rare = 0;
  for (const id of h.species) {
    for (const d of G.aa(id)) {
      const p = d.chance / 1e5, qty = (d.min + d.max) / 2, v = price[d.item] || 0;
      if (v >= JACKPOT_FROM) rare += p;
      else loot += p * qty * v;
    }
  }
  const n = h.species.length;
  out.push({
    id: h.id, name: h.name, level: h.level, unlock: G.h(h), type: h.type, site: h.site, site: h.site,
    region: G.s(h.species[0]),
    species: h.species.map(id => G.a(id).name),
    ids: h.species,
    xp: (x => (x === null ? null : round(x)))(xpPerKill(h)), loot: round(loot / n, 2), rare: round(rare / n, 6), coins: round(coinsOf(G.s(h.species[0]), h.level), 1), coinR: coinRange(G.s(h.species[0]), h.level),
    sells: h.species.map(id => G.a(id).sellValue)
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

// every damaging move: [type, P(hysical) or S(pecial), power, name]
const moves = {};
for (const m of G.am) {
  if (m.power > 0 && m.category !== 'STATUS') moves[m.id] = [m.type, m.category === 'SPECIAL' ? 'S' : 'P', m.power, m.name];
}

const wanted = ['poke-ball', 'great-ball', 'ultra-ball', 'luxury-ball'];
const balls = G.I.filter(x => wanted.includes(x.id)).map(x => ({
  id: x.id, name: x.name, captureValue: x.captureValue,
  price: x.buyPrice || 0, diamonds: x.id === 'luxury-ball', catchRate: x.catchRate || 1
}));

writeFileSync('hunt-data.js', 'window.HUNT_DATA = ' + JSON.stringify({
  qualityAvg: round(qualityAvg, 4), jackpotFrom: JACKPOT_FROM, balls: balls, hunts: out,
  species: species, moves: moves, tms: tms, dropItems: dropItems,
  cfg: { wild: cfg.wild, combat: cfg.combat, moves: cfg.moves, capture: { baseCatchChance: (cfg.capture || {}).baseCatchChance },
    tm: cfg.tm, killXpCurve: cfg.killXpCurve, vipXpBonus: cfg.vipXpBonus, dexMastery: cfg.dexMastery, goldenAmulet: cfg.goldenAmulet, dailyTypes: Object.assign({}, cfg.dailyTypes, g.dailySchedule), entryPenalty: cfg.entryPenalty,
    typeChart: tc.chart }
}) + ';');

console.log('hunts: ' + out.length + ', species: ' + Object.keys(species).length + ', damaging moves: ' + Object.keys(moves).length + ', items that drop: ' + dropItems.length);
console.log('Haunter at Lv 89 can use: ' + species[93].l.filter(e => e[1] <= 89 && moves[e[0]]).map(e => moves[e[0]][3]).join(', '));


