// type-chart.mjs (lang-79, the Leveling tool): the type chart the hunt model needs (attacking type -> defending type -> multiplier; 1 is left out).
// The game keeps it in its CODE (boot-*.js), not in its data module. When a copy of that file is saved as tools/boot.js (see tools/README.md), the chart is
// read from it; otherwise the standard chart below is used. readBoot() also says where the two differ, so a game change cannot slip in unseen.
import { existsSync, readFileSync } from 'fs';

export const STANDARD = {
  NORMAL: { ROCK: 0.5, GHOST: 0, STEEL: 0.5 },
  FIRE: { FIRE: 0.5, WATER: 0.5, GRASS: 2, ICE: 2, BUG: 2, ROCK: 0.5, DRAGON: 0.5, STEEL: 2 },
  WATER: { FIRE: 2, WATER: 0.5, GRASS: 0.5, GROUND: 2, ROCK: 2, DRAGON: 0.5 },
  ELECTRIC: { WATER: 2, ELECTRIC: 0.5, GRASS: 0.5, GROUND: 0, FLYING: 2, DRAGON: 0.5 },
  GRASS: { FIRE: 0.5, WATER: 2, GRASS: 0.5, POISON: 0.5, GROUND: 2, FLYING: 0.5, BUG: 0.5, ROCK: 2, DRAGON: 0.5, STEEL: 0.5 },
  ICE: { FIRE: 0.5, WATER: 0.5, GRASS: 2, ICE: 0.5, GROUND: 2, FLYING: 2, DRAGON: 2, STEEL: 0.5 },
  FIGHTING: { NORMAL: 2, ICE: 2, POISON: 0.5, FLYING: 0.5, PSYCHIC: 0.5, BUG: 0.5, ROCK: 2, GHOST: 0, DARK: 2, STEEL: 2, FAIRY: 0.5 },
  POISON: { GRASS: 2, POISON: 0.5, GROUND: 0.5, ROCK: 0.5, GHOST: 0.5, STEEL: 0, FAIRY: 2 },
  GROUND: { FIRE: 2, ELECTRIC: 2, GRASS: 0.5, POISON: 2, FLYING: 0, BUG: 0.5, ROCK: 2, STEEL: 2 },
  FLYING: { ELECTRIC: 0.5, GRASS: 2, FIGHTING: 2, BUG: 2, ROCK: 0.5, STEEL: 0.5 },
  PSYCHIC: { FIGHTING: 2, POISON: 2, PSYCHIC: 0.5, DARK: 0, STEEL: 0.5 },
  BUG: { FIRE: 0.5, GRASS: 2, FIGHTING: 0.5, POISON: 0.5, FLYING: 0.5, PSYCHIC: 2, GHOST: 0.5, DARK: 2, STEEL: 0.5, FAIRY: 0.5 },
  ROCK: { FIRE: 2, ICE: 2, FIGHTING: 0.5, GROUND: 0.5, FLYING: 2, BUG: 2, STEEL: 0.5 },
  GHOST: { NORMAL: 0, PSYCHIC: 2, GHOST: 2, DARK: 0.5 },
  DRAGON: { DRAGON: 2, STEEL: 0.5, FAIRY: 0 },
  DARK: { FIGHTING: 0.5, PSYCHIC: 2, GHOST: 2, DARK: 0.5, FAIRY: 0.5 },
  STEEL: { FIRE: 0.5, WATER: 0.5, ELECTRIC: 0.5, ICE: 2, ROCK: 2, STEEL: 0.5, FAIRY: 2 },
  FAIRY: { FIRE: 0.5, FIGHTING: 2, POISON: 0.5, DRAGON: 2, DARK: 2, STEEL: 0.5 }
};

// the chart inside the game's boot-*.js: "={NORMAL:{ROCK:.5,...},...}" (minified, so the keys have no quotes and 0.5 is written .5)
export function parseBoot(text) {
  const at = text.search(/=\{NORMAL:\{ROCK:/);
  if (at < 0) return null;
  let depth = 0, j = at + 1;
  for (; j < text.length; j++) { if (text[j] === '{') depth++; else if (text[j] === '}') { depth--; if (depth === 0) break; } }
  try { return JSON.parse(text.slice(at + 1, j + 1).replace(/([A-Z]+):/g, '"$1":').replace(/([:,])\./g, '$10.')); } catch (e) { return null; }
}

// the differences between two charts, as "FIRE>GRASS 2 vs 2.5" lines
export function differences(a, b) {
  const out = [], types = new Set(Object.keys(a).concat(Object.keys(b)));
  for (const t of types) {
    const x = a[t] || {}, y = b[t] || {};
    for (const d of new Set(Object.keys(x).concat(Object.keys(y)))) { const u = x[d] === undefined ? 1 : x[d], v = y[d] === undefined ? 1 : y[d]; if (u !== v) out.push(t + '>' + d + ' ' + u + ' vs ' + v); }
  }
  return out;
}

// the chart to build with: the game's own (tools/boot.js) when it is there, otherwise the standard one
export function chartFor(bootPath = './tools/boot.js') {
  if (!existsSync(bootPath)) return { chart: STANDARD, source: 'standard (no tools/boot.js)', diffs: [] };
  const game = parseBoot(readFileSync(bootPath, 'utf8'));
  if (!game) throw new Error('tools/boot.js: the type chart was not found in it (the game changed more than expected: see tools/README.md)');
  return { chart: game, source: 'the game (tools/boot.js)', diffs: differences(STANDARD, game) };
}
