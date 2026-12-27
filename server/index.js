import http from 'node:http';
import dgram from 'node:dgram';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { accept } from './ws.js';
import { fetchPlaylist } from './m3u.js';
import { PRESETS } from './presets.js';
import { Browser } from './browser.js';
import { activateScript, navScript } from './sitenav.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.KANEPE_DATA || path.join(os.homedir(), '.kanepe');
const PORT = Number(process.env.KANEPE_PORT) || 8765;
const DISCOVERY_PORT = 8766;
const HEADLESS = process.env.KANEPE_HEADLESS === '1';
const APPS = JSON.parse(readFileSync(path.join(ROOT, 'apps.json'), 'utf8'));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const isHttp = (u) => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };

// ---------- kalıcı veriler ----------
mkdirSync(DATA, { recursive: true });
const readJson = (f, def) => { try { return JSON.parse(readFileSync(path.join(DATA, f), 'utf8')); } catch { return def; } };
const writeJson = (f, v) => {
  const p = path.join(DATA, f);
  writeFileSync(p + '.tmp', JSON.stringify(v));
  renameSync(p + '.tmp', p);
};
const db = { remotes: [], playlists: [], favs: [], recent: [], ...readJson('kanepe.json', {}) };
let channels = readJson('channels.json', []);
let byId = new Map(channels.map((c) => [c.id, c]));
const save = () => writeJson('kanepe.json', db);
function setChannels(list) {
  channels = list;
  byId = new Map(list.map((c) => [c.id, c]));
  writeJson('channels.json', list);
  for (const c of clients) if (c.role) sendChannels(c);
}

// ---------- eşleşme ----------
const tvToken = randomBytes(24).toString('hex');
let pin, pinFails = 0, lockedUntil = 0;
const newPin = () => { pin = String(randomInt(0, 1e6)).padStart(6, '0'); pinFails = 0; };
newPin();

function pair(given, name) {
  if (Date.now() < lockedUntil) return { status: 429, error: 'Çok fazla deneme oldu, yarım dakika bekle' };
  if (String(given) !== pin) {
    if (++pinFails >= 5) { newPin(); lockedUntil = Date.now() + 30000; pushState(); }
    return { status: 403, error: 'PIN yanlış, televizyondaki 6 haneye bak' };
  }
  const token = randomBytes(24).toString('hex');
  db.remotes.push({ hash: sha(token), name: String(name || 'Telefon').slice(0, 40), at: Date.now() });
  save();
  newPin();
  pushState();
  return { status: 200, token };
}

// ---------- ağ adresi ----------
function lanAddress() {
  const rank = (name, ip) => {
    if (/tailscale|vethernet|virtual|vmware|wsl|docker|zerotier|hamachi/i.test(name) || ip.startsWith('169.254.')) return 9;
    return ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 5;
  };
  return Object.entries(os.networkInterfaces())
    .flatMap(([n, l]) => l.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => [rank(n, a.address), a.address]))
    .sort((a, b) => a[0] - b[0])[0]?.[1] || '127.0.0.1';
}

// ---------- istemciler ----------
const clients = new Set();
let current = 'home';
let playing = null;

function sendState(c) {
  const s = {
    t: 'state', current, playing, apps: APPS.map(({ ua, nav, url, ...a }) => a),
    favs: db.favs, recent: db.recent,
    playlists: db.playlists.map(({ id, name, count, error }) => ({ id, name, count, error })),
    presets: Object.entries(PRESETS).filter(([id]) => !db.playlists.some((p) => p.preset === id)).map(([id, p]) => ({ id, name: p.name })),
    remotes: [...clients].filter((x) => x.role === 'remote').length,
  };
  if (c.role === 'tv') Object.assign(s, { pin, address: `${lanAddress()}:${PORT}`, paired: db.remotes.length });
  c.conn.send(s);
}
function pushState() { for (const c of clients) if (c.role) sendState(c); }
// Yayın adresleri abonelik bilgisi taşıyabilir, telefona gönderilmez.
function sendChannels(c) {
  c.conn.send({ t: 'channels', list: c.role === 'tv' ? channels : channels.map(({ url, ...r }) => r) });
}
const toTv = (m) => { for (const c of clients) if (c.role === 'tv') c.conn.send(m); };

