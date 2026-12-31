// Package the local UI and simulator into one file. No runtime dependencies.
const fs = require('node:fs');
const App = require('./meta/app');
const read = (f) => fs.readFileSync(f, 'utf8');
const page = read('index.html')
  .replace(
    /<link rel="stylesheet" href="style.css"\s*\/?>/,
    () => '<style>\n' + read('style.css') + '\n</style>',
  )
  .replace(/<script src="([\w/-]+\.js)"><\/script>/g, (_, path) => '<script>\n' + read(path) + '\n</script>');
if (page.includes('<script src=') || page.includes('href="style.css"'))
  throw Error('External asset remaining');
fs.writeFileSync('Silica.html', page);
// Ready-made apps keep their models but follow changes to the code around them.
for (const file of fs.readdirSync('apps').filter((f) => f.endsWith('.html'))) {
  const [, model] = read('apps/' + file).match(/^const model = (.*);$/m);
  fs.writeFileSync('apps/' + file, App.page(JSON.parse(model)));
}
