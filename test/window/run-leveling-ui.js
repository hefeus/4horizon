// run-leveling-ui.js (lang-79): the Leveling tool. The button beside Analyzer opens it over the game screens: on the account of the expanded screen (or the first one
// whose game said which Pokémon is hunting), on that Pokémon; any other of the account can be picked, and another level tried. VIP is as the account has it (no switch), the
// tipo do dia switch adds the day's bonus; the table ranks the hunts (the daily-type ones, then the others) with the numbers of leveling.js. Esc or the button closes it.
// The Pokémon come from the main process (roster:get, stood in for here); the hunt data is a slice of the real one (hunt-data.level.js).
const { chromium } = require('./pw');
const { open } = require('./scen');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 700))); c ? pass++ : fail++; };
const G = { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 };
const ROSTERS = {
  2: { activeId: 's', readyAt: 1, kill: null, pokemon: [
    { id: 's', speciesId: 260, level: 677, quality: 3.28, growth: G, shiny: false, nickname: null, slot: 1, tms: [] },
    { id: 'c', speciesId: 6, level: 640, quality: 1.2, growth: G, shiny: true, nickname: 'Zard', slot: 2, tms: [] },
    { id: 'g', speciesId: 94, level: 500, quality: 2, growth: G, shiny: false, nickname: null, slot: null, tms: [] }], total: 1003, others: 1001, dex: { 449: 30000, 415: 100 }, bestiary: {} },
  3: { activeId: null, readyAt: 0, kill: null, pokemon: [], total: 0, others: 0 }
};
const STUB = `window.__lvNoSim = true; window.__go = []; window.__goWait = 0; window.__goAnswer = { ok: true }; __bridgeObject.navHunt = async (n, h) => { window.__go.push([n, h]); await new Promise(r => setTimeout(r, window.__goWait)); return window.__goAnswer; };
  window.__rosters = ${JSON.stringify(ROSTERS)}; window.__asked = []; __bridgeObject.rosterGet = async (n, q) => { window.__asked.push(n); window.__q = q; const r = window.__rosters[n]; return r ? JSON.parse(JSON.stringify(r)) : { pokemon: [], activeId: null, readyAt: 0, kill: null }; };`;
