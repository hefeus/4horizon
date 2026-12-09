// run-leveling.js (lang-79): leveling.js, the model of the Leveling tool, on a slice of the real hunt data (hunt-data.level.js). It must give what the owner's hunt guide
// gives (its code is copied below with its numbers written in, and run on the same data), and each piece is checked on its own: the type multipliers, the XP of a kill,
// the stats, the wild Pokémon, the moves (and TMs), the game day (Brasília), the ranking, the XP bonus.
const fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 600))); c ? pass++ : fail++; };
const box = { window: {} }; vm.runInNewContext(fs.readFileSync('hunt-data.level.js', 'utf8'), box);
const D = box.window.HUNT_DATA;
const LV = require('./leveling'), M = LV.make(D);
const near = (a, b, tol) => Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol);

// ---- the guide's own code (poke-horizon-hunt-guide.md, section 4), on the same data
const G = (() => {
  const chart = D.cfg.typeChart, C = D.cfg.combat, fk = D.cfg.killXpCurve.fixedKillXp;
  const mv = id => { const m = D.moves[id]; return m ? { type: m[0], category: m[1] === 'S' ? 'SPECIAL' : 'PHYSICAL', power: m[2] } : { power: 0 }; };
  const sp = id => { const s = D.species[id]; return { id: id, types: s.t, huntLevel: s.h, base: { hp: s.b[0], atk: s.b[1], def: s.b[2], spa: s.b[3], spd: s.b[4], spe: s.b[5] }, learnset: s.l.map(e => ({ move: e[0], level: e[1], cooldownMs: e[2] })) }; };
  const eff = (t, dT) => { let m = 1; for (const x of dT) { const v = chart[t] && chart[t][x]; m *= v === undefined ? 1 : v; } if (m === 0) m = C.immuneRawMultiplier; return m > 1 ? 1 + C.typeAmplification * (m - 1) : (m < 1 ? m / C.typeAmplification : 1); };
  const lvAdv = (a, b) => Math.min(2, Math.max(0.5, 1 + 0.04 * (a - b)));
  const xpFor = L => { let x; if (L <= fk[0].level) x = fk[0].xp * L / fk[0].level; else { const i = fk.findIndex(p => p.level >= L); if (i < 0) x = fk[fk.length - 1].xp; else { const a = fk[i - 1], b = fk[i]; x = a.xp + (b.xp - a.xp) * (L - a.level) / (b.level - a.level); } } return x * (L >= 100 ? 0.93 : 1); };
  const myMoves = (s, L) => s.learnset.filter(x => x.level <= L).map(x => Object.assign({}, mv(x.move), { cd: x.cooldownMs * 0.15 })).filter(m => m.power > 0).slice(-16);
  const dmgRaw = (aL, aS, aT, dL, dS, dT, m) => { const atk = m.category == 'PHYSICAL' ? aS.atk : aS.spa, df = m.category == 'PHYSICAL' ? dS.def : dS.spd; return ((2 * aL / 5 + 2) * m.power * atk / df / 50 + 2) * (aT.includes(m.type) ? 1.5 : 1) * eff(m.type, dT) * lvAdv(aL, dL); };
  const wildOf = id => { const s = sp(id), L = s.huntLevel, o = {}; for (const st of ['hp', 'atk', 'def', 'spa', 'spd', 'spe']) o[st] = Math.round((s.base[st] + 32) * L / 100); return { sp: s, L, o, types: s.types, hp: o.hp * 60 }; };
  function killSim(me, w, walk = 4000, N = 60) {
    const ms = myMoves(me.sp, me.L), interval = 1800 - 900 * Math.min(1, me.o.spe / 5000), ready = ms.map(() => -1e9);
    let t = 0, kills = 0, hits = 0; const grp = m => { const e = eff(m.type, w.types); return e > 1 ? 2 : (e < 1 ? 0 : 1); };
    const Dm = m => dmgRaw(me.L, me.o, me.types, w.L, w.o, w.types, m) * 10 / 7.7 * 0.925 * 1.03;
    for (let k = 0; k < N; k++) { let hp = w.hp; while (hp > 0) {
      let best = -1, bk = null; ms.forEach((m, i) => { if (ready[i] <= t) { const kk = [grp(m), Dm(m)]; if (!bk || kk[0] > bk[0] || (kk[0] == bk[0] && kk[1] > bk[1])) { bk = kk; best = i; } } });
      let wait = null; ms.forEach((m, i) => { if (ready[i] > t && ready[i] - t <= 4000 && grp(m) > (bk ? bk[0] : -1)) wait = Math.min(wait === null ? 1e9 : wait, ready[i]); });
      if (wait !== null) { t = wait; continue; } if (best < 0) { t = Math.min(...ready); continue; }
      hp -= Dm(ms[best]); ready[best] = t + ms[best].cd; hits++; t += interval; }
      kills++; t += walk; }
    return { ms: t / kills, hpk: hits / kills };
  }
  function rank(me, daily, lo, hi) { const res = [];
    for (const h of D.hunts) { if (h.level > hi || h.level < lo) continue;
      let tms = 0, hpk = 0; for (const id of h.ids) { const r = killSim(me, wildOf(id)); tms += r.ms; hpk += r.hpk; }
      tms /= h.ids.length; hpk /= h.ids.length; const isD = daily.includes(h.type);
      res.push({ n: h.name, L: h.level, d: isD, hpk: hpk, xph: 3.6e6 / tms * xpFor(h.level) * 1.76 * (isD ? 1.25 : 1) * 1.384 }); }
    res.sort((a, b) => b.xph - a.xph); return res; }
  return { sp, rank, eff, xpFor };
})();

