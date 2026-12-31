import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const VERIFY_ONLY = process.argv.includes('--verify-only');
const START_PORT = (() => {
  const f = process.argv.find((a) => a.startsWith('--port='));
  return f ? (parseInt(f.slice(7), 10) || 5183) : 5183;
})();
const END_PORT = START_PORT + 12;

function die(msg) {
  console.error(`\n[HATA] ${msg}\n`);
  process.exit(1);
}

// 1. Projenin gerçekten karantina-03 olduğunu doğrula
const pkgPath = join(ROOT, 'package.json');
if (!existsSync(pkgPath)) die('package.json bulunamadı.');
let pkg;
try {
  pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
} catch {
  die('package.json okunamadı.');
}
if (pkg.name !== 'karantina-03') {
  die(`Beklenen proje "karantina-03", ancak bulunan "${pkg.name ?? 'bilinmiyor'}".`);
}

const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(viteBin)) {
  die('node_modules eksik! Lütfen bu klasörde "npm install" çalıştırın.');
}

function fetchHtml(port, timeoutMs = 1200) {
  return new Promise((resolveReq) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 16384) body += c; });
      res.on('end', () => resolveReq({ ok: res.statusCode === 200, body }));
    });
    req.on('timeout', () => { req.destroy(); resolveReq({ ok: false, body: '' }); });
    req.on('error', () => resolveReq({ ok: false, body: '' }));
  });
}

function isPortFree(port) {
  return new Promise((resolvePort) => {
    const srv = net.createServer();
    srv.once('error', () => resolvePort(false));
    srv.once('listening', () => { srv.close(() => resolvePort(true)); });
    srv.listen(port, '127.0.0.1');
  });
}

function isProjectHtml(html) {
  return html.includes('karantina-03') || html.includes('SEKTÖR-7') || html.includes('SEKTOR-7');
}

function findChrome() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  return candidates.find((p) => p && existsSync(p)) || null;
}

function openBrowser(url) {
  const chrome = findChrome();
  if (chrome) {
    const child = spawn(chrome, ['--new-window', url], { detached: true, stdio: 'ignore' });
    child.unref();
    return 'chrome';
  }
  const child = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
  child.unref();
  return 'default';
}

async function waitForServer(port, maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const r = await fetchHtml(port, 800);
    if (r.ok && isProjectHtml(r.body)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// 2. Portları tara: Bu projeye ait çalışan sunucu varsa yeniden kullan; başka proje varsa dokunmadan boş port seç
let targetPort = 0;
let reused = false;

for (let p = START_PORT; p <= END_PORT; p++) {
  const free = await isPortFree(p);
  if (!free) {
    const res = await fetchHtml(p);
    if (res.ok && isProjectHtml(res.body)) {
      targetPort = p;
      reused = true;
      break;
    }
    // Başka proje/servis kullanıyor — kapatmadan bir sonraki porta geç
    continue;
  }
  if (!targetPort) targetPort = p;
}

if (!targetPort) {
  die(`${START_PORT}-${END_PORT} arası tüm portlar dolu.`);
}

const url = `http://127.0.0.1:${targetPort}/?playtest=1`;

if (reused) {
  if (VERIFY_ONLY) {
    console.log(JSON.stringify({ ok: true, reused: true, port: targetPort, url, root: ROOT }));
    process.exit(0);
  }
  console.log(`Mevcut karantina-03 sunucusu doğrulandı: http://127.0.0.1:${targetPort}/`);
  console.log(`Tarayıcı açılıyor: ${url}`);
  openBrowser(url);
  process.exit(0);
}

console.log(`karantina-03 test sunucusu başlatılıyor (port ${targetPort})...`);
const vite = spawn(
  process.execPath,
  [viteBin, '--host', '127.0.0.1', '--port', String(targetPort), '--strictPort'],
  { cwd: ROOT, stdio: VERIFY_ONLY ? 'pipe' : 'inherit' },
);

const ready = await waitForServer(targetPort, 15000);
if (!ready) {
  try { vite.kill(); } catch { /* ignore */ }
  die(`Vite sunucusu port ${targetPort} üzerinde zamanında hazır olmadı.`);
}

if (VERIFY_ONLY) {
  console.log(JSON.stringify({ ok: true, reused: false, port: targetPort, url, root: ROOT }));
  try { vite.kill(); } catch { /* ignore */ }
  process.exit(0);
}

console.log(`\nSunucu hazır: ${url}`);
console.log('Test bitince bu pencereyi kapatarak sunucuyu durdurabilirsiniz.\n');
openBrowser(url);

vite.on('exit', (code) => {
  process.exit(code ?? 0);
});
