// field-sim.js (lang-82): the Leveling tool's hunt simulation, our own code following the hunt rules that the game's developers confirmed
// (2026-12-08): the fighter targets the nearest free wild by walking path, walks until one of its moves reaches it, the wild it locks walks
// to it, the other wilds wander near the player, a new wild appears 12-20 tiles away 8 s after a kill, all on the hunt's own map and on the
// server's 250 ms ticks. Checked kill by kill against the game's own field code (17 hunt + Pokemon pairs, same random seed: identical).
// It runs no game code and asks the game for nothing. Works in the main process, the window and a worker (UMD: FIELD_SIM / require).
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else { root.FIELD_SIM = api; root.FIELD_SIM_SRC = '(' + factory.toString() + ')()'; } })(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const DIRS = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const DIAG = 1.4, DEFER_MS = 4000, PATH_SLACK = 8, TRIES = 200;

function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashText(text) { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) | 0; return h >>> 0; }

// ---- map ----
const wall = (map, x, y) => x < 0 || y < 0 || x >= map.cols || y >= map.rows || map.tiles[y * map.cols + x] === '#';
function canStep(map, from, d, blocked) {
  const x = from.x + d[0], y = from.y + d[1];
  if (wall(map, x, y) || blocked(x, y)) return false;
  return d[0] === 0 || d[1] === 0 || (!wall(map, from.x + d[0], from.y) && !wall(map, from.x, from.y + d[1]));
}
// Breadth-first search from `from`. Buffers are reused between calls: dist is -1 for tiles not reached.
let BUF = null;
function flood(map, from, blocked, limit = Infinity, ok = null, wanted = 0) {
  let found = Infinity, seen = 0;
  const n = map.cols * map.rows;
  if (!BUF || BUF.n !== n) BUF = { n, dist: new Int16Array(n), prev: new Int32Array(n), queue: new Int32Array(n) };
  const { dist, prev, queue } = BUF; let len = 0;
  if (BUF.last) for (let k = 0; k < BUF.lastLen; k++) dist[BUF.last[k]] = -1; else dist.fill(-1);
  const start = from.y * map.cols + from.x; dist[start] = 0; prev[start] = -1; queue[len++] = start;
  const cols = map.cols, tiles = map.tiles, rows = map.rows;
  for (let q = 0; q < len; q++) {
    const at = queue[q]; if (dist[at] >= found) break;
    const px = at % cols, py = (at - px) / cols;
    for (let k = 0; k < 8; k++) {
      const dx = DIRS[k][0], dy = DIRS[k][1], x = px + dx, y = py + dy;
      if (Math.abs(x - from.x) > limit || Math.abs(y - from.y) > limit) continue;
      if (x < 0 || y < 0 || x >= cols || y >= rows || tiles[y * cols + x] === '#' || blocked(x, y)) continue;
      if (dx !== 0 && dy !== 0 && (tiles[py * cols + x] === '#' || tiles[y * cols + px] === '#')) continue;
      const to = y * cols + x;
      if (dist[to] === -1) { dist[to] = dist[at] + 1; prev[to] = at; queue[len++] = to; if (ok && found === Infinity && ok(to) && (!wanted || ++seen >= wanted)) found = dist[to]; }
    }
  }
  BUF.last = queue; BUF.lastLen = len;
  return { dist, prev, queue, len };
}
// lowest distance first, then lowest tile index: the order a full scan of the map would give
function bestOf(f, ok) { let best = -1; for (let k = 1; k < f.len; k++) { const i = f.queue[k], d = f.dist[i]; if (d <= 0 || (best !== -1 && (d > f.dist[best] || (d === f.dist[best] && i > best)))) continue; if (ok(i)) best = i; } return best; }
const tileOf = (map, i) => ({ x: i % map.cols, y: Math.floor(i / map.cols) });
function firstStep(map, dist, prev, goal) { let i = goal; while (prev[i] !== -1 && dist[prev[i]] > 0) i = prev[i]; return tileOf(map, i); }
// next tile toward the nearest tile within `reach` of the goal, or null when already there or stuck
function stepToward(map, from, goal, reach, blocked, limit = cheb(from, goal) + PATH_SLACK) {
  if (cheb(from, goal) <= reach) return null;
  const cols = map.cols, ok = i => Math.max(Math.abs(i % cols - goal.x), Math.abs(Math.floor(i / cols) - goal.y)) <= reach;
  const f = flood(map, from, blocked, limit, ok), best = bestOf(f, ok);
  return best === -1 ? null : firstStep(map, f.dist, f.prev, best);
}
const inLine = (a, b, half) => {
  if (half <= 0) return a.x === b.x || a.y === b.y;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  return (dx === 0 && dy === 0) || (dx >= dy ? dy <= half : dx <= half);
};
const lineWalkOk = (a, b, half) => half <= 0 ? a.x === b.x || a.y === b.y : Math.abs(a.x - b.x) <= half || Math.abs(a.y - b.y) <= half;
function stepToLine(map, from, goal, range, blocked, half) {
  if (lineWalkOk(from, goal, half)) return stepToward(map, from, goal, range, blocked);
  const ok = i => { const t = tileOf(map, i); if (!lineWalkOk(t, goal, half)) return false; const c = cheb(t, goal); return c >= 1 && c <= range; };
  const f = flood(map, from, blocked, cheb(from, goal) + PATH_SLACK, ok), best = bestOf(f, ok);
  return best === -1 ? stepToward(map, from, goal, range, blocked) : firstStep(map, f.dist, f.prev, best);
}
const shapeReaches = (a, b, shape) => inLine(a, b, shape.halfWidth) && cheb(a, b) <= shape.range;
function approach(map, from, goal, blocked, shape) {
  if (shape) { if (shapeReaches(from, goal, shape)) return null; const s = stepToLine(map, from, goal, shape.range, blocked, shape.halfWidth); if (s) return s; }
  return stepToward(map, from, goal, 1, blocked);
}
const anyStep = (map, from, goal, reach, blocked) => stepToward(map, from, goal, reach, blocked) ?? stepToward(map, from, goal, reach, blocked, Infinity) ?? stepToward(map, from, goal, reach, () => false, Infinity);
function fighterStep(map, from, goal, blocked, trainer, shape) {
  const s = approach(map, from, goal, blocked, shape), done = cheb(from, goal) <= 1 || (shape !== null && shapeReaches(from, goal, shape));
  if (s || done) return s;
  const pass = (x, y) => !(x === trainer.x && y === trainer.y) && blocked(x, y);
  return approach(map, from, goal, pass, shape) ?? anyStep(map, from, goal, 1, pass);
}
function randomTile(map, rng, c, r, ok) {
  const x0 = Math.max(1, Math.floor(c.x - r)), y0 = Math.max(1, Math.floor(c.y - r)), x1 = Math.min(map.cols - 2, Math.ceil(c.x + r)), y1 = Math.min(map.rows - 2, Math.ceil(c.y + r));
  if (x1 < x0 || y1 < y0) return null;
  for (let k = 0; k < TRIES; k++) { const t = { x: x0 + Math.floor(rng() * (x1 - x0 + 1)), y: y0 + Math.floor(rng() * (y1 - y0 + 1)) }; if (!wall(map, t.x, t.y) && ok(t)) return t; }
  return null;
}
function openness(map, t) {
  let n = 0;
  for (const d of DIRS) if ((d[0] === 0 || d[1] === 0) && !wall(map, t.x + d[0], t.y + d[1])) n++;
  let m = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = t.x + dx, y = t.y + dy; if (x >= 0 && y >= 0 && x < map.cols && y < map.rows && !wall(map, x, y)) m++; }
  return { orth: n, score: n + m };
}
function nearestFree(map, from, used) {
  const { dist } = flood(map, from, () => false); let best = -1;
  for (let i = 0; i < dist.length; i++) { if (dist[i] < 0 || (best !== -1 && dist[i] >= dist[best])) continue; const t = tileOf(map, i); if (!used(t.x, t.y)) best = i; }
  return best === -1 ? null : tileOf(map, best);
}
function reachCount(map, from, block) { const { dist } = flood(map, from, (x, y) => block !== null && x === block.x && y === block.y); let n = 0; for (const d of dist) if (d >= 0) n++; return n; }
function trainerSpot(map, from, used) {
  const all = reachCount(map, from, null) - 1; let best = null, most = -1;
  for (const d of DIRS) { const t = { x: from.x + d[0], y: from.y + d[1] }; if (wall(map, t.x, t.y) || used(t.x, t.y)) continue; const n = reachCount(map, from, t); if (n >= all) return t; if (n > most) { most = n; best = t; } }
  return best;
}