// the guide's example: Swampert Lv 677 with the stats of its card, the hunts of Lv 250 to 737, XP bonus x1.76
const CARD = { hp: 3345, atk: 3045, def: 2695, spa: 2432, spd: 2450, spe: 2509 };
const ref = G.rank({ sp: G.sp(260), L: 677, types: ['WATER', 'GROUND'], o: CARD }, ['GROUND', 'FLYING'], 250, 737);
const mine = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: ['GROUND', 'FLYING'], bonus: 1.76, lo: 250, hi: 737, walk: 4000, killRate: LV.KILL_RATE });          // (the guide's own walk and kill-rate correction: lang-81 no longer uses them by default)
ok('the guide\u2019s example (Swampert Lv 677, its card\u2019s stats): the same hunts as the guide\u2019s own code, in the same order', ref.length > 5 && ref.map(r => r.n).join('|') === mine.rows.map(r => r.name).join('|'), [ref.map(r => r.n), mine.rows.map(r => r.name)]);
// (lang-82: the moves are now the game's own list and a kill's XP is rounded down at each bonus, as the game does: close to the guide, not equal)
ok('...with about the same XP an hour (within 2%) and hits per kill (within 0.1)', ref.every((r, i) => near(mine.rows[i].xph, r.xph, r.xph * 0.02) && near(mine.rows[i].hpk, r.hpk, 0.1)), ref.map((r, i) => [r.n, r.xph, mine.rows[i].xph, r.hpk, mine.rows[i].hpk]));
ok('...its best hunts: the daily-type list holds only hunts of the day\u2019s types, the other list none of them, both from the best down', mine.daily.length > 0 && mine.daily.every(r => ['GROUND', 'FLYING'].indexOf(r.type) >= 0) && mine.other.every(r => !r.daily) && mine.rows.every((r, i, a) => i === 0 || a[i - 1].xph >= r.xph), [mine.daily, mine.other.length]);

