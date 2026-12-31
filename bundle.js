// Package the local UI and simulator into one file. No runtime dependencies.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const App = require('./meta/app');
const read = (f) => fs.readFileSync(f, 'utf8');
// Ready-made apps keep their models but follow changes to the code around them. The main
// page opens the same models from its menu.
const models = fs
  .readdirSync('apps')
  .filter((f) => f.endsWith('.html'))
  .sort()
  .map((file) => {
    const [, model] = read('apps/' + file).match(/^const model = (.*);$/m);
    fs.writeFileSync('apps/' + file, App.page(JSON.parse(model)));
    return file.replace('.html', '') + ': ' + model + ',\n';
  });
fs.writeFileSync(
  'apps/models.js',
  '// Copied from the pages in this folder by bundle.js.\nglobalThis.SilicaReady = {\n' +
    models.join('') +
    '};\n',
);
// Browsers may keep each file for ten minutes. Addresses that change with the content stop
// a refreshed page from running with older code.
const version = (path) => createHash('sha256').update(read(path)).digest('hex').slice(0, 8);
const index = read('index.html').replace(
  /((?:src|href)="([\w/-]+\.(?:js|css)))(?:\?v=\w+)?"/g,
  (_, start, path) => start + '?v=' + version(path) + '"',
);
fs.writeFileSync('index.html', index);
const page = index
  .replace(
    /<link rel="stylesheet" href="style.css\?v=\w+"\s*\/?>/,
    () => '<style>\n' + read('style.css') + '\n</style>',
  )
  .replace(
    /<script src="([\w/-]+\.js)\?v=\w+"><\/script>/g,
    (_, path) => '<script>\n' + read(path) + '\n</script>',
  );
if (page.includes('<script src=') || page.includes('href="style.css'))
  throw Error('External asset remaining');
fs.writeFileSync('Silica.html', page);
