// fetch-item-icons.mjs (lang-79): the pictures of the items that drop in the hunts (the Leveling tool's item filter), saved as item-icons/<item id>.png,
// and the 18 type icons, type-icons/<type>.png.
// Run by hand when the game data is updated (after build-hunts.mjs), from the project folder:   node tools/fetch-item-icons.mjs
// It is the BUILD that downloads them, once: the app itself never asks the game for a picture (it shows the files of item-icons/, which ship with it).
// The address of a picture is in the game's own item data: its "art" (/toys/387.png, /ui/items/shiny-stone.png) or its sprite number (/items/11229.png).
// A file that is already there is kept (the hand-made ones too); it waits a little between two downloads, so the game's site is not hammered.
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { loadGame } from './game-exports.mjs';

const SITE = 'https://pokehorizonidle.com';
const WAIT_MS = 120;
const g = await loadGame();
const byId = {}; for (const it of g.items) byId[it.id] = it;
const wanted = new Set();
for (const h of g.hunts) if (!h.fishing) for (const id of h.species) for (const d of g.drops(id)) if (d.chance > 0 && (byId[d.item] || {}).kind !== 'toy') wanted.add(d.item);          // (no toys: they are not in the list)
mkdirSync('item-icons', { recursive: true });
let saved = 0, kept = 0, failed = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (const id of [...wanted].sort()) {
  const file = 'item-icons/' + id + '.png';
  if (existsSync(file)) { kept++; continue; }
  const it = byId[id] || {};
  const path = typeof it.art === 'string' && it.art.startsWith('/') ? it.art : (Number.isInteger(it.sprite) ? '/items/' + it.sprite + '.png' : null);
  if (!path) { failed.push(id + ' (no picture in the data)'); continue; }
  try {
    const r = await fetch(SITE + path);
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/png/.test(type)) { failed.push(id + ' (' + r.status + ' ' + type + ')'); continue; }
    writeFileSync(file, Buffer.from(await r.arrayBuffer())); saved++;
  } catch (e) { failed.push(id + ' (' + e.message + ')'); }
  await sleep(WAIT_MS);
}
// lang-79: the 18 type icons (the Leveling tool's tipo do dia and the Pokémon card): type-icons/<type>.png, from the game's /types/<type>.png
const TYPES = ['normal', 'fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
mkdirSync('type-icons', { recursive: true });
for (const ty of TYPES) {
  const file = 'type-icons/' + ty + '.png';
  if (existsSync(file)) { kept++; continue; }
  try { const r = await fetch(SITE + '/types/' + ty + '.png'); const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/png/.test(type)) failed.push('type ' + ty + ' (' + r.status + ')'); else { writeFileSync(file, Buffer.from(await r.arrayBuffer())); saved++; } } catch (e) { failed.push('type ' + ty + ' (' + e.message + ')'); }
  await sleep(WAIT_MS);
}
console.log('item and type icons: ' + wanted.size + ' items that drop + ' + TYPES.length + ' types · ' + saved + ' downloaded · ' + kept + ' already there · ' + failed.length + ' failed' + (failed.length ? ': ' + failed.slice(0, 12).join(', ') : ''));
