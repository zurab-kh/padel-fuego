// node posefixrun.js in.json out.json lean headLo headHi [roll] [mid] — run posefix.js (posture pass) on a baked clip
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '../..');
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary', '.json': 'application/json' };
(async () => {
  const [inF, outF, lean, lo, hi, roll, mid] = process.argv.slice(2);
  const br = await chromium.launch();
  const pg = await br.newPage();
  pg.on('pageerror', (e) => console.log('pageerror', e.message));
  await pg.route('http://bake.local/**', (route) => {
    const p = path.join(REPO, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!p.startsWith(REPO) || !fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, body: fs.readFileSync(p), contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await pg.goto('http://bake.local/tools/mocap/bake.html');
  await pg.addScriptTag({ type: 'module', url: 'http://bake.local/tools/mocap/posefix.js' });
  await pg.waitForFunction(() => window.posefixReady, null, { timeout: 60000 });
  const clip = JSON.parse(fs.readFileSync(inF, 'utf8'));
  const r = await pg.evaluate(([c, o]) => window.posefix(c, o), [clip, { lean: +lean, lo: +lo, hi: +hi, roll: +(roll || 15), mid: mid === undefined ? NaN : +mid }]);
  fs.writeFileSync(outF, JSON.stringify(r.clip));
  const f = (x) => x.toFixed(0);
  console.log(path.basename(inF), 'chest lean max', f(r.stat.lean0), '→', f(r.stat.lean1), '| head pitch', r.stat.pitch0.map(f).join('..'), '→', r.stat.pitch1.map(f).join('..'), '| head roll max', f(r.stat.roll0 || 0));
  await br.close();
})();