// ---------- fare / medya tuşları ----------
let input;
if (process.platform === 'win32') {
  input = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'server/input.ps1')],
    { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  input.on('error', () => { input = null; });
  input.on('exit', () => { input = null; });
  input.stdin.on('error', () => {});
}
const os_ = (line) => input?.stdin.write(line + '\n');
const VK = { volup: 0xaf, voldown: 0xae, mute: 0xad, play: 0xb3, next: 0xb0, prev: 0xb1 };
const clampInt = (v, m) => Math.max(-m, Math.min(m, Math.round(Number(v) || 0)));

// ---------- komutlar ----------
const browser = new Browser();
const tvUrl = `http://127.0.0.1:${PORT}/tv/#${tvToken}`;
let pendingChannel = null;

async function goHome() {
  current = 'home'; playing = null;
  await browser.goto(tvUrl);
  pushState();
}
async function openApp(id) {
  const app = APPS.find((a) => a.id === id);
  if (!app) return;
  current = id; playing = null;
  pushState();
  try { await browser.goto(app.url, app.ua); }
  catch (e) { await goHome(); throw new Error(`${app.name} açılamadı (${e.message})`); }
}
async function playChannel(id) {
  if (!byId.has(id)) return;
  if (current === 'home') toTv({ t: 'play', id });
  else { pendingChannel = id; await goHome(); }
}

async function pressKey(k) {
  if (VK[k]) return os_(`k ${VK[k]}`);
  if (k === 'home') return current === 'home' ? toTv({ t: 'home' }) : goHome();
  if (!['up', 'down', 'left', 'right', 'ok', 'back', 'full'].includes(k)) return;
  const app = APPS.find((a) => a.id === current);
  if (!app || app.nav === 'keys' || k === 'full') return browser.key(k);
  if (k === 'back') {
    if (await browser.eval('!!document.fullscreenElement')) return browser.eval('document.exitFullscreen()');
    if (!await browser.back()) await goHome();
    return;
  }
  const r = await browser.eval(k === 'ok' ? activateScript : navScript(k));
  if (r === 'key') await browser.key(k);
}

async function loadPlaylist(p) {
  const list = await fetchPlaylist(p), pick = PRESETS[p.preset]?.pick;
  return (pick ? pick(list) : list).map((c) => ({ ...c, pl: p.id }));
}
async function addPlaylist({ name, url, preset }) {
  if (!isHttp(url)) throw new Error('Bağlantı http:// ya da https:// ile başlamalı');
  const p = { id: randomBytes(4).toString('hex'), name: String(name || new URL(url).hostname).slice(0, 60), url, preset };
  const list = await loadPlaylist(p);
  p.count = list.length;
  db.playlists.push(p);
  save();
  setChannels([...channels, ...list]);
  pushState();
}
async function refreshPlaylists() {
  for (const p of [...db.playlists]) {
    try {
      const list = await loadPlaylist(p);
      if (!db.playlists.includes(p)) continue;
      p.count = list.length; delete p.error;
      setChannels([...channels.filter((c) => c.pl !== p.id), ...list]);
    } catch (e) { p.error = e.message; } // eski kanallar kalır
  }
  save(); pushState();
}

