// run-field-sim.js (lang-82): field-sim.js, the Leveling tool's hunt simulation. It was checked kill by kill against the game's own field code
// (outside the tests, as the game's files are never in the project: 17 hunt + Pokémon pairs, same random seed, identical kills and hits), and against
// the owner's real fights (Gliscor: Cacturne 758 kills/h real, 759 simulated; Nuzleaf 743 / 742). Here: its rules, on small made-up maps.
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 600))); c ? pass++ : fail++; };
const FS = require('./field-sim');
// the game's settings (cfg.field, cfg.combat... of hunt-data.js), copied here
const CFG = { tickMs: 250, corpseMs: 10000,
  population: { targetPopulation: 8, initialNear: 2, minEntranceScore: 10, respawnMs: 8000, spawnMinDistance: 5, respawnMinDistance: 12, respawnMaxDistance: 20, activeRadius: 24, huntOverrides: {} },
  movement: { fighterStepMs: 706, trainerStepMs: 706, mobChaseStepMs: 450, mobWanderStepMs: 650, wanderPauseMinMs: 1500, wanderPauseMaxMs: 4000, trainerFollowDistance: 2, spawnMinDistance: 3, spawnMaxDistance: 9, backtrackPenalty: 16, headingSteps: 3 },
  combat: { critChance: 0.06, critMultiplier: 1.5, stab: 1.5, typeAmplification: 1.5, immuneRawMultiplier: 0.25, randomMin: 0.85, playerDamageScale: 10, levelAdvantagePerLevel: 0.04, levelAdvantageMin: 0.5, levelAdvantageMax: 2 },
  wild: { attackIntervalMs: 2000, defenseMultiplier: 7.7 },
  moves: { rangeSpecial: 3, rangePhysical: 1, attackIntervalFastestSpe: 5000, attackIntervalMinMs: 900, attackIntervalMaxMs: 1800 } };
const CHART = { BUG: { GRASS: 2, FIRE: 0.5 }, GROUND: { GRASS: 0.5, FIRE: 2 } };
// an open 60 × 46 field with a few walls
function field(cols = 60, rows = 46, walls = []) { const t = []; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) t.push(x < 2 || y < 2 || x >= cols - 2 || y >= rows - 2 || walls.some(w => w(x, y)) ? '#' : '.'); return { cols, rows, tiles: t.join(''), start: { x: cols >> 1, y: rows >> 1 } }; }
const wildMon = { id: 1, level: 400, types: ['GRASS'], stats: { hp: 900, atk: 600, def: 700, spa: 600, spd: 700, spe: 500 }, hp: 8000, moves: [{ id: 'leafage', type: 'GRASS', category: 'PHYSICAL', power: 40 }] };
const hunt = (map, sp = [wildMon]) => ({ id: 'test', map, species: sp });
const cutter = { id: 'fury-cutter', type: 'BUG', category: 'PHYSICAL', power: 40, cooldownMs: 300, range: 5 };
const scissor = { id: 'x-scissor', type: 'BUG', category: 'PHYSICAL', power: 80, cooldownMs: 600 };
const quake = { id: 'earthquake', type: 'GROUND', category: 'PHYSICAL', power: 100, cooldownMs: 1200, range: 3 };
const mon = (moves, extra) => Object.assign({ level: 500, types: ['GROUND', 'FLYING'], stats: { hp: 2300, atk: 2100, def: 2600, spa: 1400, spd: 1900, spe: 2600 }, moves }, extra || {});
const run = (map, f, opt) => FS.simulate(CFG, CHART, hunt(map), f, Object.assign({ ms: 1.8e6, seed: 3 }, opt));
const perH = r => r.kills * 2, hpk = r => r.hits / r.kills, mean = a => a.reduce((s, x) => s + x, 0) / a.length;

