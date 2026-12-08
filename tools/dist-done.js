// dist-done.js: the last line of "npm run dist" / "npm run dist:linux" (npm runs it by itself after a successful build: the "postdist" scripts), so it is clear the build is over.
// "node tools/dist-done.js" looks for the Windows installer, "node tools/dist-done.js linux" for the Linux AppImage.
const fs = require('fs'), path = require('path');
const v = require('../package.json').version, linux = process.argv[2] === 'linux';
const file = path.join('dist', linux ? '4horizon-' + v + '.AppImage' : '4horizon-Setup-' + v + '.exe'), what = linux ? 'AppImage' : 'installer';
const ok = fs.existsSync(path.join(__dirname, '..', file));
console.log(ok ? '\n\x1b[32mDONE: ' + what + ' ready: ' + file + '\x1b[0m\n' : '\n\x1b[31mThe build ended, but ' + file + ' was not found (see the messages above)\x1b[0m\n');
