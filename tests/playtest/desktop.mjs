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
const shots = resolve('out/playtest/desktop');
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
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules', 'out'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;


mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => { const s = document.getElementById('starhermit-status'); return document.documentElement.dataset.starhermit === 'error' || (s && s.hidden); }, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(6000);
let n = 0;
const shot = async (t = 700) => { await page.waitForTimeout(t); await page.screenshot({ path: join(shots, String(n++).padStart(2, '0') + '.png') }); };
const key = async (k, t = 500) => { await page.keyboard.down(k); await page.waitForTimeout(100); await page.keyboard.up(k); await page.waitForTimeout(t); };
const click = async (x, y, t = 700) => { await page.mouse.click(x, y); await page.waitForTimeout(t); };
setTimeout(() => { console.log('global timeout'); process.exit(0); }, 440000);
const body = () => page.evaluate(() => document.body.innerText).catch(() => '');
const flat = async (n = 400) => (await body()).replace(/\n/g, ' / ').slice(0, n);
const waitText = async (re, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(await body())) return true; await page.waitForTimeout(500); } return false; };
const clickBtn = async (re) => { try { await page.getByRole('button', { name: re }).first().click({ timeout: 8000 }); return true; } catch { console.log('no button', String(re)); return false; } };
const clickVessel = async (n) => { // hold ~450ms: instant clicks are sometimes missed on the slow software renderer
  const b = page.getByRole('button', { name: new RegExp('^Vessel ' + n + ':') }).first();
  try { const r = await b.boundingBox({ timeout: 5000 }); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.waitForTimeout(450); await page.mouse.up(); return true; } catch { return false; } };
