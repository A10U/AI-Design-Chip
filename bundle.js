// Package the local UI and simulator into one file. No runtime dependencies.
const fs = require('node:fs');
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
const page = read('index.html')
  .replace(
    /<link rel="stylesheet" href="style.css"\s*\/?>/,
    () => '<style>\n' + read('style.css') + '\n</style>',
  )
  .replace(/<script src="([\w/-]+\.js)"><\/script>/g, (_, path) => '<script>\n' + read(path) + '\n</script>');
if (page.includes('<script src=') || page.includes('href="style.css"'))
  throw Error('External asset remaining');
fs.writeFileSync('Silica.html', page);