const wait = (p, ms) => p.waitForTimeout(ms || 250);
const look = p => p.evaluate(() => {
  const box = document.getElementById('levelBox'), q = s => box.querySelector(s), txt = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
  const rows = Array.from(box.querySelectorAll('#lvOut tbody tr')).map(tr => ({ sec: tr.classList.contains('sec'), now: tr.classList.contains('now'), cells: Array.from(tr.children).map(td => txt(td)) }));
  return { open: !box.classList.contains('hidden'), btnOn: document.getElementById('btnLevel').classList.contains('on'), pressed: document.getElementById('btnLevel').getAttribute('aria-pressed'),
    acc: Array.from(box.querySelectorAll('#lvAcc button')).map(b => (b.classList.contains('on') ? '*' : '') + b.dataset.n).join(','), mon: q('#lvMon').value,
    groups: Array.from(box.querySelectorAll('#lvMon optgroup')).map(g => g.label + ':' + Array.from(g.children).map(o => o.value).join('')), optText: Array.from(box.querySelectorAll('#lvMon option:not([disabled])')).map(o => o.textContent), hint: Array.from(box.querySelectorAll('#lvMon option[disabled]')).map(o => o.textContent).join('|'),
    level: q('#lvLevel').value, back: q('#lvLevelBack').disabled, vipSwitch: !!q('#lvVip'), dailySwitch: !!q('#lvDaily'), day: txt(q('#lvDay .dl')) + ':' + Array.from(box.querySelectorAll('#lvDay img.tyi')).map(i => i.title + '=' + i.getAttribute('src')).join(',') + ':' + txt(q('#lvDay .lvdim')), secIcons: Array.from(box.querySelectorAll('#lvOut tr.sec img.tyi')).map(i => i.title).join(','), bonus: txt(q('#lvBonus')), now: q('#lvNow') ? 'there' : '', foot: q('.lvfoot') ? 'there' : '', subTip: q('.lvsub').title,
    out: txt(q('#lvOut')), rows: rows, heads: Array.from(box.querySelectorAll('#lvOut th')).map(txt), locks: Array.from(box.querySelectorAll('#lvOut .lock')).map(e => e.textContent), levels: Array.from(box.querySelectorAll('#lvOut tbody tr:not(.sec)')).map(tr => Number((tr.children[2] || {}).textContent)) };
});
const click = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel).then(() => wait(p));
const setIn = (p, sel, v, ev) => p.evaluate(([s, v, ev]) => { const e = document.querySelector(s); if (typeof v === 'boolean') e.checked = v; else e.value = v; e.dispatchEvent(new Event(ev, { bubbles: true })); }, [sel, v, ev]).then(() => wait(p));
const firstOf = (rows, after) => { let i = after ? rows.findIndex(r => r.sec && r.cells[0] === after) + 1 : 1; return rows[i]; };
(async () => {
  const b = await chromium.launch();
  let p = await open(b, { extraInit: STUB, huntFile: 'hunt-data.level.js' });
  await p.s(1, { name: 'trainer1' });
  await p.s(2, { name: 'trainer2', vip: true, teamActiveId: 's', level: 650, huntId: 'hippopotas', killsH: 700, goldH: 412000, autoCatchOn: true, autoBall: 'great-ball', autoCatchNames: '' });
  await p.s(4, { name: 'trainer4', vip: false, teamActiveId: 'x', level: 900 });
  const bar = await p.evaluate(() => { const a = document.getElementById('btnAnalyzer'); return { next: a.nextElementSibling && a.nextElementSibling.id, title: document.getElementById('btnLevel').title }; });
  ok('the Leveling button is in the top bar right after Analyzer, and says what it is', bar.next === 'btnLevel' && bar.title === 'Leveling: the best hunts for a Pok\u00e9mon\'s XP', bar);
  let v = await look(p);
  ok('it is closed at first', !v.open && !v.btnOn && v.pressed === 'false', v);
  await click(p, '#btnLevel'); await wait(p, 400); v = await look(p);
  ok('the button opens it over the game screens (the button lit, pressed)', v.open && v.btnOn && v.pressed === 'true', v);
  ok('...on the first account whose game said which Pokémon is hunting (2: account 1 sent nothing yet), with a tab for each account', v.acc === '1,*2,3,4', v.acc);
  ok('...on the Pokémon hunting there (Swampert, marked \u25b6), the team first, then the others', v.mon === 's' && v.groups.join('|') === 'Team:sc|Other Pok\u00e9mon:g' && /^\u25b6 Swampert \u00b7 Lv 677 \u00b7 \u00d73\.28$/.test(v.optText[0]) && v.optText[1] === 'Zard \u00b7 Lv 640 \u2605 \u00b7 \u00d71.20', v.optText);
  ok('...after the 300 the main process sends, a line says how many more there are and how to find them', v.hint === '1,000 more: type a name in the search box to find them', v.hint);
  const card = await p.evaluate(() => { const c = document.getElementById('lvCard'), q = s => c.querySelector(s), tx = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
    const M = LEVELING.make(HUNT_DATA), st = M.statsOf(260, 677, 3.28, { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 }, false);
    return { shown: !c.classList.contains('hidden'), before: c.nextElementSibling && c.nextElementSibling.id, after: c.previousElementSibling && c.previousElementSibling.className, img: q('.pic img').getAttribute('src'), name: tx(q('.nm')), lv: tx(q('.lv')), q: tx(q('.q')), top: Array.from(q('.top').children).map(e => e.className + ':' + tx(e)).join('|'), tyTips: Array.from(c.querySelectorAll('.ty')).map(e => e.title).join(','), tyImgs: Array.from(c.querySelectorAll('.ty img')).map(e => e.getAttribute('src')).join(','),
      stats: Array.from(c.querySelectorAll('.st')).map(e => tx(e.querySelector('.k')) + '=' + tx(e.querySelector('.v')) + '/' + tx(e.querySelector('.iv'))), want: ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(k => st[k].toLocaleString('en-US')),
      gold: c.querySelectorAll('.bar i.max').length, types: Array.from(c.querySelectorAll('.ty')).map(tx), moves: !!q('.mv'), rowImgs: Array.from(document.querySelectorAll('#lvOut tbody tr:not(.sec)'))[0].querySelectorAll('img.mon').length,
      rowSrc: (document.querySelector('#lvOut img.mon') || {}).getAttribute && document.querySelector('#lvOut img.mon').getAttribute('src') }; });
  ok('the card of the chosen Pokémon, between the title and the account tabs: its picture (the team cards\u2019 sprites), then on one line: name, level, its types as icons (their names on hover), quality, IV', card.shown && card.before === 'lvAcc' && card.after === 'lvhead' && card.img === 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-v/black-white/260.png' && card.top === 'nm:Swampert|lv:Lv 677|ty:|ty:|q:\u00d73.28|q ivt:IV 176/192' && card.tyTips === 'Water,Ground' && card.tyImgs === 'type-icons/water.png,type-icons/ground.png', card);
  ok('...its six stats at that level (leveling.js) with their IVs, a full IV (32) in gold; no moves line', card.stats.join(',') === ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'].map((k, i) => k + '=' + card.want[i] + '/' + [30, 32, 32, 27, 25, 30][i]).join(',') && card.gold === 2 && !card.moves, card);
  ok('the hunts have the small pictures of their Pokémon, left of the name', card.rowImgs >= 1 && /black-white\/\d+\.png$/.test(card.rowSrc), [card.rowImgs, card.rowSrc]);
  ok('...its level in the level box, nothing to go back to', v.level === '677' && v.back === true, v);
  ok('VIP as the account has it (no switch: the numbers match the account); the XP bonus says +50%, the rest not known before a kill is read', !v.vipSwitch && /^XP bonus: \+50% \(VIP \+50%, Bestiary\) \u00b7 no kill read yet: the other bonuses are not known$/.test(v.bonus), v.bonus);
  ok('the day\u2019s types as icons (Thursday: Ground, Flying; their names on hover) and when the day changes; no switch: both lists are always there', /^Today:Ground=type-icons\/ground\.png,Flying=type-icons\/flying\.png:\(changes at .+\)$/.test(v.day) && !v.dailySwitch, v.day);
  ok('the table: #, Hunt, Lv, Hits / kill, Kills / h, XP / h, and the gold an hour too (dimmed, as the XP is in Gold mode)', v.heads.join('|') === '#|Hunt|Lv|Hits|Kills / h|XP / h|Gold / h' && /^\$[\d.,]+[KM]?$/.test(v.rows[1].cells[6]) && await p.evaluate(() => document.querySelector('#lvOut tbody tr:not(.sec) td:last-child').classList.contains('dim')), [v.heads, v.rows[1]]);
  const secs = v.rows.filter(r => r.sec).map(r => r.cells[0]);
  ok('...the daily-type hunts first, then the other hunts', secs.join('|') === 'Daily type|Other hunts' && v.secIcons === 'Ground,Flying' && v.rows[1] && !v.rows[1].sec, [secs, v.secIcons]);
  // the arrows: the next day (Friday: Psychic, Bug, Rock), its tipo do dia section; back to today
  await click(p, '#lvDay [data-d="1"]'); v = await look(p);
  const friDaily = v.rows.slice(1, v.rows.findIndex((r, i) => i > 0 && r.sec)).map(r => r.cells[1]);
  ok('the \u25b6 arrow: tomorrow (Friday: Psychic, Bug, Rock), no time of change, a "Back to today" button; the tipo do dia section is that day\u2019s', /^Tomorrow:Psychic=[^,]+,Bug=[^,]+,Rock=[^,]+:$/.test(v.day) && v.secIcons === 'Psychic,Bug,Rock' && v.rows[0].cells[0] === 'Daily type \u00b7 Tomorrow' && friDaily.length > 0 && await p.evaluate(names => names.every(n => { const h = HUNT_DATA.hunts.find(x => n.indexOf(x.name) === 0); return h && ['PSYCHIC', 'BUG', 'ROCK'].indexOf(h.type) >= 0; }), friDaily) && await p.evaluate(() => !!document.querySelector('#lvDay [data-d="0"]')), [v.day, v.secIcons, v.rows[0], friDaily]);
  await click(p, '#lvDay [data-d="1"]'); v = await look(p);
  ok('...again: Saturday by its name (Ghost, Dragon)', /^Saturday:Ghost=[^,]+,Dragon=[^:]+:$/.test(v.day), v.day);
  await click(p, '#lvDay [data-d="-1"]'); await click(p, '#lvDay [data-d="-1"]'); await click(p, '#lvDay [data-d="-1"]'); v = await look(p);
  ok('...\u25c0 three times: Wednesday (Ice, Fighting, Poison)', /^Wednesday:Ice=[^,]+,Fighting=[^,]+,Poison=[^:]+:$/.test(v.day), v.day);
  await click(p, '#lvDay [data-d="0"]'); v = await look(p);
  ok('..."Back to today": Thursday again, with the time of change', /^Today:Ground=.+:\(changes at .+\)$/.test(v.day) && v.secIcons === 'Ground,Flying', v.day);
  // the numbers are those of leveling.js for that Pokémon
  const want = await p.evaluate(() => { const M = LEVELING.make(HUNT_DATA), r = M.rank({ speciesId: 260, level: 677, quality: 3.28, growth: { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 } }, { daily: ['GROUND', 'FLYING'], bonus: 1.5, dex: { 449: 0.04 }, maxUnlock: 650 });
    return { d: r.daily.map(h => [h.name, String(h.level), h.hpk.toFixed(2), h.killsH.toLocaleString('en-US'), (h.xph / 1e6).toFixed(2) + 'M']), o: r.other.map(h => [h.name, String(h.level), (h.xph / 1e6).toFixed(2) + 'M']) }; });
  const dRows = v.rows.slice(1, 1 + want.d.length), oRows = v.rows.slice(2 + want.d.length);
  ok('...the daily rows are leveling.js\u2019 ranking for this Swampert (its IVs and quality, x1.5 for VIP, +25% for the day), best first', dRows.length === want.d.length && dRows.every((r, i) => r.cells[1].indexOf(want.d[i][0]) === 0 && r.cells[2] === want.d[i][1] && r.cells[3] === want.d[i][2] && r.cells[4] === want.d[i][3] && r.cells[5] === want.d[i][4] && r.cells[0] === String(i + 1)), [dRows.map(r => r.cells), want.d]);
  ok('...and so are the other hunts', oRows.length === want.o.length && oRows.every((r, i) => r.cells[1].indexOf(want.o[i][0]) === 0 && r.cells[5] === want.o[i][2]), [oRows.map(r => r.cells), want.o]);
  const nowRow = v.rows.find(r => r.now);
  ok('the hunt the account is on now is marked; no line under the table and no note at the bottom (the note is the tooltip of the subtitle)', nowRow && /\u25b6 now/.test(nowRow.cells[1]) && v.now === '' && v.foot === '' && /^An estimate from a model/.test(v.subTip), [nowRow, v.now, v.foot, v.subTip]);
  const st0 = v.rows.filter(r => /\u2605/.test(r.cells[1] || ''));
  ok('Pokédex stars: the hunt of a species with 30,000 kills (2 stars) gets +4% on that hunt only, marked \u26052 +4% (100 kills: no star, nothing)', st0.length === 1 && /Hippopotas.*\u26052 \+4%/.test(st0[0].cells[1]) && !v.rows.some(r => /Combee.*\+\d+%/.test(r.cells[1] || '')), st0);
  // the \u25b6 of a row: go hunting there, at once, on the account of the box (what Back to last hunt does)
  const gos = await p.evaluate(() => Array.from(document.querySelectorAll('#lvOut tbody tr:not(.sec)')).map(tr => ({ now: tr.classList.contains('now'), go: tr.querySelector('button.lvgo') ? tr.querySelector('button.lvgo').title : null, num: tr.children[0].textContent })));
  ok('every hunt row has a \u25b6 "Go hunt here: <hunt>" before its number (the number still reads as it is); the hunt the account is on now has none', gos.length > 5 && gos.every(g => g.now ? g.go === null : /^Go hunt here: .+/.test(g.go)) && gos.some(g => g.now) && gos.every(g => /^\d+$/.test(g.num)), gos.slice(0, 4));
  const firstOther = await p.evaluate(() => { const b = document.querySelector('#lvOut button.lvgo'); return { id: b.dataset.go, name: b.title.replace(/^Go hunt here: /, '') }; });
  await p.evaluate(() => { window.__goWait = 400; }); await p.evaluate(() => document.querySelector('#lvOut button.lvgo').click()); await wait(p, 60);
  await p.evaluate(() => { const b = document.querySelector('#lvOut button.lvgo'); if (b) b.click(); }); await wait(p, 600);
  let go = await p.evaluate(() => ({ calls: window.__go.slice(), toast: document.getElementById('toast').textContent }));
  ok('pressed: the game is asked to go to that hunt on account 2 (its id and name), once even if pressed twice meanwhile, and the message says so', go.calls.length === 1 && go.calls[0][0] === 2 && go.calls[0][1].id === firstOther.id && go.calls[0][1].name === firstOther.name && go.toast === 'Account 2: Going to the hunt: ' + firstOther.name, go);
  await p.evaluate(() => { window.__goWait = 0; window.__goAnswer = { ok: false, reason: 'hunt did not open' }; document.querySelector('#lvOut button.lvgo').click(); }); await wait(p, 200);
  go = await p.evaluate(() => document.getElementById('toast').textContent);
  ok('...when the game\u2019s panel does not show the hunt: the reason, as for Back to last hunt (Caçar is not pressed)', /^Account 2: .*Ca\u00e7ar was not pressed/.test(go), go);
  await p.evaluate(() => { window.__goAnswer = { ok: true }; });
  ok('the hunts the trainer cannot enter yet are not listed (trainer level 650: no Nv. 700 hunt), and there is no lock any more', v.levels.length > 5 && v.levels.every(l => l <= 650) && v.locks.length === 0, [v.levels, v.locks]);
  const xp1 = firstOf(v.rows, 'Other hunts').cells[5];
  await p.s(2, { vip: false }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  const xp0 = firstOf(v.rows, 'Other hunts').cells[5];
  ok('an account without VIP (no kill read yet): no VIP part, +0%, and every XP an hour is 1.5 times smaller', /^XP bonus: \+0% \(Bestiary\) \u00b7/.test(v.bonus) && Math.abs(parseFloat(xp1) / parseFloat(xp0) - 1.5) < 0.02, [v.bonus, xp1, xp0]);
  await p.s(2, { vip: true });
  await setIn(p, '#lvMon', 'g', 'change'); v = await look(p);
  ok('another Pokémon from the list: its level, its own hunts', v.mon === 'g' && v.level === '500' && v.rows.length > 2, v);
  await setIn(p, '#lvLevel', '560', 'change'); v = await look(p);
  const at560 = v.out;
  ok('another level: the table is worked out for it, and \u21ba can take it back', v.level === '560' && v.back === false, v);
  await click(p, '#lvLevelBack'); v = await look(p);
  ok('...\u21ba: back to its real level', v.level === '500' && v.back === true && v.out !== at560, v.level);
  await setIn(p, '#lvFind', 'zar', 'input'); await wait(p, 300); v = await look(p);
  const q = await p.evaluate(() => window.__q);
  ok('the search box narrows the list down (the chosen one stays in it); the search goes to the main process too (the text, the species whose name matches: Charizard, the chosen one)', v.optText.length === 2 && v.optText.some(x => /^Zard/.test(x)) && v.mon === 'g' && q && q.text === 'zar' && q.keep === 'g' && q.ids.indexOf(6) >= 0 && q.ids.indexOf(260) < 0, [v.optText, q]);
  await setIn(p, '#lvFind', '', 'input');
  // a kill was read meanwhile: the rest of the bonus is known
  await p.evaluate(() => { window.__rosters[2].kill = { at: 1, xp: 9000, bonus: { vip: 0.5, guild: 0.1, boost: 0.4, newThing: 0, calendar: 0.0004 } }; });
  await click(p, '#lvAcc button[data-n="4"]'); v = await look(p);
  ok('account 4 (no Pokémon from its game yet): its tab, and a line that says why', v.acc === '1,2,3,*4' && /^No Pok\u00e9mon from this account yet/.test(v.out) && v.rows.length === 0, v);
  await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  ok('back to 2: on the hunting Pokémon again, the bonus read from the latest kill, each by its name, the biggest first (a 0% one left out)', v.mon === 's' && /^XP bonus: \+100% \(VIP \+50%, Boost \+40%, Guild \+10%, Bestiary\) \u00b7 read from the latest kill$/.test(v.bonus), v.bonus);
  await p.evaluate(() => { window.__rosters[2].kill = { at: 2, xp: 9000, speciesId: 449, bonus: { vip: 0.5, boost: 0.4, prey: 0.2 } }; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  const tagged = v.rows.filter(r => /\+\d+%/.test(r.cells[1] || ''));
  ok('a Prey bonus counts on the species of that kill only: on the bonus line apart (Hippopotas only), and +20% on its hunt alone', /^XP bonus: \+90% \(VIP \+50%, Boost \+40%, Prey \+20% \(Hippopotas only\), Bestiary\) \u00b7 read from the latest kill$/.test(v.bonus) && tagged.length === 1 && /Hippopotas.*\u26052 \+24%/.test(tagged[0].cells[1]), [v.bonus, tagged]);
  await p.evaluate(() => { window.__rosters[2].kill = { at: 3, xp: 9000, speciesId: 1, bonus: { vip: 0.5, twitchWatch: 0.175, twitch: 0.1 } }; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  ok('a bonus with a decimal keeps it, so the parts add up to the total: +77.5% (VIP +50%, Twitch +27.5%: Twitch and Twitch watching are one)', /^XP bonus: \+77\.5% \(VIP \+50%, Twitch \+27\.5%, Bestiary\)/.test(v.bonus), v.bonus);
  ok('...its tooltip says where the bonuses come from', await p.evaluate(() => document.getElementById('lvBonus').title) === 'The XP bonuses of the Pok\u00e9mon that the game listed on this account\u2019s latest kill.');
  await p.s(2, { vip: false }); await p.evaluate(() => { window.__rosters[2].kill = { at: 4, xp: 9000, speciesId: 1, bonus: { vip: 0.5, guild: 0.1 } }; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  ok('...the VIP part of the latest kill counts as VIP too (before the game has said the VIP end date)', /^XP bonus: \+60% \(VIP \+50%, Guild \+10%/.test(v.bonus), v.bonus);
  await p.s(2, { vip: true });
  // lang-82: the gym bonus on the bonus line, and the latest kill's XP against the formula
  await p.evaluate(() => { const r = window.__rosters[2]; r.gym = { 449: 0.16 }; r.session = { huntId: 'hippopotas' }; r.kill = { at: 9, xp: 5000, speciesId: 449, bonus: { vip: 0.5 }, typeDay: false, bestiary: 0, gym: 0.16 }; });
  await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  const calc = await p.evaluate(() => { const M = LEVELING.make(HUNT_DATA); return M.xpOfKill(M.xpFor(HUNT_DATA.hunts.find(h => h.id === 'hippopotas').level), 1.5, 0, 0, 0.16); });
  ok('the gym badges\u2019 bonus read from the kills shows on the bonus line; the latest kill\u2019s XP is shown against the formula', /Gym \+16%/.test(v.bonus) && v.bonus.indexOf('latest kill: 5,000 XP (formula ' + calc.toLocaleString('en-US') + ')') > 0, [v.bonus, calc]);
  await p.evaluate(() => { const r = window.__rosters[2]; delete r.gym; r.session = null; r.kill = null; });
  // lang-82: every hunt shown is simulated on its map in a worker; until then its numbers are marked \u2248
  const walkOf = () => p.evaluate(() => ({ text: document.getElementById('lvWalk').textContent, tip: document.getElementById('lvWalk').title }));
  await p.evaluate(() => { window.__lvNoSim = false; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]');
  let wv = await walkOf(); v = await look(p);
  ok('the simulation starts: the line counts the hunts simulated, the numbers not simulated yet are marked \u2248', (/^Simulating each hunt on its map: \d+ of \d+$/.test(wv.text) && v.rows.some(r => /\u2248/.test(r.cells.join(' ')))) || wv.text === 'Each hunt simulated on its own map', [wv, v.rows.slice(0, 3)]);
  ok('...its tooltip says what is simulated', /^Kills an hour come from a simulation of the hunt as the game plays it: its map, the 8 wild Pok\u00e9mon/.test(wv.tip), wv.tip);
  for (let i = 0; i < 120 && wv.text !== 'Each hunt simulated on its own map'; i++) { await wait(p, 250); wv = await walkOf(); }
  v = await look(p);
  ok('...then every hunt shown is simulated (no \u2248 left)', wv.text === 'Each hunt simulated on its own map' && !v.rows.some(r => /\u2248/.test(r.cells.join(' '))), [wv, v.rows.slice(0, 3)]);
  const simK = await p.evaluate(() => { const M = LEVELING.make(HUNT_DATA), me = M.pokemon({ speciesId: 260, level: 677, quality: 3.28, growth: { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 }, shiny: false, tms: [] }); return Math.round(FIELD_SIM.runInput(M.simInput(me, 'hippopotas', { speedBonus: 0 })).killsH); });
  const hipRow = v.rows.find(r => /Hippopotas/.test(r.cells.join(' ')));
  ok('...a hunt\u2019s kills an hour are the simulation\u2019s (Hippopotas)', hipRow && hipRow.cells.indexOf(simK.toLocaleString('en-US')) >= 0, [hipRow, simK]);
  await p.evaluate(() => { window.__rosters[2].speedNow = ['item']; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); wv = await walkOf();
  ok('...a speed boost on now: said on the line, and the hunts are simulated again with it', /speed boosts \+50%$/.test(wv.text) && /^Simulating each hunt on its map: \d+ of \d+/.test(wv.text), wv);
  await p.evaluate(() => { window.__rosters[2].speedNow = []; window.__lvNoSim = true; }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]');
  // Best: XP or Gold
  const gl = () => p.evaluate(() => ({ xp: document.getElementById('lvGoalXp').classList.contains('on'), gold: document.getElementById('lvGoalGold').classList.contains('on'), ball: document.getElementById('lvBall').classList.contains('hidden') ? null : document.getElementById('lvBall').value, balls: Array.from(document.querySelectorAll('#lvBall option')).map(o => o.textContent) }));
  let gv = await gl();
  ok('Best: XP at first, no ball picker', gv.xp && !gv.gold && gv.ball === null, gv);
  await click(p, '#lvGoalGold'); gv = await gl(); v = await look(p);
  ok('Best: Gold: the ball picker shows, on the account\u2019s own auto-catch ball (Great Ball); No captures and the 4 balls with their prices, the Luxury Ball for diamonds', gv.gold && gv.ball === 'great-ball' && gv.balls.length === 5 && gv.balls[0] === 'No captures (auto-catch off)' && gv.balls.indexOf('Ultra Ball ($200)') >= 0 && gv.balls.indexOf('Luxury Ball (diamonds)') >= 0, gv);
  ok('...the table: captures an hour, XP an hour, gold an hour, sorted by gold an hour', v.heads.join('|') === '#|Hunt|Lv|Hits|Kills / h|Capts / h|XP / h|Gold / h' && v.rows.filter(r => !r.sec && r.cells.length === 8).length > 3, v.heads);
  const gw = await p.evaluate(() => { const M = LEVELING.make(HUNT_DATA), r = M.rank({ speciesId: 260, level: 677, quality: 3.28, growth: { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 } }, { daily: ['GROUND', 'FLYING'], bonus: 1.5, dex: { 449: 0.04 }, goal: 'gold', ball: 'great-ball', maxUnlock: 650 }); return r.other.map(h => h.name); });
  const oR = v.rows.slice(v.rows.findIndex(r => r.sec && r.cells[0] === 'Other hunts') + 1).map(r => r.cells[1]);
  ok('...in leveling.js\u2019 gold order', oR.length === gw.length && oR.every((c, i) => c.indexOf(gw[i]) === 0), [oR, gw]);
  await setIn(p, '#lvBall', 'luxury-ball', 'change'); gv = await gl(); v = await look(p);
  ok('...another ball picked: kept while the box is open on this account (the choice of Gold is kept for good)', gv.ball === 'luxury-ball' && await p.evaluate(() => localStorage.getItem('hg.lvGoal')) === '"gold"', gv);
  await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); gv = await gl();
  ok('...another account and back: the ball picked is kept for this account (lang-82, owner)', gv.ball === 'luxury-ball', gv);
  await p.evaluate(() => localStorage.removeItem('hg.lvView'));          // (back to the account's own ball for what follows)
  await p.s(2, { autoCatchOn: false }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); gv = await gl(); v = await look(p);
  const capCol = v.heads.indexOf('Capts / h'), caps = v.rows.filter(r => !r.sec && r.cells.length === 8).map(r => r.cells[capCol]);
  ok('auto-catch off on the account: "No captures", 0 captures an hour on every hunt', gv.ball === 'none' && caps.length > 3 && caps.every(c => c === '0.00'), [gv.ball, caps]);
  await p.s(2, { autoCatchOn: true, autoCatchNames: 'Hippopotas, Nobody' }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); v = await look(p);
  const capRows = v.rows.filter(r => !r.sec && r.cells.length === 8 && r.cells[capCol] !== '0.00').map(r => r.cells[1]);
  ok('auto-catch limited to some species (its names, "Hippopotas, Nobody"): captures only on that hunt; the picker says so', capRows.length === 1 && /Hippopotas/.test(capRows[0]) && /catches only: Hippopotas/.test(await p.evaluate(() => document.getElementById('lvBall').title)), [capRows, await p.evaluate(() => document.getElementById('lvBall').title)]);
  await p.s(2, { autoCatchNames: '' });
  // the Golden Amulet of the account: +20% coins in Gold mode, shown next to the ball picker and in the tooltip of Gold / h
  const amTxt = () => p.evaluate(() => ({ tag: document.getElementById('lvAmulet').classList.contains('hidden') ? '' : document.getElementById('lvAmulet').textContent, tip: (Array.from(document.querySelectorAll('#lvOut th')).find(th => th.textContent === 'Gold / h') || {}).title || '' }));
  const g0 = await p.evaluate(() => document.querySelector('#lvOut tbody tr:not(.sec) td:last-child').textContent);
  let at = await amTxt();
  ok('no Golden Amulet: no tag, and the tooltip of Gold / h says it is not counted', at.tag === '' && /nor a Golden Amulet/.test(at.tip), at);
  await p.s(2, { goldenAmuletUntil: Date.now() + 864e5 }); await click(p, '#lvAcc button[data-n="4"]'); await click(p, '#lvAcc button[data-n="2"]'); at = await amTxt();
  const g1 = await p.evaluate(() => document.querySelector('#lvOut tbody tr:not(.sec) td:last-child').textContent);
  ok('the Golden Amulet on: "\u2726 Golden Amulet +20% coins" next to the ball, the tooltip says so, and the gold an hour goes up', at.tag === '\u2726 Golden Amulet +20% coins' && /adds \+20% to the coins/.test(at.tip) && parseFloat(g1.replace(/[^\d.]/g, '')) > parseFloat(g0.replace(/[^\d.]/g, '')), [at, g0, g1]);
  await p.s(2, { goldenAmuletUntil: 0 });
  await setIn(p, '#lvBall', 'ultra-ball', 'change'); await click(p, '#lvGoalXp'); v = await look(p);
  ok('...back to XP: the normal columns', v.heads.join('|') === '#|Hunt|Lv|Hits|Kills / h|XP / h|Gold / h', v.heads);
  // the item filter
  const it = () => p.evaluate(() => ({ btn: document.getElementById('lvItemBtn').textContent.trim(), pop: !document.getElementById('lvItemPop').classList.contains('hidden'), clear: !document.getElementById('lvItemClear').classList.contains('hidden'),
    sort: !document.getElementById('lvSort').classList.contains('hidden'), sortOn: document.querySelector('#lvSort button.on') && document.querySelector('#lvSort button.on').id, note: document.getElementById('lvItemNote').textContent,
    list: Array.from(document.querySelectorAll('#lvItemList [data-item]')).map(b => b.dataset.item + '|' + b.textContent.trim() + '|' + (b.querySelector('img') || {}).getAttribute('src')) }));
  let iv = await it();
  ok('the item filter: a gold Item button, no item chosen (no cross, no sort buttons)', iv.btn === 'Item' && !iv.pop && !iv.clear && !iv.sort, iv);
  await click(p, '#lvItemBtn'); await setIn(p, '#lvItemFind', 'terra', 'input'); iv = await it();
  ok('...it opens a list of the items that drop, with their pictures, and its search box finds them (accents or not)', iv.pop && iv.list.indexOf('earth-stone|Pedra da Terra|item-icons/earth-stone.png') >= 0 && iv.list.length < 10, iv.list);
  await p.evaluate(() => document.querySelector('#lvItemList [data-item="earth-stone"]').click()); await wait(p); iv = await it(); v = await look(p);
  ok('...choosing one: the button shows it, with a cross and the sort buttons (XP / h first); the line says in how many hunts it drops', !iv.pop && iv.btn === 'Pedra da Terra' && iv.clear && iv.sort && iv.sortOn === 'lvSortXp' && iv.note === 'Pedra da Terra drops in 3 hunts', iv);
  ok('...the table: only those 3 hunts, with two more columns, the chance a kill and the items an hour (the daily-type hunt with its +25% loot chance)', v.heads.join('|') === '#|Hunt|Lv|Hits|Kills / h|XP / h|Gold / h|%|Items / h' && v.rows.filter(r => !r.sec && r.cells.length === 9).length === 3 && v.rows.some(r => /Hippopotas/.test(r.cells[1]) && r.cells[7] === '0.38%'), v.rows.map(r => r.cells));
  await click(p, '#lvSortItem'); iv = await it(); v = await look(p);
  const ih = v.rows.filter(r => !r.sec && r.cells.length === 9).map(r => parseFloat(r.cells[8]));
  ok('...sorted by items an hour: the button lit, the choice kept', iv.sortOn === 'lvSortItem' && await p.evaluate(() => localStorage.getItem('hg.lvSort')) === '"item"' && ih.length === 3, [iv.sortOn, ih]);
  await click(p, '#lvItemBtn'); iv = await it();
  await p.keyboard.press('Escape'); const afterEsc = await it(); v = await look(p);
  ok('...Esc closes the item list first, the box stays open', iv.pop && !afterEsc.pop && v.open, [iv.pop, afterEsc.pop, v.open]);
  await click(p, '#lvItemClear'); iv = await it(); v = await look(p);
  ok('...the cross: every hunt again, the normal columns', iv.btn === 'Item' && !iv.clear && !iv.sort && v.heads.length === 7, [iv, v.heads]);
  // a hunt more than 60 levels above the Pokémon (the item list can show them): marked risky
  await setIn(p, '#lvLevel', '500', 'change'); await click(p, '#lvItemBtn'); await setIn(p, '#lvItemFind', 'terra', 'input');
  await p.evaluate(() => document.querySelector('#lvItemList [data-item="earth-stone"]').click()); await wait(p); v = await look(p);
  const risky = await p.evaluate(() => Array.from(document.querySelectorAll('#lvOut tbody tr')).filter(tr => tr.querySelector('.risk')).map(tr => tr.children[1].textContent));
  ok('with an item, a hunt more than 60 levels above the Pokémon (Lv 500: the Nv. 600 one) is marked "risky" (it may faint there)', risky.length === 1 && /Hippopotas/.test(risky[0]) && /risky/.test(risky[0]), risky);
  await click(p, '#lvItemClear'); await click(p, '#lvLevelBack');
  // the box is drawn again every 10 s while open: here the account goes to another hunt
  await p.s(2, { huntId: 'claydol' }); await p.waitForTimeout(10800); v = await look(p);
  const nowRow2 = v.rows.find(r => r.now);
  ok('open for a while: it is drawn again every 10 s (the account changed hunt: \u25b6 now moved to it)', nowRow2 && /Claydol/.test(nowRow2.cells[1]), nowRow2);
  await p.s(2, { huntId: 'hippopotas' });
  await p.keyboard.press('Escape'); v = await look(p);
  ok('Esc closes it', !v.open && !v.btnOn && v.pressed === 'false', v);
  await click(p, '#btnLevel'); await wait(p, 400); v = await look(p);
  ok('opened again on the same Pokémon (the very same table): the table is drawn, not stuck on "Loading…"', v.open && v.rows.length > 5 && !/Loading/.test(v.out), v.out.slice(0, 80));
  await p.keyboard.press('Escape');
  const asked = await p.evaluate(() => window.__asked.length);
  await p.evaluate(() => { ui.solo = 3; applyUI(); }); await click(p, '#btnLevel'); await wait(p, 300); v = await look(p);
  ok('with screen 3 expanded it opens on account 3 (here with no Pokémon yet)', v.open && v.acc === '1,2,*3,4' && /^No Pok\u00e9mon/.test(v.out), v);
  await click(p, '#btnLevel'); v = await look(p);
  ok('...the button closes it again; while closed nothing is asked of the main process', !v.open && await p.evaluate(() => window.__asked.length) === asked + 1, await p.evaluate(() => window.__asked));
  // lang-82 (owner): each account keeps its own view (XP or Gold, the item and its sort, the ball); Leveling follows the expanded screen while it is open,
  // and choosing an account in Leveling leaves the screens as they are
  await p.evaluate(() => { localStorage.removeItem('hg.lvView'); ui.solo = 2; applyUI(); }); await click(p, '#btnLevel'); await wait(p, 300);
  await click(p, '#lvGoalGold'); await click(p, '#lvItemBtn'); await p.evaluate(() => document.querySelector('#lvItemList [data-item="earth-stone"]').click()); await wait(p);
  await click(p, '#lvAcc button[data-n="4"]'); v = await look(p);
  const vw = () => p.evaluate(() => ({ gold: document.getElementById('lvGoalGold').classList.contains('on'), item: !document.getElementById('lvItemClear').classList.contains('hidden'), solo: ui.solo, acc: Array.from(document.querySelectorAll('#lvAcc button.on')).map(x => x.dataset.n).join() }));
  let w4 = await vw();
  ok('choosing account 4 in Leveling: the expanded screen stays on 2; account 4 shows no item of account 2', w4.solo === 2 && w4.acc === '4' && !w4.item, w4);
  await click(p, '#lvAcc button[data-n="2"]'); let w2 = await vw();
  ok('...back on account 2: its own view again (Gold, with its item)', w2.gold && w2.item && w2.acc === '2', w2);
  await p.evaluate(() => { ui.solo = 4; applyUI(); }); await wait(p, 300); w4 = await vw();
  ok('expanding screen 4 while Leveling is open: Leveling shows account 4', w4.acc === '4' && w4.solo === 4, w4);
  await click(p, '#btnLevel'); await p.evaluate(() => { ui.solo = 2; applyUI(); }); await click(p, '#btnLevel'); await wait(p, 300); w2 = await vw();
  ok('...closed and opened again on screen 2: account 2 as it was left (Gold, its item)', w2.gold && w2.item && w2.acc === '2', w2);
  await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('hg.lvView') || '{}'); v[4] = { goal: 'gold', item: null, sort: 'xp', ball: 'poke-ball' }; localStorage.setItem('hg.lvView', JSON.stringify(v)); });
  await setIn(p, '#lvLevel', '600', 'change'); await click(p, '#lvReset'); w2 = await vw();
  const rs = await p.evaluate(() => ({ level: document.getElementById('lvLevel').value, view: JSON.parse(localStorage.getItem('hg.lvView') || '{}') }));
  ok('the reset button beside the close one: this account back to XP, no item, its level; the other accounts keep theirs', !w2.gold && !w2.item && w2.acc === '2' && rs.level === '677' && rs.view[4] && rs.view[4].goal === 'gold' && rs.view[2].goal === 'xp' && rs.view[2].item === null, [w2, rs]);
  await click(p, '#btnLevel'); await p.evaluate(() => { localStorage.removeItem('hg.lvView'); ui.solo = null; applyUI(); });
  ok('no JavaScript errors', p.errors.length === 0, p.errors); await p.context().close();

  // in Portuguese
  p = await open(b, { extraInit: STUB, huntFile: 'hunt-data.level.js', lang: 'pt-BR' });
  await p.s(2, { name: 'trainer2', vip: true, teamActiveId: 's', level: 550, huntId: 'hippopotas', killsH: 700 });
  await click(p, '#btnLevel'); await wait(p, 400); v = await look(p);
  const pt = await p.evaluate(() => ({ title: document.getElementById('btnLevel').title, h: document.getElementById('lvTitle').textContent, foot: document.querySelector('#levelBox .lvsub').title }));
  ok('in Portuguese: the button, the title, the note', pt.title === 'Upar: as melhores hunts para o XP de um Pok\u00e9mon' && pt.h === 'Upar' && /^Uma estimativa/.test(pt.foot), pt);
  ok('...the day\u2019s types, the bonus, the sections and the table in Portuguese (with the decimal comma)', /^Hoje:Terrestre=[^,]+,Voador=[^:]+:\(muda às .+\)$/.test(v.day) && /^B\u00f4nus de XP: \+50%/.test(v.bonus) && v.rows[0].cells[0] === 'Tipo do dia' && v.secIcons === 'Terrestre,Voador' && v.heads.join('|') === '#|Hunt|Nv|Golpes|Abates / h|XP / h|Ouro / h' && /^\d+,\d\dM$/.test(v.rows[1].cells[5]), [v.day, v.bonus, v.rows[0], v.heads, v.rows[1]]);
  ok('...the Pokémon list too', v.groups[0].indexOf('Equipe:') === 0 && /^\u25b6 Swampert \u00b7 Nv 677 \u00b7 \u00d73,28$/.test(v.optText[0]), [v.groups, v.optText[0]]);
  ok('no JavaScript errors (Portuguese)', p.errors.length === 0, p.errors); await p.context().close();
  await b.close(); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