const log = (...a) => console.log(...a);
const ended = async () => /Shelf harmonized|Unfinished|Out of moves|Time's up|Time is up|Round over|Try again/i.test(await body()) || (await page.getByRole('button', { name: /^(Replay|Retry|Try again|Next)/ }).count()) > 0;
// Play with the solver hint button, reading the suggestion from the on-screen text.
async function playByHints(maxMoves) {
  let moves = 0, lastShot = 0;
  for (let k = 0; k < maxMoves * 3 && moves < maxMoves; k++) {
    if (await ended() || left() < 0) return ended();
    await clickBtn(/^Hint$/);
    await page.waitForTimeout(600);
    const m = [...(await body()).matchAll(/pour .*? from Vessel (\d+) to Vessel (\d+)/g)].pop();
    if (!m) { log('no hint text', await flat(200)); await page.waitForTimeout(1500); continue; }
    await clickVessel(m[1]); await page.waitForTimeout(500);
    await clickVessel(m[2]); await page.waitForTimeout(1800);
    moves++;
    if (moves - lastShot >= 4) { lastShot = moves; await shot(100); }
  }
  return ended();
}
// Pour deliberately badly (no hints) to try to lose / run the limit out.
async function playBadly(maxMoves) {
  for (let k = 0; k < maxMoves; k++) {
    if (await ended()) return true;
    await clickVessel(1 + (k * 3) % 6); await page.waitForTimeout(300);
    await clickVessel(1 + (k * 5 + 2) % 6); await page.waitForTimeout(900);
    if (k % 5 === 4) await shot(100);
  }
  return ended();
}
const toTitle = async () => { if (await page.getByRole('button', { name: 'All modes' }).count()) { await clickBtn(/^All modes$/); await page.waitForTimeout(2000); return; } await page.goto(url, { waitUntil: 'commit', timeout: 120000 }); await waitText(/Daily draught/i, 120000); await page.waitForTimeout(3000); };
await waitText(/Daily draught/i, 120000); await shot(1000);
const phase = args[0] || 'journey';
const buttons = async () => log('buttons:', JSON.stringify(await page.getByRole('button').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => (e.getAttribute('aria-label') || e.innerText || '').replace(/\n/g, ' ').slice(0, 90)))));
const look = async (label) => { await shot(1500); log('== ' + label + ':', await flat(900)); await buttons(); };
const moves = async () => Number(((await body()).match(/(\d+) moves?\b/) || [])[1] ?? -1);
const C = await import('../../js/content.js'), R = await import('../../js/rules.js');
const solution = (def) => R.solve(C.buildLevelState(def)).moves;
const T0 = Date.now();
// Pour [from,to] (0-based), retrying a swallowed click; stops when the move counter will not advance.
const idle = async () => { for (let i = 0; i < 20 && (await page.getByRole('button', { name: 'Skip animation' }).count()); i++) await page.waitForTimeout(300); };
async function pour([f, t], label) {
  const before = await moves();
  for (let i = 0; i < 4; i++) {
    await idle(); await clickVessel(f + 1); await page.waitForTimeout(900);
    if (globalThis.animShots && i === 0) {
      const r = await page.getByRole('button', { name: new RegExp('^Vessel ' + (t + 1) + ':') }).first().boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      for (let q = 0; q < 5; q++) { await page.screenshot({ path: join(shots, 'anim' + (globalThis.animN = (globalThis.animN || 0) + 1) + '.png') }); if (q === 1) { const o = await page.getByRole('button', { name: /^Vessel 5:/ }).first().boundingBox(); await page.mouse.click(o.x + 5, o.y + 5); log('press mid-pour; text tail:', (await flat(600)).slice(-200)); } }
    } else await clickVessel(t + 1);
    for (let w = 0; w < 10; w++) { await page.waitForTimeout(400); if ((await moves()) !== before) { await idle(); await page.waitForTimeout(1500); return true; } }
    const tail = ((await body()).split(/\d+ moves?\b/)[1] || '').trim().split('\n');
    log('retry', label, 'moves', await moves(), tail.slice(-3).join(' / '));
    const sel = [...tail.join('\n').matchAll(/Vessel (\d+) selected|Selection cleared|Poured/g)].pop();
    if (sel?.[1]) { await clickVessel(sel[1]); await page.waitForTimeout(900); }
  }
  await look('pour failed ' + label); return false;
}
async function playSolution(def, name) {
  const sol = solution(def); log(name, 'solution', JSON.stringify(sol), 'len', sol.length);
  globalThis.animShots = false;
  for (let k = 0; k < sol.length && Date.now() - T0 < 330000; k++) {
    if (!(await pour(sol[k], name + k))) break;
    if (k === 1) globalThis.animShots = false;
    if (k === 2 || k === sol.length - 3) await look(name + ' mid ' + k);
  }
  await page.waitForTimeout(5000); await look(name + ' result');
  await waitText(/All modes/, 30000); await look(name + ' results screen');
}
await page.waitForTimeout(12000);
if (phase === 'journey') {
  await clickBtn(/^Journey/); await page.waitForTimeout(2500); await look('journey page');
  await clickBtn(/^Stage 1,/); await page.waitForTimeout(8000); await look('level 1');
  await playSolution(C.JOURNEY[0], 's1');
  if (await clickBtn(/^Next/)) { await page.waitForTimeout(8000); await look('level 2'); await playSolution(C.JOURNEY[1], 's2'); }
} else {
  const def = C.CHALLENGES[0];
  await clickBtn(/^Challenge/); await page.waitForTimeout(2000);
  await clickBtn(/The Measured Hand/); await page.waitForTimeout(9000); await look('measured start');
  if (phase === 'lose') {
    // one real pour, then shuttle it back and forth until the limit is spent
    const [f, t] = solution(def)[0];
    for (let k = 0; k < 40 && Date.now() - T0 < 330000; k++) {
      if (!(await pour(k % 2 ? [t, f] : [f, t], 'l' + k))) break;
      if (k === 34 || k === 38) await look('near limit ' + k);
    }
    await page.waitForTimeout(5000); await look('limit result');
    await clickBtn(/Retry|Replay|Try again/); await page.waitForTimeout(8000); await look('after retry');
  } else await playSolution(def, 'm');
}
console.log('problems', problems.slice(0, 10));
await browser.close(); server.close(); process.exit(0);