// ---- maps built from the game data (build time) ----
function sealed(map) { const { dist } = flood(map, map.start, () => false); const t = [...map.tiles]; for (let i = 0; i < t.length; i++) if (t[i] !== '#' && dist[i] === -1) t[i] = '#'; return { ...map, tiles: t.join('') }; }
function generatedMap(huntId, theme, cols = 128, rows = 96) {
  const rng = seeded(hashText(huntId)), density = theme === 'forest' ? 0.16 : theme === 'cave' || theme === 'mountain' || theme === 'volcano' ? 0.12 : 0.09;
  const t = new Array(cols * rows), cx = cols >> 1, cy = rows >> 1, keep = (x, y) => Math.abs(x - cx) <= 3 && Math.abs(y - cy) <= 2;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const edge = x < 2 || y < 2 || x >= cols - 2 || y >= rows - 2; if (edge) t[y * cols + x] = '#'; else { const r = rng(); t[y * cols + x] = r < 0.08 ? '*' : r < 0.4 ? ',' : '.'; } }
  const blobs = Math.round(cols * rows * density / 9);
  for (let k = 0; k < blobs; k++) {
    const bx = 2 + Math.floor(rng() * (cols - 4)), by = 2 + Math.floor(rng() * (rows - 4)), rx = 1 + rng() * 2.5, ry = 1 + rng() * 2;
    for (let y = Math.floor(by - ry); y <= Math.ceil(by + ry); y++) for (let x = Math.floor(bx - rx); x <= Math.ceil(bx + rx); x++) {
      if (x < 2 || y < 2 || x >= cols - 2 || y >= rows - 2 || keep(x, y)) continue;
      if (((x - bx) / rx) ** 2 + ((y - by) / ry) ** 2 <= 1 && rng() < 0.85) t[y * cols + x] = '#';
    }
  }
  for (let k = 0; k < cols * rows * density * 0.25; k++) { const x = 2 + Math.floor(rng() * (cols - 4)), y = 2 + Math.floor(rng() * (rows - 4)); if (!keep(x, y)) t[y * cols + x] = '#'; }
  return sealed({ cols, rows, tiles: t.join(''), start: { x: cx, y: cy } });
}
function drawnMap(m, minScore) {
  const want = m.start ? { x: m.start.x - m.source.x0, y: m.start.y - m.source.y0 } : { x: m.cols >> 1, y: m.rows >> 1 };
  const map = { cols: m.cols, rows: m.rows, tiles: m.tiles }, good = t => { const o = openness(map, t); return o.orth >= 2 && o.score >= minScore; };
  let start = null;
  if (want.x >= 0 && want.y >= 0 && want.x < m.cols && want.y < m.rows && !wall(map, want.x, want.y) && good(want)) start = want;
  else {
    let best = null, bd = Infinity, bs = -1, near = null, nd = Infinity;
    for (let i = 0; i < m.tiles.length; i++) {
      if (m.tiles[i] === '#') continue; const t = tileOf(map, i), d = (t.x - want.x) ** 2 + (t.y - want.y) ** 2;
      if (d < nd) { nd = d; near = t; }
      const o = openness(map, t); if (o.orth < 2 || o.score < minScore) continue;
      if (d < bd || (d === bd && o.score > bs)) { bd = d; bs = o.score; best = t; }
    }
    start = best ?? near;
  }
  return sealed({ ...map, start });
}