// ---- the pieces
ok('type: x2 is 2.5, x4 is 5.5 (Water on Fire, Water on Fire/Rock)', near(M.eff('WATER', ['FIRE']), 2.5) && near(M.eff('WATER', ['FIRE', 'ROCK']), 5.5), [M.eff('WATER', ['FIRE']), M.eff('WATER', ['FIRE', 'ROCK'])]);
ok('...x0.5 is 0.33, x0.25 is 0.17, an immunity is 0.25 first so 0.17 too (Fire on Water, Grass on Fire/Dragon, Normal on Ghost, Electric on Ground), neutral 1', near(M.eff('FIRE', ['WATER']), 1 / 3) && near(M.eff('GRASS', ['FIRE', 'DRAGON']), 0.25 / 1.5) && near(M.eff('NORMAL', ['GHOST']), 0.25 / 1.5) && near(M.eff('ELECTRIC', ['GROUND']), 0.25 / 1.5) && M.eff('NORMAL', ['WATER']) === 1);
ok('...the same as the guide\u2019s code for every pair of types', Object.keys(D.cfg.typeChart).every(a => Object.keys(D.cfg.typeChart).every(d => near(M.eff(a, [d]), G.eff(a, [d])))));
ok('level advantage: +4% a level, between x0.5 and x2', near(M.lvAdv(110, 100), 1.4) && M.lvAdv(200, 100) === 2 && M.lvAdv(80, 100) === 0.5);
// lang-82: the game's own table (cfg.killXpTable): a kill gives the value of the highest hunt level at or below its species' level (real kills: Magneton Nv. 100 = 1,862)
const XT = D.cfg.killXpTable;
ok('XP of a kill by level: the game\u2019s table (Nv. 100 = 1,862, Nv. 150 = 2,823, Nv. 200 = 3,337); in between, the level below (Nv. 175 = Nv. 150); below the first, the first', M.xpFor(100) === 1862 && M.xpFor(150) === 2823 && M.xpFor(200) === 3337 && M.xpFor(175) === 2823 && M.xpFor(0) === XT[0][1], [M.xpFor(100), M.xpFor(150), M.xpFor(175)]);
ok('...two real kills: Magneton (Nv. 100, +87.5%, tipo do dia, gym +16%) 5,061; Magnezone (Nv. 800) 28,959', M.xpOfKill(M.xpFor(100), 1.875, 0.25, 0, 0.16) === 5061 && M.xpOfKill(M.xpFor(800), 1.875, 0.25, 0, 0.16) === 28959);
const st = M.statsOf(260, 507, 3.28, { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 }, false), base = D.species[260].b;
ok('stats: HP and Speed with quality^0.95, the others ^0.8 (Swampert Lv 507, x3.28, IVs 30/32/32/27/25/30)', st.hp === Math.round((base[0] + 60) * 5.07 * Math.pow(3.28, 0.95)) && st.spe === Math.round((base[5] + 60) * 5.07 * Math.pow(3.28, 0.95)) && st.atk === Math.round((base[1] + 64) * 5.07 * Math.pow(3.28, 0.8)), st);
const sh = M.statsOf(260, 507, 3.28, { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 }, true);
ok('...a shiny x1.063 on every stat; no IVs and no quality count as 0 and x1', Math.abs(sh.atk / st.atk - 1.063) < 0.002 && M.statsOf(260, 100, undefined, undefined).hp === base[0], [sh, M.statsOf(260, 100)]);
const w = M.wildOf(449), wb = D.species[449].b, wl = D.species[449].h;
ok('a wild Pokémon: its hunt level, IV 16, quality 1; battle HP = HP stat x 12 x 5', w.L === wl && w.o.def === Math.round((wb[2] + 32) * wl / 100) && w.hp === Math.round((wb[0] + 32) * wl / 100) * 60, w);
const low = M.wildOf(46);
ok('...a very low one gets the game\u2019s lower HP (wild.levelHp: x0.85 up to Nv. 9)', low.L <= 9 && near(low.hp, low.o.hp * 60 * 0.85), low);
const mv = M.movesOf(260, 677).map(m => m.name);
ok('moves: the game\u2019s own list for Swampert Lv 677 (damaging ones, the most recent 16 first; lang-82: checked against the game\u2019s code for every species at 6 levels), with the cooldown x0.15', mv.join(', ') === 'Earthquake, Take Down, Muddy Water, Rock Slide, Mud Bomb, Mud Shot, Mud-Slap, Water Gun, Tackle, Hammer Arm' && near(M.movesOf(260, 677)[0].cd, D.species[260].l.find(e => e[0] === 'earthquake')[2] * 0.15), mv);
ok('...fewer at a low level', M.movesOf(260, 1).length < mv.length && M.movesOf(260, 1).length > 0, M.movesOf(260, 1).map(m => m.name));
const tmTake = D.tms.find(x => x[0] === 'tm-take-down'), withTm = M.movesOf(260, 677, ['tm-take-down', 'tm-nonsense']);
const td = withTm.find(m => m.id === 'take-down');
ok('a TM (as its id): the move at the TM\u2019s power, its cooldown from that power (90: 22 s x0.15 = 3.3 s), once; an unknown TM is ignored', td && td.tm && td.power === tmTake[4] && near(td.cd, 3300) && withTm.filter(m => m.id === 'take-down').length === 1 && withTm.length === mv.length, withTm);
const anyTm = D.tms.find(x => !D.species[260].l.some(e => e[0] === x[1]) && x[4] >= 80);
ok('...a TM it does not learn adds a move; a TM given as its move or as an object works too', M.movesOf(260, 677, [anyTm[0]]).length === mv.length + 1 && M.movesOf(260, 677, [anyTm[1]]).length === mv.length + 1 && M.movesOf(260, 677, [{ id: anyTm[0], slot: 1 }]).length === mv.length + 1, anyTm);
const pTm = M.rank({ speciesId: 260, level: 677, stats: CARD, tms: [anyTm[0]] }, { daily: null, bonus: 1 }), pNo = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: null, bonus: 1 });
ok('...and the TM is in the list of moves of the result', pTm.pokemon.moves.some(x => /\(TM\)$/.test(x)) && !pNo.pokemon.moves.some(x => /\(TM\)$/.test(x)), pTm.pokemon.moves);
const me = M.pokemon({ speciesId: 260, level: 677, stats: CARD }), one = M.killSim(me, M.wildOf(415));
ok('the kill simulation: a kill of one hit takes one attack plus the 4 s walk', one && near(one.hpk, 1) && one.ms > 4000 && one.ms < 6000, one);
ok('...a hunt far above (Nv. 1050) is outside the window (level + 60) and not ranked; nor is Nv. 1 (level - 430)', !mine.rows.some(r => r.level >= 1000) && !M.rank({ speciesId: 260, level: 677, stats: CARD }).rows.some(r => r.level < 247));

