// run-roster.js (lang-79): roster.js keeps every Pokémon of each account for the Leveling tool, from the game's own messages (ready, pokemon-update, catch-result,
// character), and the XP of a kill with its bonuses (one kill every few seconds). The window asks for one account ('roster:get'); only the app's own window is answered.
// Through the reader too: a kill message is opened at most once every few seconds, and the parse is shared with the Diagnostics sample.
const electron = require('electron');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 600))); c ? pass++ : fail++; };
const R = require('./roster');
R._reset();
const mon = (id, sp, lv, slot, extra) => Object.assign({ id: id, speciesId: sp, level: lv, xp: 1, hp: 10, maxHp: 10, shiny: false, nickname: null, teamSlot: slot, quality: 1.5, growth: { hp: 1, atk: 2, def: 3, spa: 4, spd: 5, spe: 6, extra: 9 }, tms: [] }, extra || {});
R.handle(2, 'ready', { type: 'ready', character: { activePokemonId: 'b' }, dex: { 387: { kills: 75000, stars: 5 }, 388: { kills: 12 } }, data: { pokemon: [mon('a', 260, 677, null), mon('b', 94, 500, 2), mon('c', 6, 300, 1, { nickname: 'Zard', shiny: true, tms: ['tm-take-down', { id: 'tm-earthquake', slot: 2, power: 1 }] }), mon('d', 1, 700, null)] } });
let g = R.get(2);
ok('ready: every Pokémon of the account, wherever it sits in the message (4), the active one', g.pokemon.length === 4 && g.activeId === 'b', g);
ok('...the team first by its slot, then the others by level, highest first', g.pokemon.map(m => m.id).join('') === 'cbda', g.pokemon.map(m => m.id));
const c = g.pokemon[0];
ok('...each with what the tool uses: species, level, quality, the 6 IVs (nothing else), shiny, nickname, slot, its TMs (names only)', c.speciesId === 6 && c.level === 300 && c.quality === 1.5 && JSON.stringify(c.growth) === '{"hp":1,"atk":2,"def":3,"spa":4,"spd":5,"spe":6}' && c.shiny === true && c.nickname === 'Zard' && c.slot === 1 && JSON.stringify(c.tms) === '["tm-take-down",{"id":"tm-earthquake"}]', c);
ok('...and not the rest of the record (hp, xp)', c.hp === undefined && c.xp === undefined, c);
R.handle(2, 'pokemon-update', { pokemon: { id: 'a', level: 678 } });
R.handle(2, 'pokemon-update', { pokemon: { id: 'd', teamSlot: 3, speciesId: 2 } });
R.handle(2, 'pokemon-update', { pokemon: { id: 'e', speciesId: 4, level: 5, teamSlot: null, quality: 1.1, growth: { hp: 31 } } });
g = R.get(2);
ok('pokemon-update: a level up, joining the team, an evolution (its species), a new one', g.pokemon.find(m => m.id === 'a').level === 678 && g.pokemon.find(m => m.id === 'd').slot === 3 && g.pokemon.find(m => m.id === 'd').speciesId === 2 && g.pokemon.find(m => m.id === 'e').growth.hp === 31 && g.pokemon.length === 5, g.pokemon);
R.handle(2, 'catch-result', { success: true, pokemon: { id: 'f', speciesId: 7, level: 1, teamSlot: null, quality: 2.1, growth: { hp: 3 } } });
R.handle(2, 'catch-result', { success: false, pokemon: { id: 'g', speciesId: 8, level: 1, teamSlot: null } });
R.handle(2, 'character', { character: { activePokemonId: 'c' } });
g = R.get(2);
ok('a capture adds the new Pokémon (a failed one does not); character changes the active one', g.pokemon.some(m => m.id === 'f') && !g.pokemon.some(m => m.id === 'g') && g.activeId === 'c', [g.pokemon.map(m => m.id), g.activeId]);
R.handle(2, 'ready', { type: 'ready', character: {} });
ok('a ready message without a roster keeps the list', R.get(2).pokemon.length === 6);
ok('an account that sent nothing: an empty list, no error', R.get(3).pokemon.length === 0 && R.get(3).activeId === null && R.get(3).kill === null);
// an account with thousands of captures (Lv 1) and its team at the very end of the list: the team and the active one are always there, then the 300 highest
const big = []; for (let i = 0; i < 6000; i++) big.push(mon('x' + i, 10 + (i % 50), 1, null, { quality: 1 + (i % 100) / 100 })); big.push(mon('mamo', 473, 779, 1)); big.push(mon('old', 65, 40, null, { nickname: 'Kadabra boy' }));
R.handle(5, 'ready', { type: 'ready', character: { activePokemonId: 'mamo' }, pokemon: big });
let gb = R.get(5);
ok('thousands of Pokémon (6,002): all kept; the window gets the team (Mamoswine Lv 779, the active one) first, then the 300 highest (Lv 40 first, then Lv 1 by quality)', gb.total === 6002 && gb.pokemon[0].id === 'mamo' && gb.activeId === 'mamo' && gb.pokemon.length === 301 && gb.pokemon[1].id === 'old' && gb.pokemon[2].quality >= gb.pokemon[3].quality && gb.others === 6001, [gb.total, gb.pokemon.length, gb.pokemon.slice(0, 3).map(m => m.id), gb.others]);
gb = R.get(5, { text: 'kadabra', ids: [] });
ok('...a search by nickname: the team, and the one that matches', gb.pokemon.map(m => m.id).join() === 'mamo,old' && gb.others === 1, gb.pokemon.map(m => m.id));
gb = R.get(5, { text: 'zzz', ids: [12], keep: 'x5999' });
ok('...a search by species (the ids whose name matches): those only (120 of species 12), and the one chosen stays in the list', gb.others === 121 && gb.pokemon.filter(m => m.speciesId === 12).length === 120 && gb.pokemon.some(m => m.id === 'x5999'), [gb.others, gb.pokemon.length]);
// kills
ok('a kill is read at most every 5 s per account', R.wantKill(2, 100000) === true && R.wantKill(2, 102000) === false && R.wantKill(4, 102000) === true && R.wantKill(2, 105001) === true);
R.kill(2, { type: 'kill', speciesId: 387, bestiary: 0.1, xp: { pokemon: 4200, trainer: 900 }, xpBonus: { pokemon: { vip: 0.5, boost: 0.5, guild: 0.1, name: 'x' }, trainer: { vip: 0.5 } }, typeDay: true, pokemonLevelUp: false }, 7);
g = R.get(2);
ok('the kill: the Pokémon\u2019s XP, its bonuses (numbers only), the tipo do dia flag, the species killed', g.kill && g.kill.xp === 4200 && JSON.stringify(g.kill.bonus) === '{"vip":0.5,"boost":0.5,"guild":0.1}' && g.kill.typeDay === true && g.kill.at === 7 && g.kill.speciesId === 387, g.kill);
ok('...the Pokédex: the kills of each species from the ready message, one more for each kill read, and the game\u2019s own Pokédex XP bonus of the species killed (bestiary)', g.dex['387'] === 75001 && g.dex['388'] === 12 && g.bestiary['387'] === 0.1, [g.dex, g.bestiary]);
const inf = R.info().find(x => x.n === 2);
ok('the report: counts, and the KINDS of the kill\u2019s XP fields (never their values)', inf.pokemon === 6 && inf.team === 3 && inf.withGrowth === 6 && inf.withTms === 1 && inf.active && inf.killsRead === 1 && inf.killShape.xp.pokemon === 'whole(4 digits)' && inf.killShape.xpBonus.pokemon.vip === 'decimal(1 digits)' && inf.killShape.xpBonus.pokemon.name === 'text' && inf.killShape.bestiary === 'decimal(1 digits)' && inf.killShape.speciesId === 'whole(3 digits)' && !JSON.stringify(inf).includes('4200'), inf);
ok('...and of the Pokédex of the ready message: how many species, the kinds of one entry', inf.dexShape && inf.dexShape.entries === 2 && inf.dexShape.entry.kills === 'whole(5 digits)' && inf.dexShape.entry.stars === 'whole(1 digits)' && !JSON.stringify(inf).includes('75000'), inf.dexShape);
// the window asks
R.init();
const h = electron._handlers['roster:get'];
ok('roster:get answers the app\u2019s own window with that account', h && h({ sender: electron._WINDOW }, 2).pokemon.length === 6);
ok('...nothing for a game panel, nor for an account that is not 1 to 4', h({ sender: { id: 'panel' } }, 2) === null && h({ sender: electron._WINDOW }, 7) === null && h({ sender: electron._WINDOW }, 'x') === null);
// the coins a kill of the session against the game's range of its hunt (words only)
R._setCoinRanges({ turtwig: [359, 407], 'bug-1': [0, 0] });
const sess = (gold, kills, huntId) => ({ session: { huntId: huntId || 'turtwig', gold: gold, kills: kills } });
R.handle(6, 'hunt-session', sess(10, 5)); ok('the coins check: not before 20 kills', R.info().find(x => x.n === 6).coins.state === 'not yet (fewer than 20 kills)');
R.handle(6, 'hunt-session', sess(383 * 100, 100)); ok('...383 a kill on a 359-407 hunt: inside the game\u2019s range', R.info().find(x => x.n === 6).coins.state === 'inside the game\u2019s range' && R.info().find(x => x.n === 6).coins.hunt === 'turtwig');
R.handle(6, 'hunt-session', sess(200 * 100, 100)); ok('...200 a kill: BELOW', /^BELOW/.test(R.info().find(x => x.n === 6).coins.state));
R.handle(6, 'party', { party: { members: [{ name: 'a' }, { name: 'b' }] } }); R.handle(6, 'hunt-session', sess(383 * 100, 200));
ok('...in a party of 2 the session\u2019s kills are the party\u2019s: 383 a kill of its own, inside, and it says it is a party (the tool counts solo play)', R.info().find(x => x.n === 6).coins.state === 'inside the game\u2019s range (in a party of 2: the tool counts solo play)');
R.handle(6, 'party-leave', {}); R.handle(6, 'hunt-session', sess(0, 100, 'bug-1')); ok('...Kanto: no coins, as the game data says', /^none/.test(R.info().find(x => x.n === 6).coins.state));
R.handle(6, 'character', { character: { goldenAmuletUntil: Date.now() + 864e5 } }); R.handle(6, 'hunt-session', sess(383 * 1.2 * 100, 100));
ok('...with the Golden Amulet on: its +20% is expected (460 a kill: inside), and it says so', R.info().find(x => x.n === 6).coins.state === 'inside the game\u2019s range (Golden Amulet on: +20%)', R.info().find(x => x.n === 6).coins);
R.handle(6, 'hunt-session', { session: { huntId: 'turtwig', kills: 100 } }); ok('...a session without coins says so', R.info().find(x => x.n === 6).coins.state === 'the session sends no coins' && !JSON.stringify(R.info()).includes('38300'));
// through the reader
console.log = (() => { const real = console.log; return function () { if (!/^Account \d/.test(String(arguments[0]))) real.apply(console, arguments); }; })();          // (the reader's own log lines)
const W = require('./ws-reader');
let handler; W.attachReader({ debugger: { attach() {}, isAttached: () => true, sendCommand: async () => {}, on(e, f) { if (e === 'message') handler = f; } }, isDestroyed: () => false, once() {}, on() {}, executeJavaScript: async () => '' }, 1, () => {});
const feed = o => handler({}, 'Network.webSocketFrameReceived', { response: { payloadData: typeof o === 'string' ? o : JSON.stringify(o) } });
feed({ type: 'ready', character: { activePokemonId: 'z' }, pokemon: [mon('z', 260, 600, 1), mon('y', 94, 100, null)] });
const parses = []; const orig = JSON.parse; JSON.parse = function (s) { if (/^\{"type":"kill"/.test(String(s))) parses.push(1); return orig.apply(this, arguments); };
for (let i = 0; i < 500; i++) feed('{"type":"kill","xp":{"pokemon":' + (3000 + i) + '},"xpBonus":{"pokemon":{"vip":0.5}}}');
JSON.parse = orig;
const g1 = R.get(1);
ok('the reader: the roster comes from the ready message, the active one too', g1.pokemon.length === 2 && g1.activeId === 'z', g1);
ok('...500 kills in a row: at most 3 opened (the Diagnostics sample, which the tool shares), the first one is kept', parses.length <= 3 && g1.kill && g1.kill.xp === 3000 && g1.kill.bonus.vip === 0.5, [parses.length, g1.kill]);
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