const remoteCommands = {
  key: (m) => pressKey(m.k),
  move: (m) => os_(`m ${clampInt(m.x, 500)} ${clampInt(m.y, 500)}`),
  scroll: (m) => os_(`w ${clampInt(m.y, 1200)}`),
  click: (m) => { const b = m.b === 'r' ? 'r' : 'l'; os_(`d ${b}`); os_(`u ${b}`); },
  text: (m) => browser.text(String(m.v).slice(0, 2000)),
  edit: (m) => (['backspace', 'ok', 'tab'].includes(m.k) ? browser.key(m.k) : null),
  open: (m) => openApp(m.id),
  channel: (m) => playChannel(m.id),
  fav: (m) => {
    if (!byId.has(m.id)) return;
    db.favs = db.favs.includes(m.id) ? db.favs.filter((x) => x !== m.id) : [...db.favs, m.id];
    save(); pushState();
  },
  'playlist.add': async (m, c) => { await addPlaylist({ name: m.name, url: m.url }); c.conn.send({ t: 'ok', what: 'playlist' }); },
  'playlist.preset': async (m, c) => {
    if (!Object.hasOwn(PRESETS, m.id) || db.playlists.some((p) => p.preset === m.id)) return;
    const { name, url } = PRESETS[m.id];
    await addPlaylist({ name, url, preset: m.id });
    c.conn.send({ t: 'ok', what: 'playlist' });
  },
  'playlist.del': (m) => {
    db.playlists = db.playlists.filter((p) => p.id !== m.id);
    setChannels(channels.filter((c) => c.pl !== m.id));
    db.favs = db.favs.filter((id) => byId.has(id));
    db.recent = db.recent.filter((id) => byId.has(id));
    save(); pushState();
  },
  'playlist.refresh': () => refreshPlaylists(),
  exit: () => shutdown(),
};
const tvCommands = {
  open: remoteCommands.open,
  fav: remoteCommands.fav,
  exit: remoteCommands.exit,
  playing: (m) => {
    playing = byId.has(m.id) ? m.id : null;
    if (playing) { db.recent = [playing, ...db.recent.filter((x) => x !== playing)].slice(0, 12); save(); }
    pushState();
  },
  'remotes.clear': () => {
    db.remotes = []; save(); newPin();
    for (const c of clients) if (c.role === 'remote') c.conn.close();
    pushState();
  },
};

// Tuşlar sırayla işlensin; fare hareketleri beklemesin.
let queue = Promise.resolve();
async function run(client, m) {
  const table = client.role === 'tv' ? tvCommands : remoteCommands;
  const fn = Object.hasOwn(table, m.t) ? table[m.t] : null;
  if (!fn) return;
  try { await fn(m, client); }
  catch (e) {
    const msg = e.name === 'TimeoutError' ? 'Sunucu yanıt vermedi' : e.message === 'fetch failed' ? 'Adrese ulaşılamadı' : e.message;
    client.conn.send({ t: 'error', msg });
  }
}
const QUEUED = new Set(['key', 'text', 'edit', 'open', 'channel']);

function onMessage(client, m) {
  if (!client.role) {
    if (m.t !== 'auth' || typeof m.token !== 'string') return client.conn.close();
    if (m.token === tvToken) client.role = 'tv';
    else if (db.remotes.some((r) => r.hash === sha(m.token))) client.role = 'remote';
    else { client.conn.send({ t: 'unauthorized' }); return client.conn.close(); }
    pushState();
    sendChannels(client);
    if (client.role === 'tv' && pendingChannel) { client.conn.send({ t: 'play', id: pendingChannel }); pendingChannel = null; }
    return;
  }
  if (QUEUED.has(m.t)) queue = queue.then(() => run(client, m));
  else run(client, m);
}

