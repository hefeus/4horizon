// run-today.js: the day's tracker of the Overview (lang-47): shinies, great catches (IV 170+ or Legendary or better), valuable drops, hatched eggs,
// evolutions and new hunts, from 00:00 to 23:59, kept on this computer (it survives a restart, a new day starts empty), each thing once
const { chromium } = require('./pw');
const { open, feedAll } = require('./scen');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 700))); c ? pass++ : fail++; };
let seq = 700;
const cat = (p, n, name, iv, q, rarity, extra) => p.s(n, { catchEvent: Object.assign({ name, iv, max: 192, quality: q, rarity: rarity + ' \u00d7' + q, shiny: false, time: '12:' + String(seq % 60).padStart(2, '0') }, extra || {}), catchSeq: ++seq });
const rows = p => p.dash().evaluate(() => Array.from(document.querySelectorAll('#todayList .ev')).map(e => ({ kind: e.className.replace('ev ', ''), tm: e.querySelector('.when').textContent, ic: e.querySelector('.mk').textContent, tx: e.querySelector('.tx').textContent.replace(/\s+/g, ' ').trim(), title: e.querySelector('.tx').title }))).then(l => l.filter(x => !/Magikarp · IV 191/.test(x.tx)));      // (the test data's own capture, a real great catch, is left out of the counts)
const settle = p => p.waitForTimeout(1300);

