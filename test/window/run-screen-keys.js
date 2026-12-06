// run-screen-keys.js (lang-78): Ctrl+1..4 (Cmd on a Mac; the main process sends the number: run-topbar-key.js) expands that game screen; another number switches;
// the number of the expanded screen goes to the Summary (Simple); from the Summary a number expands that screen. A hidden screen is expanded anyway; a screen
// beyond the "Game panels" setting: nothing. With the mini screens on, they follow. The keyboard goes into the screen. The expand buttons say their shortcut.
const { chromium } = require('./pw');
const { open } = require('./scen');
let pass = 0, fail = 0; const ok = (l, c, x) => { console.log((c ? '  PASS  ' : '  FAIL  ') + l + (c ? '' : '   ' + String(JSON.stringify(x)).slice(0, 600))); c ? pass++ : fail++; };
// (a test browser does not treat <webview> as focusable, as Electron does: the call to focus() is recorded instead)
const STUB = `window.__scr = null; __bridgeObject.onScreen = cb => { window.__scr = cb; };
  window.__focused = null; const __f = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function () { if (this.tagName === 'WEBVIEW') window.__focused = this.id; return __f.apply(this, arguments); };`;
const PRE = (o) => Object.keys(o).map(k => `try { localStorage.setItem('hg.${k}', ${JSON.stringify(JSON.stringify(o[k]))}); } catch (e) {}`).join('\n');
const key = (p, n) => p.evaluate(n => window.__scr(n), n).then(() => p.waitForTimeout(250));
const look = p => p.evaluate(() => ({ simple: ui.simple, solo: ui.solo, shown: [1, 2, 3, 4].filter(n => getComputedStyle(document.getElementById('panel' + n)).display !== 'none').join(''),
  minis: [1, 2, 3, 4].filter(n => document.getElementById('panel' + n).classList.contains('mini')).join(''), focus: window.__focused }));
(async () => {
  const b = await chromium.launch();
  let p = await open(b, { extraInit: STUB, w: 1400, h: 900 });
  ok('the window listens for the screen keys', await p.evaluate(() => typeof window.__scr === 'function'));
  let v = await look(p);
  ok('at first: the 4 screens, nothing expanded', !v.simple && v.solo === null && v.shown === '1234', v);
  await key(p, 1); v = await look(p);
  ok('Ctrl+1: screen 1 is expanded (the only screen shown), and the keyboard goes into it', v.solo === 1 && v.shown === '1' && !v.simple && v.focus === 'p1', v);
  await key(p, 2); v = await look(p);
  ok('...Ctrl+2 while 1 is expanded: screen 2 is expanded instead, the keyboard goes into it', v.solo === 2 && v.shown === '2' && v.focus === 'p2', v);
  await key(p, 2); v = await look(p);
  ok('...Ctrl+2 again (the expanded one): the Summary (Simple), nothing expanded', v.simple === true && v.solo === null, v);
  await key(p, 3); v = await look(p);
  ok('from the Summary, Ctrl+3: the Summary closes and screen 3 is expanded', v.simple === false && v.solo === 3 && v.shown === '3' && v.focus === 'p3', v);
  const tips = await p.evaluate(() => [1, 2, 3, 4].map(n => document.querySelector('#panel' + n + ' .ex').title));
  ok('the expand buttons say their shortcut ("Expand: show only this panel (Ctrl+1)", the expanded one "Back to all panels (Ctrl+3)")', tips[0] === 'Expand: show only this panel (Ctrl+1)' && tips[2] === 'Back to all panels (Ctrl+3)' && tips[3] === 'Expand: show only this panel (Ctrl+4)', tips);
  ok('no JavaScript errors', p.errors.length === 0, p.errors); await p.context().close();

  // a hidden screen (its pill off) is expanded anyway; a screen beyond "Game panels" (3 here): nothing
  p = await open(b, { extraInit: STUB + '\n' + PRE({ panels: 3, hidden: [2] }), w: 1400, h: 900 });
  v = await look(p);
  ok('3 game panels, screen 2 hidden: 1 and 3 shown', v.shown === '13' && v.solo === null, v);
  await key(p, 2); v = await look(p);
  ok('Ctrl+2: the hidden screen 2 is expanded anyway', v.solo === 2 && v.shown === '2', v);
  await key(p, 4); v = await look(p);
  ok('Ctrl+4 with 3 game panels: nothing happens (2 stays expanded)', v.solo === 2 && v.shown === '2' && !v.simple, v);
  ok('no JavaScript errors (3 panels)', p.errors.length === 0, p.errors); await p.context().close();

  // the mini screens on: the strip follows the expanded screen
  p = await open(b, { extraInit: STUB + '\n' + PRE({ strip: true, mini: 'right' }), w: 1400, h: 900 });
  await key(p, 1); v = await look(p);
  ok('mini screens on, Ctrl+1: screen 1 expanded, 2 3 4 as mini screens beside it', v.solo === 1 && v.shown === '1234' && v.minis === '234', v);
  await key(p, 3); v = await look(p);
  ok('...Ctrl+3: screen 3 expanded, 1 2 4 are the mini screens now', v.solo === 3 && v.minis === '124' && v.focus === 'p3', v);
  await key(p, 3); v = await look(p);
  ok('...Ctrl+3 again: the Summary', v.simple === true && v.solo === null, v);
  ok('no JavaScript errors (mini screens)', p.errors.length === 0, p.errors); await p.context().close();

  // in Portuguese the tooltip is in Portuguese, with the same shortcut
  p = await open(b, { extraInit: STUB, w: 1400, h: 900, lang: 'pt-BR' });
  const pt = await p.evaluate(() => document.querySelector('#panel1 .ex').title);
  ok('in Portuguese: the expand button says its shortcut too', pt === 'Expandir: mostrar s\u00f3 este painel (Ctrl+1)', pt);
  await p.context().close();
  await b.close(); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();