// ---------- IPTV: tarayıcının açamadığı yayınları ffmpeg ile çevir ----------
function streamChannel(id, req, res) {
  const ch = byId.get(id);
  if (!ch) return res.writeHead(404).end();
  const ff = spawn(process.env.KANEPE_FFMPEG || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-protocol_whitelist', 'http,https,tcp,tls,crypto', '-user_agent', 'VLC/3.0.20 LibVLC/3.0.20',
    '-i', ch.url, '-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'copy', '-c:a', 'aac', '-ac', '2',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  ff.on('error', () => { if (!res.headersSent) res.writeHead(501); res.end(); });
  ff.stdout.once('data', (first) => {
    res.writeHead(200, { 'content-type': 'video/mp4', 'cache-control': 'no-store' });
    res.write(first);
    ff.stdout.pipe(res);
  });
  ff.on('exit', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  res.on('close', () => ff.kill());
}

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/api/pair') {
    // JSON şartı, rastgele sitelerin bu adrese sessizce istek atmasını engeller.
    if (!String(req.headers['content-type']).startsWith('application/json')) return json(res, 415, { error: 'JSON bekleniyor' });
    let body = '';
    for await (const c of req) { body += c; if (body.length > 2000) return req.destroy(); }
    let data; try { data = JSON.parse(body); } catch { return json(res, 400, { error: 'Bozuk istek' }); }
    const { status, ...rest } = pair(data?.pin, data?.name);
    return json(res, status, rest);
  }
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (url.pathname.startsWith('/api/stream/')) {
    if (!isLocal(req) || url.searchParams.get('k') !== tvToken) return res.writeHead(403).end();
    return streamChannel(url.pathname.slice(12), req, res);
  }
  if (url.pathname === '/') return res.writeHead(302, { location: '/remote/' }).end();
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return res.writeHead(400).end(); }
  if (p.endsWith('/')) p += 'index.html';
  const base = path.join(ROOT, 'web');
  const file = path.join(base, p);
  if (!file.startsWith(base + path.sep)) return res.writeHead(403).end();
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    }).end(data);
  } catch { res.writeHead(404).end('Bulunamadı'); }
});
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws') return socket.destroy();
  const client = { role: null };
  client.conn = accept(req, socket, head, {
    onMessage: (_, m) => onMessage(client, m),
    onClose: () => { clients.delete(client); if (client.role) pushState(); },
  });
  if (client.conn) clients.add(client);
});

// ---------- telefonun PC'yi bulması ----------
const discovery = dgram.createSocket({ type: 'udp4', reuseAddr: true });
discovery.on('message', (msg, from) => {
  if (msg.toString() !== 'KANEPE?') return;
  discovery.send(JSON.stringify({ kanepe: 1, name: os.hostname(), port: PORT }), from.port, from.address);
});
discovery.on('error', (e) => { console.warn('Otomatik bulma kapalı:', e.message); discovery.close(); });

// ---------- başlat / kapat ----------
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
  input?.kill();
  process.exit(0);
}
process.on('SIGINT', shutdown);
browser.on('exit', (e) => { if (e) console.error(e.message); closing = true; input?.kill(); process.exit(e ? 1 : 0); });
browser.on('navigated', (u) => {
  if (!u.startsWith(`http://127.0.0.1:${PORT}/tv/`) || current === 'home') return;
  current = 'home'; pushState();
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Kanepe zaten açık (port ${PORT} dolu).` : e.message);
  input?.kill(); process.exit(1);
});
server.listen(PORT, '0.0.0.0', async () => {
  discovery.bind(DISCOVERY_PORT);
  console.log(`Kanepe açık. Telefondan: http://${lanAddress()}:${PORT}`);
  try { await browser.launch(tvUrl, { profile: path.join(DATA, 'browser'), headless: HEADLESS }); }
  catch (e) { console.error(e.message); input?.kill(); process.exit(1); }
  if (db.playlists.length) refreshPlaylists();
});

// Testler ekran görüntüsü ve sayfa durumu için kullanır.
if (process.send) {
  process.on('message', async (m) => {
    try {
      const value = m.do === 'shot' ? (await browser.screenshot()).toString('base64') : m.do === 'eval' ? await browser.eval(m.js) : { pin };
      process.send({ id: m.id, value });
    } catch (e) { process.send({ id: m.id, error: e.message }); }
  });
}
