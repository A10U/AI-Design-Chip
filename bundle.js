// Package the local UI and simulator into one file. No runtime dependencies.
const fs = require('node:fs');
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
