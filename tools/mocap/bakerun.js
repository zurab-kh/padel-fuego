// node bakerun.js lm.json name out.json — retarget landmarks onto the game's player skeleton and save the clip.
// The repo's files are served to the page through Playwright routing (no extra server).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary', '.json': 'application/json' };
(async () => {
  const [lmF, name, out] = process.argv.slice(2);
  const br = await chromium.launch();
  const pg = await br.newPage();
  pg.on('pageerror', (e) => console.log('pageerror', e.message));
  await pg.route('http://bake.local/**', (route) => {
    const p = path.join(REPO, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!p.startsWith(REPO) || !fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, body: fs.readFileSync(p), contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await pg.goto('http://bake.local/tools/mocap/bake.html');
  await pg.waitForFunction(() => window.bakeReady, null, { timeout: 60000 });
  const lm = JSON.parse(fs.readFileSync(lmF, 'utf8'));
  const clip = await pg.evaluate(([lm, name]) => window.bake(lm, name, '/public/assets/models/player1.glb'), [lm, name]);
  fs.writeFileSync(out, JSON.stringify(clip));
  console.log(name, 'duration', clip.duration.toFixed(2), 'contact', clip.userData.contact, 'tracks', clip.tracks.length, 'peak wrist m/s', clip.userData.peakWristSpeed);
  await br.close();
})();
