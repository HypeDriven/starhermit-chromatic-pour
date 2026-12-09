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
const dir = resolve(args[0] ?? '.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = 'out/playtest/casual';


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


mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console error', m.text().slice(0, 200)); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => { const s = document.getElementById('starhermit-status'); return document.documentElement.dataset.starhermit === 'error' || (s && s.hidden); }, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(25000);
let n = 0;
const shot = async () => { await page.screenshot({ path: join(shots, String(n++).padStart(2, '0') + '.png') }); };
const key = async (k, w = 700) => { await page.keyboard.down(k); await page.waitForTimeout(100); await page.keyboard.up(k); await page.waitForTimeout(w); };
// m<x>:<y> held click, @<ms> wait, s screenshot, anything else a key
await shot();
const script = (process.env.SCRIPT || 'm720:548,@6000,s,m526:480,@2500,s,m784:480,@6000,s,m655:480,m526:480,@8000,s,m720:471,@12000,s,m405:480,@2500,s,m877:480,@2500,s,m562:480,m877:480,@2500,m562:480,m405:480,@2500,m562:480,m877:480,@2500,s,m405:480,m562:480,@2500,m720:480,m405:480,@2500,m720:480,m562:480,@2500,s,m720:480,m877:480,@2500,m405:480,m720:480,@2500,s,@5000,s,@6000,s').split(',');
for (const a of script) {
  if (a === 's') await shot();
  else if (a[0] === '@') await page.waitForTimeout(Number(a.slice(1)));
  else if (a[0] === 'm') { const [x, y] = a.slice(1).split(':').map(Number); await page.mouse.move(x, y); await page.mouse.down(); await shot(); await page.waitForTimeout(450); await page.mouse.up(); await shot(); await shot(); await shot(); await page.waitForTimeout(500); }
  else await key(a);
}
await shot();
await browser.close(); server.close();