// ---- maps stored in hunt-data.js: { c: cols, r: rows, s: [x, y] start, w: run lengths, open tiles first, then walls, then open... } ----
function packMap(map) { const runs = []; let open = true, n = 0; for (const ch of map.tiles) { if ((ch === '#') === !open) n++; else { runs.push(n); n = 1; open = !open; } } runs.push(n); return { c: map.cols, r: map.rows, s: [map.start.x, map.start.y], w: runs }; }
function unpackMap(p) { let t = '', open = true; for (const n of p.w) { t += (open ? '.' : '#').repeat(n); open = !open; } return { cols: p.c, rows: p.r, tiles: t, start: { x: p.s[0], y: p.s[1] } }; }

// ---- fight ----
function effectiveness(cfg, chart, type, defTypes) {
  let raw = 1; for (const t of defTypes) raw *= chart[type]?.[t] ?? 1;
  const v = raw === 0 ? cfg.combat.immuneRawMultiplier : raw, a = cfg.combat.typeAmplification;
  return v > 1 ? 1 + a * (v - 1) : v < 1 ? v / a : v;
}
const tierOf = e => e > 1 ? 0 : e === 1 ? 1 : 2;
function rawHit(cfg, chart, att, def, move) {
  const phys = move.category === 'PHYSICAL', A = phys ? att.stats.atk : att.stats.spa, D = phys ? def.stats.def : def.stats.spd;
  const base = (2 * att.level / 5 + 2) * move.power * (A / Math.max(1, D)) / 50 + 2, c = cfg.combat;
  const lv = Math.min(c.levelAdvantageMax, Math.max(c.levelAdvantageMin, 1 + c.levelAdvantagePerLevel * (att.level - def.level)));
  return base * (att.types.includes(move.type) ? c.stab : 1) * effectiveness(cfg, chart, move.type, def.types) * lv;
}
const rangeOf = (cfg, m) => m.range != null ? m.range : m.category === 'SPECIAL' ? cfg.moves.rangeSpecial : cfg.moves.rangePhysical;
const aimOk = (m, a, b) => !m.line || inLine(a, b, m.halfWidth || 0);
function intervalOf(cfg, spe) { const m = cfg.moves, r = Math.min(1, Math.max(0, spe) / m.attackIntervalFastestSpe); return Math.round(m.attackIntervalMaxMs - (m.attackIntervalMaxMs - m.attackIntervalMinMs) * r); }