// ---- the game day: midnight in Brasília (UTC-3), Monday first
const mon = M.dayAt(Date.parse('2026-12-07T15:00:00Z')), late = M.dayAt(Date.parse('2026-12-08T02:59:59Z')), tue = M.dayAt(Date.parse('2026-12-08T03:00:00Z'));
ok('the tipo do dia: Monday 12:00 in Brasília is Normal, Fire, Water; it changes at midnight there (03:00 UTC, 8 pm in Vancouver)', mon.types.join() === 'NORMAL,FIRE,WATER' && mon.next === Date.parse('2026-12-08T03:00:00Z'), mon);
ok('...a second before midnight still Monday, at midnight Tuesday (Electric, Grass)', late.types.join() === 'NORMAL,FIRE,WATER' && tue.types.join() === 'ELECTRIC,GRASS' && tue.weekday === 1, [late, tue]);
ok('...Sunday is Dark, Steel, Fairy', M.dayAt(Date.parse('2026-12-13T12:00:00Z')).types.join() === 'DARK,STEEL,FAIRY');

// ---- the ranking and the bonuses
const a = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: ['GROUND'], bonus: 1.5 }), b = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: ['GROUND'], bonus: 1 });
const c = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: null, bonus: 1 });
ok('the XP bonus multiplies every hunt\u2019s XP an hour (x1.5 against x1, the XP of a kill rounded down), and not the kills an hour', a.rows.every(r => { const q = b.rows.find(x => x.id === r.id); return near(r.xph / q.xph, 1.5, 2e-3) && r.killsH === q.killsH; }));
ok('...the tipo do dia adds +25% to the hunts of the day\u2019s types only', b.rows.every(r => { const q = c.rows.find(x => x.id === r.id); return near(r.xph / q.xph, r.type === 'GROUND' ? 1.25 : 1, 2e-3); }));
ok('...without the tipo do dia: no daily list, the other list has the best 10', c.daily.length === 0 && c.other.length === Math.min(10, c.rows.length) && c.rows.every(r => !r.daily));
ok('...XP an hour = kills an hour x XP of a kill (rounded down)', c.rows.every(r => near(r.xph, r.killsH * Math.floor(Math.round(M.xpFor(r.level))), r.xph * 0.6 / r.killsH)));
ok('a species that is not in the data: no result, no error', M.rank({ speciesId: 99999, level: 10 }) === null);
const B = LV.bonusFrom;
ok('XP bonus from the latest kill, as shares: VIP 0.5 + boost 0.5 + guild 0.1 = x2.1; VIP off: x1.6', near(B({ bonus: { vip: 0.5, boost: 0.5, guild: 0.1 } }, true, 0.5).total, 2.1) && near(B({ bonus: { vip: 0.5, boost: 0.5, guild: 0.1 } }, false, 0.5).total, 1.6) && B({ bonus: { vip: 0.5 } }, true).read);
ok('...as XP amounts: turned into shares of the kill\u2019s XP without its bonuses (4,000 XP, 1,000 VIP + 1,000 boost: base 2,000, boost +50%)', near(B({ xp: 4000, bonus: { vip: 1000, boost: 1000 } }, true, 0.5).total, 2) && near(B({ xp: 4000, bonus: { vip: 1000, boost: 1000 } }, true, 0.5).parts.boost, 0.5));
ok('...a part named for the tipo do dia is left out (the tool adds the day itself); no kill yet: VIP only, "not read"', near(B({ bonus: { vip: 0.5, typeDay: 0.25 } }, true).total, 1.5) && near(B(null, true, 0.5).total, 1.5) && !B(null, true).read && B(null, false).total === 1);
const pr = B({ speciesId: 449, bonus: { vip: 0.5, prey: 0.2, boost: 0.1 } }, true, 0.5);
ok('...Prey counts on one species only: not in the total, kept apart with the species of that kill', near(pr.total, 1.6) && near(pr.only.prey, 0.2) && pr.onlySpecies === 449 && !('prey' in pr.parts), pr);
const wp = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: null, bonus: 1.6, speciesBonus: { 449: 0.2 } }), np = M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: null, bonus: 1.6 });
ok('...and in the ranking it is added on the hunts of that species only (Hippopotas: x1.8 instead of x1.6), the others unchanged', wp.rows.every(r => { const q = np.rows.find(x => x.id === r.id); return near(r.xph / q.xph, r.id === 'hippopotas' ? 1.8 / 1.6 : 1, 2e-3) && (r.id === 'hippopotas' ? near(r.extra, 0.2) : r.extra === 0); }) && wp.rows.some(r => r.id === 'hippopotas'));
ok('Pokédex stars: one every 15,000 kills of a species, at most 5; +2% XP a star (5 stars: +10%)', M.dexStars(14999) === 0 && M.dexStars(15000) === 1 && M.dexStars(30000) === 2 && M.dexStars(75000) === 5 && M.dexStars(1e9) === 5 && M.dexStars(undefined) === 0 && near(M.dexShare(75000), 0.1) && near(M.dexShare(30000), 0.04));
// ---- the item filter
const SW = { speciesId: 260, level: 677, stats: CARD };
const ia = M.rank(SW, { daily: ['GROUND'], bonus: 1, item: 'earth-stone' });
ok('an item: only the hunts that drop it, every one of them (Pedra da Terra: 3 hunts of the slice)', ia.item && ia.item.name === 'Pedra da Terra' && ia.item.hunts === 3 && ia.rows.length === 3 && ia.rows.every(r => ['hippopotas', 'ground-500', 'claydol'].indexOf(r.id) >= 0), ia.rows.map(r => r.id));
const hip = ia.rows.find(r => r.id === 'hippopotas');
ok('...its chance a kill (0.3%, +25% loot chance on a daily-type hunt: 0.375%) and items an hour = kills an hour x chance x the average amount', near(hip.itemChance, 0.00375) && near(hip.itemH, hip.killsH * 0.00375, 0.01) && near(ia.rows.find(r => r.id === 'claydol').itemChance, 0.0025), [hip.itemChance, hip.itemH, hip.killsH]);
const mush = M.rank(SW, { daily: null, bonus: 1, item: 'mushroom' });
ok('...also a hunt far below the Pokémon\u2019s window (Nv. 1, the Paras mushroom): every hunt that drops it', mush.rows.length === 1 && mush.rows[0].id === 'bug-1' && mush.rows[0].reach === true, mush.rows);
const it541 = D.dropItems[D.species[541].d[0][0]][0], far = M.rank({ speciesId: 94, level: 5, quality: 1 }, { daily: null, bonus: 1, item: it541 }), f1050 = far.rows.find(r => r.id === 'bug-1050');
ok('...and one far above: out of reach (more than 400 hits a kill), still listed, with 0 kills, 0 XP and 0 items an hour', f1050 && f1050.reach === false && f1050.killsH === 0 && f1050.xph === 0 && f1050.itemH === 0 && f1050.itemChance > 0, [it541, far.rows]);
ok('no toys in the items that drop (the owner does not want them in the list)', D.dropItems.length > 50 && !D.dropItems.some(i => i[2] === 'toy' || /^toy-/.test(i[0])));
const byXp = M.rank(SW, { daily: null, bonus: 1, item: 'adupoke' }), byIt = M.rank(SW, { daily: null, bonus: 1, item: 'adupoke', sort: 'item' });
ok('the sort: by XP an hour, or by items an hour', byXp.rows.length > 3 && byXp.rows.every((r, i, a) => i === 0 || a[i - 1].xph >= r.xph) && byIt.rows.every((r, i, a) => i === 0 || a[i - 1].itemH >= r.itemH) && byIt.rows.length === byXp.rows.length, [byXp.rows.map(r => r.id), byIt.rows.map(r => r.id)]);
const r2 = x => Math.round(x * 100) / 100;
ok('...hunts that show the same items an hour (2 decimals) are a tie: the one with more XP an hour first (in Gold mode: more gold an hour)', byIt.rows.every((r, i, a) => i === 0 || r2(a[i - 1].itemH) > r2(r.itemH) || a[i - 1].xph >= r.xph) && (g => g.rows.every((r, i, a) => i === 0 || r2(a[i - 1].itemH) > r2(r.itemH) || a[i - 1].goldH >= r.goldH))(M.rank(SW, { daily: null, bonus: 1, item: 'adupoke', sort: 'item', goal: 'gold' })) && byIt.rows.some((r, i, a) => i > 0 && r2(a[i - 1].itemH) === r2(r.itemH)), byIt.rows.map(r => [r.id, r2(r.itemH), Math.round(r.xph)]));
ok('...an unknown item: as if none was chosen (the normal window, no item columns)', M.rank(SW, { daily: null, bonus: 1, item: 'no-such-item' }).item === null && M.rank(SW, { daily: null, bonus: 1, item: 'no-such-item' }).rows.length === c.rows.length);
// ---- the trainer level: a hunt that opens above it is not listed (the player cannot enter it), with an item too
const tl = M.rank(SW, { daily: null, bonus: 1, maxUnlock: 650 }), all = M.rank(SW, { daily: null, bonus: 1 });
ok('trainer level 650: no hunt that opens above it (the Nv. 700 hunts are gone), the others as before', all.rows.some(r => r.unlock > 650) && !tl.rows.some(r => r.unlock > 650) && tl.rows.length === all.rows.filter(r => r.unlock <= 650).length, [tl.rows.length, all.rows.length]);
ok('...with an item too (a Nv. 1050 hunt that drops it is left out at trainer level 900)', M.rank(SW, { daily: null, bonus: 1, item: D.dropItems[D.species[541].d[0][0]][0], maxUnlock: 900 }).rows.every(r => r.id !== 'bug-1050'));
// ---- Gold mode
const g1 = M.rank(SW, { daily: ['GROUND'], bonus: 1, goal: 'gold' }), gh = g1.rows.find(r => r.id === 'hippopotas'), hh = D.hunts.find(h => h.id === 'hippopotas');
const pU = 0.001 * 2, nU = Math.ceil(5200 / 200), eU = (1 - Math.pow(1 - pU, nU)) / pU;
ok('gold a kill = coins (Sinnoh Nv. 600: 383) + loot sold (x1.25 on a daily-type hunt) + captures sold less the balls (Ultra: 0.2%, sure after 26 balls: ' + eU.toFixed(1) + ' balls a capture of $5,200)', hh.coins === 383 && near(gh.goldKill, 383 + hh.loot * 1.25 + 5200 / eU - 200, 1e-6) && near(gh.capturesH, gh.killsH / eU, gh.capturesH * 1e-3) && near(gh.goldH, gh.killsH * gh.goldKill, gh.goldH * 1e-3), [gh.goldKill, gh.capturesH]);
ok('...ranked by gold an hour (XP an hour breaks ties)', g1.rows.every((r, i, a) => i === 0 || a[i - 1].goldH >= r.goldH) && g1.rows.length === M.rank(SW, { daily: ['GROUND'], bonus: 1 }).rows.length);
const gL = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', ball: 'luxury-ball' }).rows.find(r => r.id === 'hippopotas'), gP = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', ball: 'poke-ball' }).rows.find(r => r.id === 'hippopotas');
const eL = (1 - Math.pow(1 - 0.005, Math.ceil(5200 / 500))) / 0.005, eP = (1 - Math.pow(1 - 0.001, Math.ceil(5200 / 50))) / 0.001;
ok('...another ball: its own chance and value; a Luxury Ball costs diamonds, so $0 of gold; a Poké Ball $50', near(gL.goldKill, 383 + hh.loot + 5200 / eL, 1e-6) && near(gP.goldKill, 383 + hh.loot + 5200 / eP - 50, 1e-6) && gL.capturesH > gh.capturesH, [gL.goldKill, gP.goldKill]);
const g0 = M.rank(SW, { daily: null, bonus: 1, goal: 'gold' }).rows.find(r => r.id === 'staravia'), hs = D.hunts.find(h => h.id === 'staravia');
ok('...a Kanto hunt has no coins (Nv. 1: loot only), and without a ball said it is the Ultra Ball', M.rank({ speciesId: 94, level: 40, quality: 1 }, { daily: null, bonus: 1, goal: 'gold', item: 'mushroom' }).rows[0].goldKill < D.hunts.find(h => h.id === 'bug-1').loot + 1 && D.hunts.find(h => h.id === 'bug-1').coins === 0 && g0 && hs.coins > 0, g0);
// ---- the captures as the account plays (lang-79): auto-catch off, or limited to some species
const off = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', ball: null }).rows.find(r => r.id === 'hippopotas'), on = M.rank(SW, { daily: null, bonus: 1, goal: 'gold' }).rows.find(r => r.id === 'hippopotas');
ok('auto-catch off: no captures and no balls: gold a kill = coins + loot', off.capturesH === 0 && near(off.goldKill, 383 + hh.loot, 1e-9) && on.capturesH > 0, [off.goldKill, off.capturesH]);
const onlyH = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', catchOnly: [449] }), onlyX = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', catchOnly: [999] });
ok('...limited to some species: only those are caught (and thrown at); the others as with auto-catch off', near(onlyH.rows.find(r => r.id === 'hippopotas').goldKill, on.goldKill, 1e-9) && onlyX.rows.find(r => r.id === 'hippopotas').capturesH === 0 && near(onlyX.rows.find(r => r.id === 'hippopotas').goldKill, off.goldKill, 1e-9));
const am = M.rank(SW, { daily: null, bonus: 1, goal: 'gold', coinBonus: 0.2 }).rows.find(r => r.id === 'hippopotas');
ok('the Golden Amulet: +20% on the coins of a kill (383 -> 459.6), nothing else', near(am.goldKill - on.goldKill, 383 * 0.2, 1e-9), [am.goldKill, on.goldKill]);
// lang-81/82: the quick estimate's walk between kills: 3.6 s, speed boosts divide it
const oneW = (o) => M.rank({ speciesId: 260, level: 677, stats: CARD }, Object.assign({ daily: null, bonus: 1 }, o || {})).rows.find(r => r.id === 'hippopotas');
const dflt = oneW(), fast = oneW({ walk: 3600 / 1.5 });
ok('the quick estimate: a 3.6 s walk; a speed boost of +50% (the walk ÷ 1.5): more kills an hour, the hits a kill unchanged', LV.WALK_MS === 3600 && fast.killsH > dflt.killsH && fast.hpk === dflt.hpk && !dflt.sim, [dflt, fast]);
ok('speedOf: the game\u2019s boosts added (item +50%, event +20%, craft +20%); unknown names count 0', near(M.speedOf(['item']), 0.5, 1e-12) && near(M.speedOf(['item', 'event', 'craft']), 0.9, 1e-12) && M.speedOf([]) === 0 && M.speedOf(['nope']) === 0);
// lang-82: the XP of a kill as the game counts it, rounded down at each step (real kills: Marshtomp 6,417 x1.75 = 11,229; Magneton 1,862 x1.75, the tipo do dia, 2 stars)
ok('the XP of a kill: shared bonuses, then the tipo do dia, then the bestiary, then the gym, each rounded down (two real kills)', M.xpOfKill(6417, 1.75, 0, 0, 0) === 11229 && M.xpOfKill(1862, 1.75, 0.25, 0.04, 0) === 4234 && M.xpOfKill(1000, 1.5, 0.25, 0.1, 0.16) === Math.floor(Math.floor(1875 * 1.1) * 1.16), [M.xpOfKill(6417, 1.75, 0, 0, 0), M.xpOfKill(1862, 1.75, 0.25, 0.04, 0)]);
const dx = oneW({ dex: { 449: 0.1 } }), gy = oneW({ gym: { 449: 0.16 } }), other = r => M.rank({ speciesId: 260, level: 677, stats: CARD }, Object.assign({ daily: null, bonus: 1 }, r)).rows.find(x => x.id !== 'hippopotas');
ok('...the bestiary and the gym of a species: their own steps, on that species\u2019 hunt only', near(dx.gain, Math.floor(Math.floor(Math.round(M.xpFor(dx.level))) * 1.1)) && near(gy.gain, Math.floor(Math.floor(Math.round(M.xpFor(gy.level))) * 1.16)) && other({ dex: { 449: 0.1 } }).xph === other({}).xph, [dx.gain, gy.gain]);
// lang-82: the hunts simulated on their map replace the quick estimate
const sm = oneW({ sim: { hippopotas: { killsH: 900, hpk: 1.25 } } });
ok('a simulated hunt: its kills an hour and hits a kill come from the simulation (marked), XP an hour from them; the other hunts keep the estimate', sm.sim && sm.killsH === 900 && sm.hpk === 1.25 && near(sm.xph, 900 * sm.gain) && !other({ sim: { hippopotas: { killsH: 900, hpk: 1.25 } } }).sim, sm);
const inp = M.simInput({ speciesId: 260, level: 677, stats: CARD }, 'hippopotas', { speedBonus: 0.5 });
ok('simInput: the hunt\u2019s map, its wild Pokémon (the game\u2019s stats and HP, their moves), the fighter with its moves\u2019 range and line, the speed boost', inp && inp.hunt.map.c > 0 && inp.hunt.species.length === 1 && inp.hunt.species[0].hp > 0 && inp.hunt.species[0].moves.length > 0 && inp.fighter.moves.some(m => m.id === 'earthquake' && m.range === 3) && inp.fighter.speedBonus === 0.5 && inp.cfg.population.targetPopulation === 8, inp && inp.fighter.moves);
const FS = require('./field-sim'), simR = FS.runInput(Object.assign({}, inp, { opt: { ms: 9e5, seed: 1 } }));
ok('...field-sim.js runs it: kills an hour and hits a kill', simR.killsH > 100 && simR.hpk >= 1, simR);
ok('...a hunt that is not in the data: null', M.simInput({ speciesId: 260, level: 677, stats: CARD }, 'nope') === null);
const t0 = Date.now(); for (let i = 0; i < 20; i++) M.rank({ speciesId: 260, level: 677, stats: CARD }, { daily: ['GROUND'], bonus: 1.5 });
ok('fast: 20 rankings in under 2 s', Date.now() - t0 < 2000, Date.now() - t0);
// ---- lang-83: the rule of one check of the "new best hunt" alert (LEVELING.alertStep), and the even-hour slots of the clock
{
  const A = LV.alertStep, H = (id, xph) => ({ id: id, name: 'H ' + id, xph: xph });
  let s = A({}, { best: H('a', 1100), cur: { id: 'c', xph: 1000 }, told: null, at: 5 });
  ok('alert: a daily-type hunt 10% better than where the account farms, new since the last check: the ! lights, naming it (+10%)', s.flag && s.flag.id === 'a' && s.flag.name === 'H a' && s.flag.pct === 10 && s.best === 'a' && s.told === 'a', s);
  ok('...the same best at the next check: nothing new (the alert stays until it is seen)', JSON.stringify(A(s, { best: H('a', 1100), cur: { id: 'c', xph: 1000 }, told: H('a', 1100), at: 6 })) === JSON.stringify(s));
  s = A({}, { best: H('a', 1040), cur: { id: 'c', xph: 1000 }, told: null });
  ok('...only 4% better: no alert, but it is the best now (it will not alert later unless the best changes)', !s.flag && s.best === 'a' && !s.told, s);
  ok('...exactly 5% better: it alerts', !!A({}, { best: H('a', 1050), cur: { id: 'c', xph: 1000 } }).flag);
  s = A({ best: 'a', told: 'a', flag: { id: 'a' } }, { best: H('a', 1200), cur: { id: 'a', xph: 1200 } });
  ok('...the account went to that hunt: the alert goes, nothing to say', !s.flag && s.best === 'a' && s.told === 'a', s);
  s = A({ best: 'a', told: 'a', flag: null }, { best: H('b', 1080), cur: { id: 'c', xph: 1000 }, told: H('a', 1050) });
  ok('no flip-flop: a new best only 3% above the hunt of the last alert does not light it again', !s.flag && s.best === 'b' && s.told === 'a', s);
  s = A({ best: 'a', told: 'a', flag: null }, { best: H('b', 1200), cur: { id: 'c', xph: 1000 }, told: H('a', 1050) });
  ok('...one 14% above it does (+20% on where it farms)', s.flag && s.flag.id === 'b' && s.flag.pct === 20 && s.told === 'b', s);
  s = A({ best: 'a', told: 'a', flag: { id: 'a', pct: 10 } }, { best: H('b', 1300), cur: { id: 'c', xph: 1000 }, told: H('a', 1100) });
  ok('...an alert not seen yet is replaced by the newer one', s.flag.id === 'b' && s.flag.pct === 30, s);
  const keep = { best: 'a', told: 'a', flag: { id: 'a' } };
  ok('...nothing known (no best, or the hunt it is on not worked out): nothing changes', JSON.stringify(A(keep, { best: null, cur: { id: 'c', xph: 1 } })) === JSON.stringify(keep) && JSON.stringify(A(keep, { best: H('b', 9), cur: null })) === JSON.stringify(keep));
  ok('...where it farms makes no XP (0 an hour): no alert', !A({}, { best: H('a', 1100), cur: { id: 'c', xph: 0 } }).flag);
  const at = (h, m) => new Date(2026, 11, 8, h, m).getTime(), sl = LV.evenSlot;
  ok('the even-hour slots of the clock: 00:00-01:59, 02:00-03:59... (14:00 and 15:59 one slot, 16:00 the next, 23:59 and the next day\'s 00:00 two)', sl(at(14, 0)) === sl(at(15, 59)) && sl(at(16, 0)) !== sl(at(15, 59)) && sl(at(23, 59)) !== sl(new Date(2026, 11, 9, 0, 0).getTime()) && sl(at(1, 0)) === sl(at(0, 0)), [sl(at(14, 0)), sl(at(16, 0))]);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