// maps
const open = field(), m = FS.unpackMap(JSON.parse(JSON.stringify(FS.packMap(open))));
ok('a map packs into run lengths and comes back the same (only walls are kept)', m.tiles === open.tiles && m.cols === 60 && m.start.x === 30 && FS.packMap(open).w.length < 200);
const pocket = field(60, 46, [(x, y) => (x === 8 || x === 12) && y >= 6 && y <= 10, (x, y) => (y === 6 || y === 10) && x >= 8 && x <= 12]);
const sealed = FS.drawnMap(Object.assign({}, pocket, { start: null }), 10);
ok('a drawn map: the tiles that cannot be reached from the start are walled (a closed pocket)', sealed.tiles[8 * 60 + 10] === '#' && pocket.tiles[8 * 60 + 10] === '.');
const g1 = FS.generatedMap('bug-1', 'forest'), g2 = FS.generatedMap('bug-1', 'forest'), g3 = FS.generatedMap('bug-2', 'forest');
ok('a hunt without a drawn map: the same map from the same hunt id every time, another for another id (128 × 96, start open)', g1.tiles === g2.tiles && g1.tiles !== g3.tiles && g1.cols === 128 && g1.rows === 96 && g1.tiles[g1.start.y * 128 + g1.start.x] !== '#');

// paths
const wallMap = field(40, 20, [(x, y) => x === 20 && y >= 2 && y <= 15]);
const s = FS.stepToward(wallMap, { x: 15, y: 5 }, { x: 25, y: 5 }, 1, () => false);
ok('walking goes around a wall (the path), not into it: the first step from (15,5) to (25,5) heads down toward the gap', s && s.y === 6 && s.x <= 16, s);
ok('...no step when already within reach', FS.stepToward(wallMap, { x: 15, y: 5 }, { x: 16, y: 6 }, 1, () => false) === null);

// the fight
const a = run(open, mon([scissor])), b = run(open, mon([scissor]));
ok('the same seed gives the same hunt (kills, hits, every kill at the same time)', a.kills === b.kills && a.hits === b.hits && a.killAt.join() === b.killAt.join());
ok('...the numbers of a fixed case (open field, X-Scissor only, 30 min, seed 3): ' + a.kills + ' kills, ' + a.hits + ' hits', a.kills === 337 && a.hits === 657);          // (a change in field-sim.js that changes these must be checked against the game again)
ok('attacks land on server ticks: one hit at most every ' + FS.intervalOf(CFG, 2600) + ' ms rounded up to 250 ms (1500 ms)', a.killAt.every(t => t % 250 === 0) && FS.intervalOf(CFG, 2600) === 1332);
const r1 = [1, 2, 3, 4].map(seed => run(open, mon([scissor]), { seed })), r5 = [1, 2, 3, 4].map(seed => run(open, mon([cutter, scissor]), { seed }));
ok('a long-range move (Fury Cutter, range 5) opens from afar: the first hit comes sooner after a kill', mean(r5.map(r => mean(r.engage))) < mean(r1.map(r => mean(r.engage))), [mean(r5.map(r => mean(r.engage))), mean(r1.map(r => mean(r.engage)))]);
ok('...but it is weaker, so a kill takes more hits', mean(r5.map(hpk)) > mean(r1.map(hpk)), [mean(r5.map(hpk)), mean(r1.map(hpk))]);
const typed = run(open, mon([scissor, quake]));
ok('the game prefers the move of the best type: Earthquake (not very effective on Grass) is not used while X-Scissor (super effective) is', hpk(typed) <= hpk(a) + 0.05, [hpk(typed), hpk(a)]);
const fast = [1, 2, 3].map(seed => run(open, mon([scissor], { speedBonus: 0.5 }), { seed })), slow = [1, 2, 3].map(seed => run(open, mon([scissor]), { seed }));
ok('a speed boost (walking only) gives more kills per hour', mean(fast.map(perH)) > mean(slow.map(perH)) * 1.05, [mean(fast.map(perH)), mean(slow.map(perH))]);
const strong = run(open, mon([scissor], { talent: { BUG: 0.5 } }));
ok('a damage talent of the move’s type: fewer hits per kill', hpk(strong) < hpk(a), [hpk(strong), hpk(a)]);
const tough = run(open, mon([scissor]), {}), toughW = FS.simulate(CFG, CHART, hunt(open, [Object.assign({}, wildMon, { hp: 80000 })]), mon([scissor]), { ms: 1.8e6, seed: 3 });
ok('a wild with ten times the HP: far fewer kills', toughW.kills < tough.kills / 4, [toughW.kills, tough.kills]);
const narrow = field(60, 46, [(x, y) => y % 4 === 0 && x % 12 !== 6]);
ok('a cramped map (walls every 4 rows with gaps) is slower than the open field', run(narrow, mon([scissor])).kills < a.kills);
const t0 = Date.now(); run(open, mon([scissor]), { ms: 3.6e6 });
ok('one simulated hour takes well under 2 s', Date.now() - t0 < 2000, Date.now() - t0);

console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