function makePos(t, now) { return { x: t.x, y: t.y, stepAt: now, stepMs: 0, nextStepAt: now }; }
const canMove = (cfg, pos, now) => now + cfg.tickMs > pos.nextStepAt;
function moveTo(pos, to, ms, now) { const ms2 = Math.round(to.x !== pos.x && to.y !== pos.y ? ms * DIAG : ms), at = Math.max(now, pos.nextStepAt); pos.x = to.x; pos.y = to.y; pos.stepAt = at; pos.stepMs = ms2; pos.nextStepAt = at + ms2; }
const scaled = (ms, bonus) => Math.round(ms / (1 + Math.max(0, bonus || 0)));

/**
 * One solo hunt. hunt: { id, map, species: [{ id, level, types, stats, hp, moves }] }, fighter: { level, types, stats,
 * moves: [{ id, type, category, power, cooldownMs, range, line, halfWidth }], speedBonus, talent: {TYPE: share}, prey: {speciesId: share}, berry }.
 * Returns kills, own hits and the time from each kill to the next own first hit.
 */
function simulate(cfg, chart, hunt, fighter, opt = {}) {
  const rng = seeded(opt.seed ?? 12345), map = hunt.map, P = cfg.population, M = cfg.movement, over = P.huntOverrides?.[hunt.id] || {};
  const occ = new Uint8Array(map.cols * map.rows), used = (x, y) => occ[y * map.cols + x] > 0;
  const occAdd = p => occ[p.y * map.cols + p.x]++, occDel = p => { const i = p.y * map.cols + p.x; if (occ[i] > 0) occ[i]--; };
  const usedBut = p => (x, y) => !(x === p.x && y === p.y) && used(x, y);
  const population = over.targetPopulation ?? P.targetPopulation;
  const wildScale = cfg.combat.playerDamageScale / cfg.wild.defenseMultiplier;
  let mobs = [], respawns = [], slot = 0;
  const startTile = nearestFree(map, map.start, used) ?? map.start, me = makePos(startTile, 0); occAdd(me);
  const trainerTile = trainerSpot(map, startTile, used) ?? nearestFree(map, startTile, used) ?? startTile, tr = makePos(trainerTile, 0); occAdd(tr);
  const st = { target: null, picked: { x: startTile.x, y: startTile.y }, heading: { x: 0, y: 0 }, ready: new Map(), deferSince: null, nextAttack: 0 };
  const expected = () => mobs.reduce((n, m) => n + (m.dead ? 0 : 1), 0) + respawns.length;
  function spawnTile(near) {
    if (near) { const s = map.start, t = randomTile(map, rng, s, M.spawnMaxDistance, a => { if (used(a.x, a.y) || openness(map, a).score < P.minEntranceScore) return false; const d = cheb(a, s); return d >= M.spawnMinDistance && d <= M.spawnMaxDistance; }); if (t) return t; }
    const lo = over.respawnMinDistance ?? P.respawnMinDistance, hi = over.respawnMaxDistance ?? P.respawnMaxDistance, free = h => !used(h.x, h.y) && cheb(h, me) >= P.spawnMinDistance;
    rng(); // the game picks one fighter of the party here
    return randomTile(map, rng, me, hi, h => { if (!free(h)) return false; const d = cheb(h, me); return d >= lo && d <= hi; }) ?? randomTile(map, rng, { x: map.cols / 2, y: map.rows / 2 }, Math.max(map.cols, map.rows), free);
  }
  function spawn(now, near) {
    const tile = spawnTile(near); if (!tile) return;
    const sp = hunt.species[Math.floor(rng() * hunt.species.length)], pos = makePos(tile, now);
    pos.nextStepAt = now + M.wanderPauseMinMs * rng(); rng(); rng(); // facing and shiny rolls
    const mob = { slot: slot++, sp, level: sp.level, types: sp.types, stats: sp.stats, hp: sp.hp, dead: false, diedAt: 0, foe: false, nextAttack: 0, pos };
    mobs.push(mob); occAdd(pos);
  }
  { const n = population - expected(), near = Math.min(P.initialNear, n); for (let k = 0; k < n; k++) spawn(0, k < near); }
  const interval = intervalOf(cfg, fighter.stats.spe), stepMs = scaled(M.fighterStepMs, fighter.speedBonus), trStepMs = scaled(M.trainerStepMs, fighter.speedBonus);
  const scale = (mv, sp) => wildScale * (1 + (fighter.talent?.[mv.type] ?? 0)) * (1 + (fighter.prey?.[sp] ?? 0)) * (1 + (fighter.berry ?? 0));
  const pick = (moves, mob) => { let b = moves[0], bt = 3, bd = -1; for (const m of moves) { const t = tierOf(effectiveness(cfg, chart, m.type, mob.types)), d = rawHit(cfg, chart, fighter, mob, m) * (1 + (fighter.talent?.[m.type] ?? 0)); if (t < bt || (t === bt && d > bd)) { b = m; bt = t; bd = d; } } return b; };
  const readyAll = now => fighter.moves.filter(m => (st.ready.get(m.id) ?? 0) <= now);
  function chooseTarget() {
    const cur = mobs.find(m => m.slot === st.target && !m.dead); if (cur) return cur;
    if (!mobs.some(m => !m.dead)) return null;
    const moved = { x: me.x - st.picked.x, y: me.y - st.picked.y };
    if (Math.abs(moved.x) + Math.abs(moved.y) >= M.headingSteps) st.heading = moved;
    st.picked = { x: me.x, y: me.y };
    const spots = new Set(); for (const m of mobs) if (!m.dead) spots.add(m.pos.y * map.cols + m.pos.x);
    const { dist, prev } = flood(map, me, () => false, Infinity, i => spots.has(i), spots.size), hasHeading = st.heading.x !== 0 || st.heading.y !== 0;
    const early = p => { let i = p.y * map.cols + p.x; while (dist[i] > M.headingSteps && prev[i] >= 0) i = prev[i]; return { x: i % map.cols - me.x, y: Math.floor(i / map.cols) - me.y }; };
    let best = null, bestCost = Infinity;
    for (const m of mobs) {
      if (m.dead) continue;
      const d = dist[m.pos.y * map.cols + m.pos.x], cost0 = d >= 0 ? d : cheb(m.pos, me) + map.cols + map.rows;
      const dir = hasHeading && d > 0 ? early(m.pos) : null, back = dir !== null && dir.x * st.heading.x + dir.y * st.heading.y < 0;
      const cost = cost0 + (back && !m.foe ? M.backtrackPenalty : 0);
      if (cost < bestCost) { best = m; bestCost = cost; }
    }
    st.target = best ? best.slot : null; return best;
  }
  const log = { kills: 0, hits: 0, engage: [], killAt: [] }; let lastKill = null;
  const end = opt.ms ?? 3.6e6;
  for (let now = 0; now <= end; now += cfg.tickMs) {
    mobs = mobs.filter(m => !(m.dead && now - m.diedAt > cfg.corpseMs));
    for (let k = respawns.length - 1; k >= 0; k--) if (respawns[k] <= now) { respawns.splice(k, 1); spawn(now, false); }
    // trainer follows
    if (canMove(cfg, tr, now) && cheb(tr, me) > M.trainerFollowDistance) { const s = anyStep(map, tr, me, 1, usedBut(tr)); if (s) { occDel(tr); moveTo(tr, s, trStepMs, now); occAdd(tr); } }
    const mob = chooseTarget(); let busy = null;
    if (mob) {
      busy = mob; if (!mob.foe) { mob.foe = true; mob.pos.nextStepAt = Math.min(mob.pos.nextStepAt, mob.pos.stepAt + mob.pos.stepMs); }
      const d = cheb(me, mob.pos);
      let can = now >= st.nextAttack ? fighter.moves.filter(m => rangeOf(cfg, m) >= d && (st.ready.get(m.id) ?? 0) <= now && aimOk(m, me, mob.pos)) : [];
      if (can.length) {
        const tier = m => tierOf(effectiveness(cfg, chart, m.type, mob.types)), all = Math.min(...readyAll(now).map(tier)), here = Math.min(...can.map(tier));
        if (all < here) { if (st.deferSince === null) st.deferSince = now; if (now - st.deferSince < DEFER_MS) can = []; } else st.deferSince = null;
      }
      let killed = false;
      if (can.length) {
        st.deferSince = null; const mv = pick(can, mob);
        st.ready.set(mv.id, now + mv.cooldownMs); st.nextAttack = now + interval;
        const crit = rng() < cfg.combat.critChance, roll = cfg.combat.randomMin + rng() * (1 - cfg.combat.randomMin);
        const dmg = Math.max(1, Math.round(rawHit(cfg, chart, fighter, mob, mv) * roll * (crit ? cfg.combat.critMultiplier : 1) * scale(mv, mob.sp.id)));
        mob.hp = Math.max(0, mob.hp - dmg); log.hits++; if (lastKill !== null) { log.engage.push(now - lastKill); lastKill = null; }
        if (mob.hp === 0) {
          mob.dead = true; mob.diedAt = now; mob.foe = false; occDel(mob.pos); st.target = null;
          if (expected() < population) respawns.push(now + Math.round(P.respawnMs / (1 + (opt.spawnBonus || 0))));
          log.kills++; log.killAt.push(now); lastKill = now; killed = true; busy = null;
        }
      }
      if (!killed && canMove(cfg, me, now)) {
        const rd = readyAll(now), best = rd.length ? pick(rd, mob) : undefined, shape = best && best.line ? { range: rangeOf(cfg, best), halfWidth: best.halfWidth || 0 } : null;
        const s = fighterStep(map, me, mob.pos, usedBut(me), tr, shape);
        if (s && s.x === tr.x && s.y === tr.y) { const old = { x: me.x, y: me.y }; moveTo(me, tr, stepMs, now); moveTo(tr, old, trStepMs, now); }
        else if (s) { occDel(me); moveTo(me, s, stepMs, now); occAdd(me); }
      }
    }
    // wander
    for (const m of mobs) {
      if (m.dead || m.foe || m === busy || now < m.pos.nextStepAt || Math.abs(m.pos.x - me.x) > P.activeRadius || Math.abs(m.pos.y - me.y) > P.activeRadius) continue;
      let to = null;
      if (rng() < 0.7) { const ok = DIRS.filter(d => canStep(map, m.pos, d, usedBut(m.pos))); if (ok.length) { const d = ok[Math.floor(rng() * ok.length)]; to = { x: m.pos.x + d[0], y: m.pos.y + d[1] }; } }
      if (to) { occDel(m.pos); moveTo(m.pos, to, M.mobWanderStepMs, now); occAdd(m.pos); }
      m.pos.nextStepAt = now + M.wanderPauseMinMs + rng() * (M.wanderPauseMaxMs - M.wanderPauseMinMs);
    }
    // locked wilds chase and strike back (their damage is ignored: the fighter never faints here)
    for (const m of mobs) {
      if (m.dead || !m.foe) continue;
      if (canMove(cfg, m.pos, now) && cheb(m.pos, me) > 1) { const s = stepToward(map, m.pos, me, 1, usedBut(m.pos)); if (s) { occDel(m.pos); moveTo(m.pos, s, M.mobChaseStepMs, now); occAdd(m.pos); } }
      if (now < m.nextAttack) continue;
      const d = cheb(m.pos, me); if (!m.sp.moves.some(x => rangeOf(cfg, x) >= d && aimOk(x, m.pos, me))) continue;
      m.nextAttack = now + cfg.wild.attackIntervalMs * (0.8 + 0.4 * rng()); rng(); rng();
    }
  }
  return log;
}
// one hunt from the plain data leveling.js makes (simInput): its kills an hour, hits a kill and the mean time from a kill to the next first hit
const unpacked = new Map();
function runInput(input) {
  const key = JSON.stringify(input.hunt.map.s) + input.hunt.map.c + 'x' + input.hunt.map.r + ':' + input.hunt.map.w.length;
  if (!unpacked.has(key)) unpacked.set(key, unpackMap(input.hunt.map));
  const log = simulate(input.cfg, input.chart, Object.assign({}, input.hunt, { map: unpacked.get(key) }), input.fighter, input.opt), h = (input.opt.ms || 3.6e6) / 3.6e6;
  return { killsH: log.kills / h, hpk: log.kills ? log.hits / log.kills : null, engageMs: log.engage.length ? log.engage.reduce((a, b) => a + b, 0) / log.engage.length : null };
}
return { simulate, runInput, generatedMap, drawnMap, packMap, unpackMap, seeded, hashText, intervalOf, stepToward };
});
