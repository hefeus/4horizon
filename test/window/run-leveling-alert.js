// run-leveling-alert.js (lang-83, 1.1.2): the "new best hunt" alert. Every even hour and a minute after the tipo do dia changes, each account's Pokémon hunting is
// checked against the daily-type hunts its trainer can enter (leveling.js; the simulation is off here: the quick estimate); a hunt at least 5% better than where it farms,
// new since the last check, lights a ! on the Leveling button, its tooltip naming the account and the hunt. Opening Leveling goes to that account, lights that hunt and
// clears the alert; going to that hunt clears it too. Not in a party, nor in Economy mode, nor with the switch off (Settings). The rule itself: run-leveling.js.
const { chromium } = require('./pw');
const { open } = require('./scen');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 700))); c ? pass++ : fail++; };
const G = { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 };
const ROSTERS = {
  2: { activeId: 's', readyAt: 1, kill: null, party: 1, pokemon: [{ id: 's', speciesId: 260, level: 677, quality: 3.28, growth: G, shiny: false, nickname: null, slot: 1, tms: [] }], total: 1, others: 0, dex: {}, bestiary: {} },
  4: { activeId: 's', readyAt: 1, kill: null, party: 2, pokemon: [{ id: 's', speciesId: 260, level: 677, quality: 3.28, growth: G, shiny: false, nickname: null, slot: 1, tms: [] }], total: 1, others: 0, dex: {}, bestiary: {} }
};
const STUB = `window.__lvNoSim = true; window.__rosters = ${JSON.stringify(ROSTERS)}; __bridgeObject.rosterGet = async (n, q) => { const r = window.__rosters[n]; return r ? JSON.parse(JSON.stringify(r)) : { pokemon: [], activeId: null, readyAt: 0, kill: null }; };`;
const wait = (p, ms) => p.waitForTimeout(ms || 250);
const bar = p => p.evaluate(() => { const b = document.getElementById('btnLevel'), g = b.querySelector('.lvbang'); return { bang: g ? g.textContent : null, title: b.title }; });
(async () => {
  const b = await chromium.launch();
  const p = await open(b, { extraInit: STUB, huntFile: 'hunt-data.level.js' });
  await p.s(1, { name: 'trainer1' });
  await p.s(4, { name: 'trainer4', vip: false, teamActiveId: 's', level: 650, huntId: 'hippopotas' });
  await wait(p, 5600);          // (the first look at the clock, 5 s after the start: it only notes the slot and the day; it loads the hunt data)
  // the hunts as the check sees them (Thursday: Ground and Flying): the best daily-type one, and a hunt of another type well below it for account 2 to be on
  const plan = await p.evaluate(() => { const M = LEVELING.make(HUNT_DATA), r = M.rank({ speciesId: 260, level: 677, quality: 3.28, growth: { hp: 30, atk: 32, def: 32, spa: 27, spd: 25, spe: 30 } }, { daily: M.dayAt(Date.now()).types, bonus: 1, maxUnlock: 650, goal: 'xp' });
    const best = r.daily.find(h => h.reach !== false), low = r.rows.filter(h => h.reach !== false && !h.daily && h.xph < best.xph * 0.9).sort((a, b) => a.xph - b.xph)[0];
    return { best: best.id, name: best.name, cur: low && low.id, pct: low ? Math.round((best.xph / low.xph - 1) * 100) : null }; });
  ok('(the data: a best daily-type hunt, and a hunt of another type at least 10% below it)', !!plan.best && !!plan.cur && plan.pct >= 10, plan);
  await p.s(2, { name: 'trainer2', vip: false, teamActiveId: 's', level: 650, huntId: plan.cur });
  let v = await p.evaluate(() => ({ clock: window.__lvAlert.clock(), st: window.__lvAlert.state(), on: document.getElementById('sLvAlert').checked }));
  ok('5 s after the start the clock is noted (slot and day), no check yet; the switch in Settings is on by default', v.clock[0] !== null && v.clock[1] !== null && JSON.stringify(v.st) === '{}' && v.on, v);
  let s = await bar(p);
  ok('no ! on the Leveling button yet', s.bang === null && s.title === 'Leveling: the best hunts for a Pokémon\'s XP', s);
  // a new even-hour slot: the next look at the clock runs the check
  await p.evaluate(() => window.__lvAlert.clock(['old-slot', window.__lvAlert.clock()[1]])); await p.evaluate(() => window.__lvAlert.tick()); await wait(p, 300);
  v = await p.evaluate(() => window.__lvAlert.state()); s = await bar(p);
  ok('a new even-hour slot runs the check: account 2 (on a hunt well below the best daily-type one) gets an alert naming it, with the gain', v[2] && v[2].flag && v[2].flag.id === plan.best && v[2].flag.pct === plan.pct && v[2].best === plan.best && v[2].told === plan.best, [v, plan]);
  ok('...account 4 is in a party: not checked; account 1 sent no hunt: not checked', !v[4] && !v[1], v);
  ok('...a ! on the Leveling button, and its tooltip names the account, the hunt and the gain', s.bang === '!' && s.title === 'Leveling: the best hunts for a Pokémon\'s XP\ntrainer2: new best hunt: ' + plan.name + ' (+' + plan.pct + '% Pokémon XP / h)', s);
  let dg = await p.evaluate(() => window.__lvAlertDiag());
  const a2 = dg.accounts.find(a => a.n === 2), a4 = dg.accounts.find(a => a.n === 4);
  ok('for the Diagnostics report: the switch, one check run, and on account 2 the best hunt, where it is, the gain, "alert" and the ! waiting', dg.on && dg.runs === 1 && dg.lastAgeSec !== null && a2 && a2.best.name === plan.name && a2.cur.name && a2.gain === plan.pct && a2.why === 'alert' && a2.waiting && a2.waiting.name === plan.name, dg);
  ok('...account 4: not checked, in a party of 2; account 1 (no hunt seen): not checked, says so', a4 && a4.skip === 'in a party of 2' && dg.accounts.some(a => a.n === 1 && a.skip === 'no hunt seen on this account'), dg.accounts);
  await p.evaluate(() => window.__lvAlert.check()); v = await p.evaluate(() => window.__lvAlert.state());
  dg = await p.evaluate(() => window.__lvAlertDiag());
  ok('...the next check with nothing new: "the same best as at the last check", the ! still waiting', dg.runs === 2 && dg.accounts.find(a => a.n === 2).why === 'the same best as at the last check' && !!dg.accounts.find(a => a.n === 2).waiting, dg.accounts);
  ok('another check with nothing new: the alert stays as it was', v[2].flag && v[2].flag.id === plan.best && v[2].flag.pct === plan.pct, v);
  const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('hg.lvAlert')));
  ok('...kept on this computer (the window storage), so it is still there after a restart', kept && kept[2] && kept[2].flag && kept[2].flag.id === plan.best, kept);
  // the switch off: no ! and no check
  await p.evaluate(() => { const e = document.getElementById('sLvAlert'); e.checked = false; e.dispatchEvent(new Event('change')); }); s = await bar(p);
  const off = await p.evaluate(() => window.__lvAlert.check());
  ok('the switch off (Settings): the ! goes and no check runs', s.bang === null && !/new best/.test(s.title) && off === false, [s, off]);
  await p.evaluate(() => { const e = document.getElementById('sLvAlert'); e.checked = true; e.dispatchEvent(new Event('change')); }); s = await bar(p);
  ok('...on again: the ! of the alert not seen yet is back', s.bang === '!', s);
  // Economy mode: no check
  await p.evaluate(() => document.getElementById('btnEco').click()); await wait(p);
  await p.evaluate(() => window.__lvAlert.reset());
  const eco = await p.evaluate(() => window.__lvAlert.check()), st = await p.evaluate(() => window.__lvAlert.state());
  ok('in Economy mode no check runs', eco === false && JSON.stringify(st) === '{}', [eco, st]);
  dg = await p.evaluate(() => window.__lvAlertDiag());
  ok('...the report counts the checks skipped: 1 with the switch off, 1 in Economy mode', dg.skip.off === 1 && dg.skip.economy === 1 && dg.skip.light === 0, dg.skip);
  await p.evaluate(() => document.getElementById('btnEco').click()); await wait(p);
  await p.evaluate(() => window.__lvAlert.check());
  // opening Leveling: on the account of the alert, its hunt lit, the alert cleared
  await p.evaluate(() => document.getElementById('btnLevel').click()); await wait(p, 600);
  v = await p.evaluate(() => ({ acc: Array.from(document.querySelectorAll('#lvAcc button.on')).map(b => b.dataset.n).join(), lit: Array.from(document.querySelectorAll('#lvOut tr.lvnew')).map(tr => tr.querySelector('.hn').textContent.replace(/\s+/g, ' ').trim()), st: window.__lvAlert.state() }));
  s = await bar(p);
  ok('the button opens Leveling on the account of the alert (2), with that hunt lit and marked "! new best"', v.acc === '2' && v.lit.length === 1 && v.lit[0].indexOf(plan.name) === 0 && /! new best$/.test(v.lit[0]), v);
  ok('...and the alert is cleared: no ! any more (what it named is still kept, for the next check)', !v.st[2].flag && v.st[2].told === plan.best && s.bang === null && s.title === 'Leveling: the best hunts for a Pokémon\'s XP', [v.st, s]);
  await p.evaluate(() => document.getElementById('lvClose').click());
  // going to that hunt clears the alert
  await p.evaluate(() => window.__lvAlert.reset()); await p.evaluate(() => window.__lvAlert.check()); s = await bar(p);
  ok('(a new alert)', s.bang === '!', s);
  await p.s(2, { huntId: plan.best }); await p.evaluate(() => window.__lvAlert.show()); s = await bar(p);
  v = await p.evaluate(() => window.__lvAlert.state());
  ok('the account goes to the hunt of the alert: the ! goes', s.bang === null && !v[2].flag, [s, v]);
  await p.evaluate(() => window.__lvAlert.check()); v = await p.evaluate(() => window.__lvAlert.state()); s = await bar(p);
  ok('...and a check there does not light it again (it is on the best one)', !v[2].flag && s.bang === null, v);
  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAILED', e && e.message); process.exit(1); });
