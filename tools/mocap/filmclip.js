// node filmclip.js clip.json out.png [n] — render a baked clip on the game's player model as a filmstrip
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
(async () => {
  const [clipF, out, nArg] = process.argv.slice(2);
  const n = +(nArg || 8);
  const br = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await br.newPage({ viewport: { width: 220 * n, height: 330 } });
  pg.on('pageerror', (e) => console.log('pageerror', e.message));
  await pg.route('http://bake.local/**', (route) => {
    const p = path.join(REPO, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, body: fs.readFileSync(p), contentType: p.endsWith('.glb') ? 'model/gltf-binary' : p.endsWith('.html') ? 'text/html' : 'text/javascript' });
  });
  await pg.goto('http://bake.local/tools/mocap/bake.html');
  await pg.evaluate(() => { document.body.style.margin = 0; });
  const clip = JSON.parse(fs.readFileSync(clipF, 'utf8'));
  await pg.addScriptTag({ type: 'module', content: fs.readFileSync(path.join(__dirname, 'film_module.js'), 'utf8') });
  await pg.waitForFunction(() => window.film);
  await pg.evaluate(([c, n]) => window.film(c, n), [clip, n]);
  await pg.screenshot({ path: out });
  await br.close();
  console.log('saved', out);
})();