(async () => {
  const b = await chromium.launch();
  let p = await open(b, { w: 1700, h: 1000 }); await feedAll(p);
  await p.evaluate(() => { if (!ui.simple) document.getElementById('btnSimple').click(); }); await p.waitForTimeout(300);
  await p.dash().evaluate(() => { Object.keys(localStorage).filter(k => k.indexOf('4h.today') === 0).forEach(k => localStorage.removeItem(k)); location.reload(); }); await p.waitForTimeout(1500);
  const lay = await p.dash().evaluate(() => { const c = document.getElementById('todayCard'), cap = document.getElementById('capList').closest('.card'), r = c.getBoundingClientRect(), rc = cap.getBoundingClientRect();
    return { title: c.querySelector('.h span').textContent, beside: Math.abs(r.top - rc.top) < 2 && r.left > rc.right, empty: (document.querySelector('#todayList .empty') || {}).textContent || '', count: document.getElementById('todayCount').textContent }; });
  ok('a "Today\u2019s highlights" card beside Latest captures (lang-76: the short title, the hours are in its tooltip)', lay.title.trim() === 'Today\u2019s highlights' && lay.beside, lay);
  const emptyNow = await p.dash().evaluate(() => today.items.length);
  ok('the capture the test data had already sent (Magikarp IV 191), sent again when the Summary was loaded again, is NOT taken as new', emptyNow === 0, emptyNow);
  await p.dash().evaluate(() => { today.items = []; drawToday(); });
  lay.empty = await p.dash().evaluate(() => (document.querySelector('#todayList .empty') || {}).textContent || ''); lay.count = await p.dash().evaluate(() => document.getElementById('todayCount').textContent);
  ok('...empty, it says what will show there (great catches and drops as set in the notification settings) and that it is kept through a restart', /^Nothing yet today\. Shinies, great catches and valuable drops \(as set in Settings › Notifications\), hatched eggs, evolutions and new hunts show here/.test(lay.empty) && /also after the app is closed and opened again\.$/.test(lay.empty) && lay.count === '', lay);
  // ---- captures
  await cat(p, 2, 'Gengar', 120, 1.2, 'Rara', { shiny: true }); await cat(p, 1, 'Magikarp', 175, 1.0, 'Comum'); await cat(p, 3, 'Rhyhorn', 74, 1.8, 'Lendária'); await cat(p, 4, 'Zubat', 150, 1.4, 'Épica'); await cat(p, 1, 'Eevee', 180, 2.9, 'Divina', { shiny: true });
  await settle(p);
  let r = await rows(p);
  ok('captures: a shiny, IV 175, a Legendary roll (IV 74) and a shiny Divine IV 180 are listed, newest first; IV 150 Épica is not', r.map(x => x.kind).join() === 'shiny,catch,catch,shiny' && /Eevee/.test(r[0].tx) && /Gengar/.test(r[3].tx), r.map(x => x.kind + ' ' + x.tx));
  ok('...each row: the time, a mark, the account and what happened', r[1].tx === 'trainer3: Great catch: Rhyhorn · IV 74/192 · Lendária ×1.8' && r[3].tx === 'trainer2: Shiny captured: Gengar · IV 120/192 · Rara ×1.2' && /^\d\d:\d\d$/.test(r[0].tm) && r[0].ic === '✦' && r[1].ic === '★', r);
  ok('...a shiny that is also a great catch is ONE row (shiny)', r.filter(x => /Eevee/.test(x.tx)).length === 1);
  ok('...the count on the card', (await p.dash().evaluate(() => document.getElementById('todayCount').textContent)) === String(await p.dash().evaluate(() => today.items.length)));
  await p.dash().evaluate(() => location.reload()); await p.waitForTimeout(1600);
  ok('the Summary loaded again (the window sends the last capture of each account again): nothing doubled, everything still there', (await rows(p)).length === 4, (await rows(p)).map(x => x.tx));
  // ---- drops (the session's totals; the highlight price of the Summary: $10K each)
  const drops = (n, sid, list) => p.s(n, { startedAt: sid, drops: list.map(([name, qty, each]) => ({ name, qty, value: qty * each })) });
  await drops(1, 9001, [['Water gem', 1, 15000], ['Small stone', 40, 20]]); await settle(p);
  ok('drops: what an account already had when first seen is not announced', (await rows(p)).length === 4);
  await drops(1, 9001, [['Water gem', 3, 15000], ['Small stone', 80, 20]]); await settle(p);
  r = await rows(p);
  ok('...2 more Water gems ($15K each) are; 40 more Small stones ($20) are not', r.length === 5 && r[0].kind === 'drop' && r[0].tx === 'trainer1: Valuable drop: Water gem ×2 · $15K each' && r[0].ic === '$', r[0]);
  await drops(1, 9002, [['Water gem', 1, 15000]]); await settle(p);
  ok('...a new hunt session starts again from what it holds (nothing announced at once)', (await rows(p)).length === 5);
  await drops(1, 9002, [['Water gem', 2, 15000]]); await settle(p);
  ok('...and announces what it gets after that', (await rows(p))[0].tx === 'trainer1: Valuable drop: Water gem ×1 · $15K each');
  // ---- lang-75: the three counters in the header (shiny captured, shiny stones, adupokes)
  const header = () => p.dash().evaluate(() => Array.from(document.querySelectorAll('#todayTot .tc')).map(e => ({ k: e.classList.contains('shiny') ? 'shiny' : e.classList.contains('stone') ? 'stone' : 'adu', n: e.querySelector('b').textContent, title: e.title })));
  let H = await header();
  ok('the header has a counter for shinies captured (two shinies have been captured: Gengar and Eevee)', H.length >= 1 && H.find(x => x.k === 'shiny') && H.find(x => x.k === 'shiny').n === '2' && /Shinies captured today/.test(H.find(x => x.k === 'shiny').title), H);
  ok('...no Pedra Shiny / Adupoke counter yet (no such drop)', !H.find(x => x.k === 'stone') && !H.find(x => x.k === 'adu'), H);
  await drops(2, 9100, [['shiny-stone', 1, 1000]]); await settle(p);
  await drops(2, 9100, [['shiny-stone', 4, 1000]]); await settle(p);          // 3 more
  await drops(3, 9200, [['adupoke', 1, 1000]]); await settle(p);
  await drops(3, 9200, [['adupoke', 3, 1000]]); await settle(p);               // 2 more
  H = await header();
  const stone = H.find(x => x.k === 'stone'), adu = H.find(x => x.k === 'adu');
  ok('the Pedra Shiny counter shows 3 (the first look of a session is the start, as drops do)', stone && stone.n === '3' && /Pedras Shiny picked up today/.test(stone.title), [stone, H]);
  ok('the Adupoke counter shows 2', adu && adu.n === '2' && /Adupokes picked up today/.test(adu.title), [adu, H]);
  await drops(2, 9100, [['shiny-stone', 4, 1000]]); await settle(p);
  ok('...the same amount again: the counter is unchanged (keys stop doubles)', (await header()).find(x => x.k === 'stone').n === '3');
  await p.dash().evaluate(() => location.reload()); await p.waitForTimeout(1600);
  H = await header();
  ok('after a reload: the three counters are still there, with the same numbers (saved under today.counts)', H.find(x => x.k === 'shiny').n === '2' && H.find(x => x.k === 'stone').n === '3' && H.find(x => x.k === 'adu').n === '2', H);
  const saved = await p.dash().evaluate(() => { const k = Object.keys(localStorage).find(k => k.indexOf('4h.today.') === 0); return JSON.parse(localStorage.getItem(k)).counts; });
  ok('...the saved counts are the same object (shiny, shinyStone, adupoke)', saved.shiny === 2 && saved.shinyStone === 3 && saved.adupoke === 2, saved);
  // lang-76+: a new drop in the SAME session right AFTER a reload bumps the counter (regression reported 2026-11-23: a reload mid-session lost the next drop because the per-session baseline was in memory only)
  await drops(3, 9200, [['adupoke', 4, 1000]]); await settle(p);
  const H3 = await header();
  ok('after a reload, one more Adupoke drop in the same session bumps the counter at once (baseline survives the reload)', H3.find(x => x.k === 'adu').n === '3', H3);
  // ---- evolution (a member of the team, same id, another species)
  const tm = (sp, name) => [{ id: '7', speciesId: 62, name: 'Poliwrath', level: 160, xp: 1, hp: 1, maxHp: 2, slot: 1 }, { id: '8', speciesId: sp, name, level: 76, xp: 1, hp: 1, maxHp: 2, slot: 2 }];
  await p.s(3, { teamList: tm(116, 'Horsea'), teamActiveId: '7' }); await settle(p);
  await p.s(3, { teamList: tm(117, 'Seadra'), teamActiveId: '7' }); await settle(p);
  r = await rows(p);
  ok('evolution: "Evolved: Horsea → Seadra"', r[0].kind === 'evo' && r[0].tx === 'trainer3: Evolved: Horsea → Seadra' && r[0].ic === '⇧', r[0]);
  // ---- new hunts (the trainer level)
  const U = await p.dash().evaluate(() => Math.max(...HUNT_DATA.hunts.map(x => x.unlock || 0)));          // (the hunt data of the tests is small: its highest unlock level)
  const unl = await p.dash().evaluate(u => HUNT_DATA.hunts.filter(x => x.unlock === u).map(x => x.name), U);
  await p.s(4, { level: U - 1 }); await settle(p);
  const nBefore = (await rows(p)).filter(x => x.kind === 'hunt' && / \(level /.test(x.tx) && x.tx.endsWith('(level ' + U + ')')).length;
  await p.s(4, { level: U }); await settle(p);
  r = await rows(p);
  const mine = r.filter(x => x.kind === 'hunt' && x.tx.endsWith('(level ' + U + ')'));
  ok('trainer level ' + (U - 1) + ' → ' + U + ': each hunt it opens ("New hunt unlocked: … (level ' + U + ')")', unl.length > 0 && nBefore === 0 && mine.length === Math.min(6, unl.length) && mine.some(x => x.tx === 'trainer4: New hunt unlocked: ' + unl[0] + ' (level ' + U + ')') && mine[0].ic === '⚑', [U, unl, mine]);
  // ---- eggs
  const now = await p.evaluate(() => Date.now());
  await p.s(2, { eggs: [{ id: 'e1', speciesName: 'Charmander', status: 'incubating', startedAt: now - 7 * 3600e3, readyAt: now - 3600e3 }, { id: 'e2', speciesName: 'Eevee', shiny: true, status: 'incubating', startedAt: now - 3600e3, readyAt: now + 5 * 3600e3 }] }); await settle(p);
  await p.s(2, { eggs: [{ id: 'e2', speciesName: 'Eevee', shiny: true, status: 'incubating', startedAt: now - 3600e3, readyAt: now + 5 * 3600e3 }] }); await settle(p);
  r = await rows(p);
  ok('eggs: one whose time was up and is gone from the incubator hatched ("Egg hatched: Charmander")', r[0].kind === 'egg' && r[0].tx === 'trainer2: Egg hatched: Charmander', r[0]);
  await p.s(2, { eggs: [] }); await settle(p);
  ok('...one taken out before its time is not counted as hatched', (await rows(p)).filter(x => x.kind === 'egg').length === 1);
  // lang-76 (owner's choice 2026-11-26): whole coloured rows for a hatched egg (green) and an evolution (white), like a shiny; a valuable drop colours its $ only
  const look = await p.dash().evaluate(() => { const g = k => { const e = document.querySelector('#todayList .ev.' + k); if (!e) return null; const s = getComputedStyle(e); return { mk: getComputedStyle(e.querySelector('.mk')).color, edge: s.boxShadow, bg: s.backgroundImage }; }; return { egg: g('egg'), evo: g('evo'), drop: g('drop:not(.special)') }; });
  ok('a hatched egg is a green row (green icon and left edge, a green background), an evolution a white one; a valuable drop has no coloured row (its $ only)', look.egg && look.egg.mk === 'rgb(110, 231, 160)' && /rgb\(110, 231, 160\)/.test(look.egg.edge) && /gradient/.test(look.egg.bg)
    && look.evo && look.evo.mk === 'rgb(255, 255, 255)' && /rgb\(255, 255, 255\)/.test(look.evo.edge) && /gradient/.test(look.evo.bg) && look.drop && !/gradient/.test(look.drop.bg) && look.drop.edge === 'none', look);
  // ---- lang-56: Settings › Notifications decide what a great catch and a valuable drop are (as for the notifications)
  const rules = (iv, q, mode, drop) => p.dash().evaluate(r => { window.postMessage(r, '*'); }, { type: 'rules', goodCatch: { minIV: iv, minQuality: q, mode }, rareDrop: { minValue: drop } });
  const kinds = async () => (await rows(p)).map(x => x.kind + ':' + x.tx.replace(/^.*?: /, '').split(' · ')[0].replace(/^.*: /, '')).join(',');
  await cat(p, 3, 'Mankey', 116, 1.79, 'Lendária'); await cat(p, 4, 'Exeggcute', 120, 1.77, 'Lendária'); await cat(p, 1, 'Abra', 176, 1.2, 'Rara'); await settle(p);
  await rules(175, 2, 'or', 10000); await p.waitForTimeout(300);
  let k = await kinds();
  ok('your numbers (IV 175 OR quality 2): the Legendary ×1.79 Mankey and ×1.77 Exeggcute are NOT great catches any more; IV 176 is', !/catch:Mankey/.test(k) && !/catch:Exeggcute/.test(k) && /catch:Abra/.test(k), k);
  ok('...shinies are always shown', /shiny:Eevee/.test(k) && /shiny:Gengar/.test(k), k);
  ok('...the count on the card is the number of rows shown', await p.dash().evaluate(() => Number(document.getElementById('todayCount').textContent) === document.querySelectorAll('#todayList .ev').length));
  await rules(100, 1.7, 'or', 10000); await p.waitForTimeout(300); k = await kinds();
  ok('lower numbers (IV 100 OR quality 1.7): the Mankey and the Exeggcute come back at once (they were kept)', /catch:Mankey/.test(k) && /catch:Exeggcute/.test(k), k);
  await rules(110, 1.78, 'and', 10000); await p.waitForTimeout(300); k = await kinds();
  ok('AND (IV 110 AND quality 1.78): only the Mankey (116, ×1.79) is both', /catch:Mankey/.test(k) && !/catch:Exeggcute/.test(k) && !/catch:Abra/.test(k), k);
  await rules(175, 2, 'or', 20000); await p.waitForTimeout(300); k = await kinds();
  ok('Valuable drop "worth at least $20,000": the Water gems ($15K each) are no longer shown', !/drop:/.test(k), k);
  // lang-76: a Pelo de Eevee ($10K) still shows at $20,000 (Eevee items are never hidden by the price), in its own colour (reported 2026-11-26: it looked like any drop)
  await drops(2, 9300, [['Pelo de Eevee', 1, 10000]]); await settle(p); await drops(2, 9300, [['Pelo de Eevee', 2, 10000]]); await settle(p);
  const ee = await p.dash().evaluate(() => { const r = Array.from(document.querySelectorAll('#todayList .ev')).find(e => /Pelo de Eevee/.test(e.textContent)); const it = r && r.querySelector('.it'); return r ? { cls: r.className, col: r.style.getPropertyValue('--special'), mk: getComputedStyle(r.querySelector('.mk')).color, name: it ? it.textContent : null, nameCol: it ? getComputedStyle(it).color : null, tip: r.querySelector('.tx').title } : null; });
  ok('...but a Pelo de Eevee ($10K) is shown at $20,000 too, in its own colour (a deeper brown, owner 2026-11-26), the same as its Session drops row', ee && /\bspecial\b/.test(ee.cls) && ee.col === '#a0703c' && ee.mk === 'rgb(160, 112, 60)', ee);
  ok('...its name is in that colour too, and the tooltip is plain text', ee && ee.name === 'Pelo de Eevee' && ee.nameCol === 'rgb(160, 112, 60)' && !/</.test(ee.tip), ee);
// lang-77: the Chave de Chefe (boss key) sells for $0, and the reader sends NO value for it (null, as ws-reader.js does): still shown, in indigo, and counted in the header with the game's icon
await p.s(2, { startedAt: 9300, drops: [{ id: 'eevee-fur', name: 'Pelo de Eevee', qty: 2, value: 20000 }, { id: 'boss-key', name: 'Chave de Chefe', qty: 1, value: null }] }); await settle(p);
const bk = await p.dash().evaluate(() => { const r = Array.from(document.querySelectorAll('#todayList .ev')).find(e => /Chave de Chefe/.test(e.textContent)), tc = document.querySelector('#todayTot .tc.key'); return { row: r ? { cls: r.className, col: r.style.getPropertyValue('--special'), name: getComputedStyle(r.querySelector('.it')).color, tx: r.querySelector('.tx').textContent.replace(/\s+/g, ' ').trim() } : null, tc: tc ? { n: tc.querySelector('b').textContent, title: tc.title } : null }; });
ok('a Chave de Chefe ($0) is shown anyway, in indigo (#8f7cff), and counted in the header (its icon is item-icons/boss-key.png; \"Chaves de Chefe picked up today\")', bk.row && /\bspecial\b/.test(bk.row.cls) && bk.row.col === '#8f7cff' && bk.row.name === 'rgb(143, 124, 255)' && /: Rare drop: Chave de Chefe \u00d71$/.test(bk.row.tx) && bk.tc && bk.tc.n === '1' && bk.tc.title === 'Chaves de Chefe picked up today', bk);
// lang-78: the Shiny Stone has its own colour too (ice cyan #7fd6f0, owner 2026-12-05), in Today's highlights and Session drops
await p.s(2, { startedAt: 9300, drops: [{ id: 'eevee-fur', name: 'Pelo de Eevee', qty: 2, value: 20000 }, { id: 'boss-key', name: 'Chave de Chefe', qty: 1, value: null }, { id: 'shiny-stone', name: 'Shiny Stone', qty: 1, value: 1000000 }] }); await settle(p);
const ss = await p.dash().evaluate(() => { const r = Array.from(document.querySelectorAll('#todayList .ev')).find(e => /Shiny Stone/.test(e.textContent)), d = Array.from(document.querySelectorAll('#dropsList .row')).find(e => /Shiny Stone/.test(e.textContent)); return { today: r ? { cls: r.className, col: r.style.getPropertyValue('--special'), tx: r.querySelector('.tx').textContent.replace(/\s+/g, ' ').trim() } : null, drops: d ? { cls: d.className, col: d.style.getPropertyValue('--special') } : null }; });
ok('a Shiny Stone is an ice-cyan row in both cards (and still a "Valuable drop … $1M each", since it sells)', ss.today && /\bspecial\b/.test(ss.today.cls) && ss.today.col === '#7fd6f0' && /Valuable drop: Shiny Stone \u00d71 \u00b7 \$1M each/.test(ss.today.tx) && ss.drops && /\bspecial\b/.test(ss.drops.cls) && ss.drops.col === '#7fd6f0', ss);
  await rules(175, 2, 'or', 10000); await p.waitForTimeout(300);
  ok('...at $10,000 they are again', /drop:/.test(await kinds()));
  // ---- lang-57: a box of its own height, with a scroll bar, like Latest captures
  const box = await p.dash().evaluate(() => {
    const keep = today.items.slice(); for (let i = 0; i < 30; i++) today.items.push({ t: Date.now() - i * 60000, acc: i % 4, name: 'x', kind: 'shiny', p: { name: 'Test' + i, iv: 100, max: 192, rarity: 'Rara ×1.2' } });
    drawToday();
    const L = document.getElementById('todayList'), c1 = document.getElementById('capList').closest('.card').getBoundingClientRect(), c2 = document.getElementById('todayCard').getBoundingClientRect();
    const C = document.getElementById('capList'), capFull = C.scrollHeight >= C.clientHeight && C.clientHeight >= 315;
    const r = { scrolls: L.scrollHeight > L.clientHeight + 10 && getComputedStyle(L).overflowY === 'auto', h: L.clientHeight, top: Math.abs(c1.top - c2.top), bottom: Math.abs(c1.bottom - c2.bottom), capFull };
    today.items = keep; drawToday(); return r;
  });
  ok('with many highlights the list fills the rest of the card and scrolls; both cards start on the same line (lang-76: fixed card height, not fixed scrollbox height)', box.scrolls && box.h >= 300 && box.top <= 1, box);
  ok('...and when Latest captures is full too, they also end on the same line', !box.capFull || box.bottom <= 2, box);
  await p.dash().evaluate(() => { for (let i = 0; i < 20; i++) logCapture(i % 4, { name: 'Fill' + i, iv: 50, max: 192, quality: 1, rarity: 'Comum ×1.0', time: '12:00' }); drawCaptures(); });
  const box2 = await p.dash().evaluate(() => { const keep = today.items.slice(); for (let i = 0; i < 30; i++) today.items.push({ t: Date.now(), acc: 0, name: 'x', kind: 'shiny', p: { name: 'T', iv: 1, max: 192, rarity: '' } }); drawToday();
    const c1 = document.getElementById('capList').closest('.card').getBoundingClientRect(), c2 = document.getElementById('todayCard').getBoundingClientRect(), r = Math.abs(c1.bottom - c2.bottom); today.items = keep; drawToday(); return r; });
  ok('...(checked with both lists full: they end on the same line)', box2 <= 2, box2);
  // ---- kept through a restart, a new day starts empty
  const before = (await rows(p)).map(x => x.tx);
  await p.dash().evaluate(() => location.reload()); await p.waitForTimeout(1600);
  await rules(175, 2, 'or', 10000); await p.waitForTimeout(300);          // (the window sends the settings each time the Summary is loaded: checked below)
  ok('closed and opened again (the same day): the whole list is still there', JSON.stringify((await rows(p)).map(x => x.tx)) === JSON.stringify(before), (await rows(p)).length);
  await p.clock.setFixedTime(new Date(now + 26 * 3600e3)); await p.dash().evaluate(() => renderAll()); await p.waitForTimeout(300);
  ok('the next day: empty again', (await rows(p)).length === 0 && /^Nothing yet today/.test(await p.dash().evaluate(() => document.querySelector('#todayList .empty').textContent)));
  ok('a capture the window sends again when the Summary is loaded again on a NEW day (yesterday\u2019s last one) is not taken as today\u2019s', (await p.dash().evaluate(() => { location.reload(); return 1; })) && (await p.waitForTimeout(1600), (await rows(p)).length === 0), await rows(p));
  await p.dash().evaluate(() => { const d = new Date().toISOString().slice(0, 10); Object.keys(localStorage).filter(k => k.indexOf('4h.today') === 0).forEach(k => localStorage.removeItem(k)); localStorage.setItem('4h.today.' + d, '{"date":"' + d + '","items":[{"t":"x"},null,{"t":1,"kind":"shiny"}],"keys":[5]}'); location.reload(); }); await p.waitForTimeout(1500);
  ok('saved data that makes no sense is left out (no error)', (await rows(p)).length === 0 && p.errors.length === 0, p.errors);
  ok('no JavaScript errors', p.errors.length === 0, p.errors);
  await p.context().close();
  // ---- the window sends your notification settings to the Summary when it loads, and again when you change them
  const NG = `__bridgeObject.notifyGet = async () => (window.__nc || (window.__nc = { enabled: true, events: {}, goodCatch: { minIV: 175, minQuality: 2, mode: 'or' }, rareDrop: { minValue: 10000 }, stopped: { noKillsSeconds: 500, silentSeconds: 500 }, suppliesLow: { minRunwayHours: 1, minSampleMinutes: 10 }, quietHours: {}, cooldownSeconds: 60, sound: true }));
    __bridgeObject.notifySet = async patch => { const c = await __bridgeObject.notifyGet(); if (patch.goodCatch) Object.assign(c.goodCatch, patch.goodCatch); if (patch.rareDrop) Object.assign(c.rareDrop, patch.rareDrop); c.saved = true; return c; };`;
  p = await open(b, { w: 1700, h: 1000, extraInit: NG }); await feedAll(p); await p.waitForTimeout(500);
  ok('at the start the Summary gets your Great catch and Valuable drop settings (IV 175 OR 2, $10,000)', JSON.stringify(await p.dash().evaluate(() => todayRule)) === JSON.stringify({ goodCatch: { minIV: 175, minQuality: 2, mode: 'or' }, rareDrop: { minValue: 10000 } }), await p.dash().evaluate(() => todayRule));
  await p.click('#btnSettings'); await p.waitForTimeout(300);
  await p.fill('#nIV', '150'); await p.dispatchEvent('#nIV', 'change'); await p.waitForTimeout(500);
  ok('...and changing "IV at least" in Settings reaches it at once', (await p.dash().evaluate(() => todayRule && todayRule.goodCatch.minIV)) === 150, await p.dash().evaluate(() => todayRule));
  ok('no JavaScript errors (settings)', p.errors.length === 0, p.errors);
  await p.context().close();
  // ---- Portuguese, and a list made in English shown in Portuguese
  p = await open(b, { w: 1700, h: 1000 }); await feedAll(p);
  await p.evaluate(() => { if (!ui.simple) document.getElementById('btnSimple').click(); }); await p.waitForTimeout(300);
  await p.dash().evaluate(() => { Object.keys(localStorage).filter(k => k.indexOf('4h.today') === 0).forEach(k => localStorage.removeItem(k)); location.reload(); }); await p.waitForTimeout(1500);
  await cat(p, 2, 'Gengar', 120, 1.2, 'Rara', { shiny: true }); await settle(p);
  await p.evaluate(() => { const s = document.getElementById('langSel'); s.value = 'pt-BR'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(900);
  await p.dash().evaluate(() => renderAll()); await p.waitForTimeout(300);
  r = await rows(p);
  const ptTitle = await p.dash().evaluate(() => document.getElementById('todayTitle').textContent);
  ok('in Portuguese: "Destaques de hoje" (lang-76: the short title), and a row kept in English is written in Portuguese ("Shiny capturado")', ptTitle === 'Destaques de hoje' && r.length === 1 && r[0].tx === 'trainer2: Shiny capturado: Gengar · IV 120/192 · Rara ×1.2', [ptTitle, r]);
  ok('no JavaScript errors (Portuguese)', p.errors.length === 0, p.errors);
  await b.close(); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('FAILED ' + e.message + '\n' + e.stack); process.exit(1); });
