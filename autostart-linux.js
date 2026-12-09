// autostart-linux.js: "start with the PC" on Linux. Electron's getLoginItemSettings / setLoginItemSettings work on Windows and macOS only, so settings.js
// uses these two functions there instead, with the same arguments and answers. The entry is a file of the XDG autostart standard,
// ~/.config/autostart/4horizon.desktop, that the desktop (GNOME, KDE, XFCE...) opens at sign-in. One file holds one entry: the last one set.
// X-4horizon-Exec keeps the exact program and arguments, so the entry is compared without reading the quoted Exec line back.

const fs = require('fs');
const path = require('path');
const os = require('os');

const KEY = 'X-4horizon-Exec=';

function fileOf() {
  const base = process.env.XDG_CONFIG_HOME && path.isAbsolute(process.env.XDG_CONFIG_HOME) ? process.env.XDG_CONFIG_HOME : path.join(os.homedir(), '.config');
  return path.join(base, 'autostart', '4horizon.desktop');
}

// Desktop Entry spec, "The Exec key": a quoted argument escapes " ` $ \ with a backslash, % is written %%, and then every backslash of the value is doubled.
const quoteArg = a => ('"' + a.replace(/["`$\\]/g, m => '\\' + m).replace(/%/g, '%%') + '"').replace(/\\/g, '\\\\');

function entryOf(o) {
  const list = [o && o.path].concat(o && Array.isArray(o.args) ? o.args : []);
  return list.every(a => typeof a === 'string' && a.length > 0 && !/[\r\n]/.test(a)) ? list : null;
}

function readEntry() {
  try {
    const line = fs.readFileSync(fileOf(), 'utf8').split('\n').find(l => l.startsWith(KEY));
    const list = line ? JSON.parse(line.slice(KEY.length)) : null;
    return Array.isArray(list) && list.length && list.every(a => typeof a === 'string') ? list : null;
  } catch (e) { return null; }
}

function getLoginItemSettings(o) {
  const want = entryOf(o), have = readEntry();
  return { openAtLogin: !!(want && have && JSON.stringify(want) === JSON.stringify(have)) };
}

function setLoginItemSettings(o) {
  const f = fileOf();
  if (!o || o.openAtLogin !== true) { try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; } return; }
  const list = entryOf(o);
  if (!list) throw new Error('not a program to start');
  const text = ['[Desktop Entry]', 'Type=Application', 'Name=4horizon', 'Exec=' + list.map(quoteArg).join(' '), 'Terminal=false', 'X-GNOME-Autostart-enabled=true', KEY + JSON.stringify(list), ''].join('\n');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', text);
  fs.renameSync(f + '.tmp', f);
}

// The entry that is there now, as { path, args }, or null: settings.js writes it again with the program of this copy (an AppImage that was moved or updated)
function current() { const list = readEntry(); return list ? { path: list[0], args: list.slice(1) } : null; }

module.exports = { getLoginItemSettings, setLoginItemSettings, current, fileOf, quoteArg };
