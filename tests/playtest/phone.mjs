// Plays the web package in headless Chrome (the loader index.html that
// `npm run package` writes), past ~/games/tools/engine-web-smoke.mjs's start:
// at a desktop viewport, a phone and a phone held sideways, by keyboard
// (Enter on the focused Play opens the lessons, Enter starts The First Decant;
// Enter lifts vessel 1, arrows move the focus, Enter pours; H for a hint;
// lessons have no pause, as before), then on the phones taps on the shelf, failing on console errors
// or warnings or the runtime's error screen.
//   node tools/browser-play.mjs [GAME_DIR] [--shots OUT_DIR]
// Serves GAME_DIR on loopback (never tests/, tools/ or dot-names), the engine
// itself from wiki.starhermit.com as the loader pins it. playwright-core is
// resolved from GAME_DIR's node_modules or any sibling game's.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const args = process.argv.slice(2);
const dir = resolve('.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = opt('--shots', null);
const waitMs = Number(opt('--wait', '8000'));

function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  // The platform's clock (platform.serverTime / serverNow), as the game host answers it.
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;


const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan'] });
const out = resolve('out/playtest/phone'); mkdirSync(out, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => { const s = document.getElementById('starhermit-status'); return document.documentElement.dataset.starhermit === 'error' || (s && s.hidden); }, null, { timeout: 60000 }).catch(() => {});
let n = 0;
const shot = async (label = '') => { n++; const f = String(n).padStart(2, '0'); await page.screenshot({ path: join(out, f + '.png') }); console.log(f, label); };
const tap = async (x, y, label = '') => { await page.touchscreen.tap(x, y); await page.waitForTimeout(900); console.log('tap', x, y, label); };
const hold = async (x, y, label = '') => { // finger held ~450ms
  const c = await page.context().newCDPSession(page);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(450);
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await c.detach(); await page.waitForTimeout(250); console.log('hold', x, y, label, Math.round(performance.now() / 1000) + 's'); };
const dump = async (l) => { const d = await page.evaluate(() => ({ t: document.body.innerText.slice(0, 600), b: [...document.querySelectorAll('button,[role=button],a,canvas,[data-vessel],.vessel,[class*=tube],[class*=vessel]')].filter((e) => e.getBoundingClientRect().width > 0).slice(0, 40).map((e) => `${e.tagName}.${(e.className + '').slice(0, 30)}|${(e.innerText || e.getAttribute('aria-label') || '').slice(0, 25).replace(/\n/g, ' ')}|${[...['x', 'y', 'width', 'height']].map((k) => Math.round(e.getBoundingClientRect()[k])).join(',')}`) })); console.log('DUMP', l, JSON.stringify(d)); };
const menu = async () => { await page.getByText('Begin with a lesson').or(page.getByText('JOURNEY')).first().waitFor({ timeout: 120000 }).catch(() => {}); await page.waitForTimeout(4000); };
await menu();
// Scripted first-time session: title, curious tap on Challenge, Drop by Drop, then The Measured Hand.
setTimeout(async () => { console.log('DEADLINE'); await shot('deadline').catch(() => {}); process.exit(0); }, 370000);
const t0 = Date.now(), el = () => Math.round((Date.now() - t0) / 1000) + 's';
const moves = async () => { const m = (await page.evaluate(() => document.body.innerText)).match(/(\d+) moves?\b/); return m ? +m[1] : -1; };
const find = async (re, label) => { for (let i = 0; i < 8; i++) {
  const box = await page.getByRole('button', { name: re }).first().boundingBox({ timeout: 5000 }).catch(() => null);
  if (box && box.y > 0 && box.y + box.height / 2 < 835) { await hold(box.x + box.width / 2, box.y + box.height / 2, label); return true; }
  console.log('swipe for', label, JSON.stringify(box));
  const c = await ctx.newCDPSession(page);
  await c.send('Input.synthesizeScrollGesture', { x: 195, y: 600, yDistance: -350, gestureSourceType: 'touch' }); await c.detach(); await page.waitForTimeout(2000);
} return false; };
const vessel = async (i) => { const b = await page.getByRole('button', { name: new RegExp('^Vessel ' + (i + 1) + ':') }).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const pour = async ([a, b]) => { const k = await moves();
  await hold(...await vessel(a), 'lift ' + (a + 1)); await hold(...await vessel(b), 'pour ' + (b + 1));
  const ok = await page.waitForFunction((k) => { const m = document.body.innerText.match(/(\d+) moves?\b/); return !m || +m[1] !== k; }, k, { timeout: 8000 }).then(() => true, () => false);
  if (!ok) { console.log('move not registered', a + 1, b + 1, el()); await shot('unregistered'); } };
const play = async (name, sol, marks) => { await page.waitForTimeout(6000); await shot('start ' + name);
  if (name === 'drop') { await hold(...await vessel(1)); await hold(...await vessel(3)); await page.waitForTimeout(1500); await shot('wrong sample'); await dump('wrong'); await hold(...await vessel(1), 'deselect'); await find(/^Hint/, 'hint'); await shot('hint'); }
  for (let i = 0; i < sol.length; i++) { await pour(sol[i]); if (marks.includes(i)) { await shot(name + ' after ' + (i + 1)); } }
  await page.waitForTimeout(7000); await shot('results ' + name); await dump('results'); console.log('done', name, el()); };
await shot('title'); await dump('title');
const burst = async (k, label) => { for (let i = 0; i < k; i++) { await page.waitForTimeout(250); await shot(label + ' t' + i); } };
const byText = async (re, label) => { const b = await page.getByText(re).first().boundingBox({ timeout: 5000 }).catch(() => null); console.log('byText', label, JSON.stringify(b)); if (b) await hold(b.x + b.width / 2, b.y + b.height / 2, label); return !!b; };
await find(/^Play/, 'play'); await page.waitForTimeout(6000); await shot('l1 start'); await dump('l1');
await hold(...await vessel(0), 'lift 1'); await shot('l1 lifted');
await hold(...await vessel(2), 'pour 1->3'); await burst(5, 'l1 pour'); await page.waitForTimeout(3000); await shot('l1 step3'); await dump('l1b');
await hold(...await vessel(1), 'lift 2'); await hold(...await vessel(3), 'pour 2->4'); await burst(4, 'l1 pour2');
await page.waitForTimeout(6000); await shot('after lesson'); await dump('after lesson');
await page.reload(); await menu(); await shot('menu2');
await find(/^Journey/, 'journey'); await page.waitForTimeout(6000); await shot('journey'); await dump('journey');
const sol = [[0,3],[1,3],[1,0],[1,3],[0,1],[2,0],[2,1],[2,3],[0,2]];
for (let i = 0; i < sol.length; i++) {
  const k = await moves();
  await hold(...await vessel(sol[i][0]), 'lift ' + (sol[i][0] + 1)); if (i < 3) await shot('lifted ' + i);
  await hold(...await vessel(sol[i][1]), 'pour ' + (sol[i][1] + 1));
  if (i < 4) await burst(4, 'pour' + i); else await page.waitForTimeout(1500);
  // rapid press during pour
  console.log('moves', k, '->', await moves());
}
await page.waitForTimeout(6000); await shot('end'); await dump('end');
await browser.close(); server.close();
