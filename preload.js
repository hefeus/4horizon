const { contextBridge, ipcRenderer } = require('electron');

// Lets index.html receive the numbers that main.js sends, and nothing else
contextBridge.exposeInMainWorld('bridge', {
  diagGet: () => ipcRenderer.invoke('diag:get'),
  langGet: () => ipcRenderer.invoke('lang:get'),
  langSet: (l) => ipcRenderer.invoke('lang:set', l),
  notifyGet: () => ipcRenderer.invoke('notify:get'),
  notifySet: (p) => ipcRenderer.invoke('notify:set', p),
  notifyTest: () => ipcRenderer.invoke('notify:test'),
  startupGet: () => ipcRenderer.invoke('startup:get'),
  startupSet: (p) => ipcRenderer.invoke('startup:set', p),
  appQuit: () => ipcRenderer.invoke('app:quit'),
  gpuGet: () => ipcRenderer.invoke('gpu:get'),
  gpuSet: (disable) => ipcRenderer.invoke('gpu:set', disable),
  lightGet: () => ipcRenderer.invoke('light:get'),                        // lang-70: Settings › Light mode
  lightSet: (on) => ipcRenderer.invoke('light:set', on),
  streamerGet: () => ipcRenderer.invoke('streamer:get'),                  // lang-71: Settings › Streamer mode
  streamerSet: (on) => ipcRenderer.invoke('streamer:set', on),
  analyzerToggle: () => ipcRenderer.invoke('analyzer:toggle'),
  rosterGet: (n, q) => ipcRenderer.invoke('roster:get', n, q),          // lang-79: the Leveling tool: one account's Pokémon, its active one, its latest kill's XP
  rosterPredict: (n, p) => ipcRenderer.invoke('roster:predict', n, p),          // lang-82: the Leveling tool's numbers for the hunt and Pokémon of an account (the Diagnostics check)
  navGo: (what, n) => ipcRenderer.invoke('nav:go', what, n),
  navHunt: (n, hunt) => ipcRenderer.invoke('nav:hunt', n, hunt),
  economySet: (on) => ipcRenderer.invoke('economy:set', on),
  updateGet: () => ipcRenderer.invoke('update:get'),          // lang-58: this version, and whether a newer release is out
  updateOpen: () => ipcRenderer.invoke('update:open'),        // ...its page in the browser
  onUpdate: (callback) => ipcRenderer.on('update:changed', () => callback()),
  onScreen: (callback) => ipcRenderer.on('screen', (e, n) => { n = Number(n); if (n >= 1 && n <= 4) callback(n); }),          // lang-78: Ctrl+1..4 (Cmd on a Mac)
  onSound: (callback) => ipcRenderer.on('sound', (e, name) => callback(name === 'shiny' ? 'shiny' : '')),          // lang-78: the main process asks for the shiny sound          // lang-72: GitHub answered: read it again now
  cleanSet: (minis) => ipcRenderer.invoke('clean:set', minis),          // lang-73: which panels are mini screens now (their game's boxes are hidden there)
  navFavs: (n) => ipcRenderer.invoke('nav:favs', n),
  navFavGo: (n, item) => ipcRenderer.invoke('nav:favgo', n, item),
  diagProbe: () => ipcRenderer.invoke('diag:probe-login'),
  diagSelfTest: () => ipcRenderer.invoke('diag:selftest'),
  settingsExport: (windowPart) => ipcRenderer.invoke('settings:export', windowPart),          // lang-67: settings backup
  settingsImport: () => ipcRenderer.invoke('settings:import'),          // lang-67: "Check the game" (looks only)
  diagCopy: (text) => ipcRenderer.invoke('diag:copy', text),
  diagSave: (text) => ipcRenderer.invoke('diag:save', text),
  accountsGet: () => ipcRenderer.invoke('accounts:get'),
  accountsSave: (payload) => ipcRenderer.invoke('accounts:save', payload),
  accountsClearCache: (n) => ipcRenderer.invoke('accounts:clear-cache', n),
  accountsLogin: (which) => ipcRenderer.invoke('accounts:login', which),
  getHistory: () => ipcRenderer.invoke('history:get'),
  exportCsv: (text, name) => ipcRenderer.invoke('history:export', text, name),
  onStats: (callback) => ipcRenderer.on('stats', (event, account, data) => callback(account, data)),
  onBar: (callback) => ipcRenderer.on('bar', (event, what) => callback(what === 'show' ? 'show' : 'toggle'))      // lang-71: Ctrl+B and the tray menu show or hide the top bar
});
