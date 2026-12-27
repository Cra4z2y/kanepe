// Testlerin ortak kısmı: sunucuyu görünmez tarayıcıyla açar, sahte yayın sunucusu kurar.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fork, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.KANEPE_SHOTS;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function until(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(100); }
  assert.fail(`Zaman aşımı: ${what} (son: ${last})`);
}

export async function start(port, { video = false } = {}) {
  const base = `http://127.0.0.1:${port}`, MEDIA = port + 1;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'knp-'));
  if (video) {
  for (const [out, args] of [['a.m3u8', ['-f', 'hls', '-hls_time', '2', '-hls_list_size', '0']], ['b.ts', ['-f', 'mpegts']]]) {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25', '-f', 'lavfi', '-i', 'sine=440',
      '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac', ...args, path.join(tmp, out)]);
    assert.equal(r.status, 0, String(r.stderr));
  }
  }
  const list = `#EXTM3U\n#EXTINF:-1 group-title="Ulusal",Deneme HLS\nhttp://127.0.0.1:${MEDIA}/a.m3u8\n#EXTINF:-1 group-title="Ulusal",Deneme TS\nhttp://127.0.0.1:${MEDIA}/b.ts\n` +
    Array.from({ length: 300 }, (_, i) => `#EXTINF:-1 group-title="Spor",Spor ${i + 1}\nhttp://127.0.0.1:${MEDIA}/yok${i}.m3u8`).join('\n');
  const media = http.createServer((q, s) => {
    if (q.url === '/list.m3u') return s.end(list);
    if (q.url === '/site') return s.writeHead(200, { 'content-type': 'text/html' }).end('<button id=a style="position:absolute;left:50px;top:50px">A</button><button id=b style="position:absolute;left:400px;top:50px">B</button><button id=c onclick="this.dataset.hit=1" style="position:absolute;left:400px;top:400px">C</button><input id=i style="position:absolute;left:50px;top:400px">');
    let data;
    try { data = readFileSync(path.join(tmp, path.basename(q.url))); } catch { return s.writeHead(404).end(); }
    s.writeHead(200, { 'content-type': q.url.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t' }).end(data);
  }).listen(MEDIA);
  const srv = fork(path.join(ROOT, 'server/index.js'), { env: { ...process.env, KANEPE_DATA: path.join(tmp, 'data'), KANEPE_PORT: String(port), KANEPE_HEADLESS: '1' }, stdio: 'inherit' });
  let n = 0, phone;
  const ask = (m) => new Promise((resolve, reject) => {
    if (srv.exitCode !== null) return reject(new Error('sunucu kapandı'));
    const id = ++n;
    const done = (fn, v) => { clearTimeout(t); srv.off('message', on); fn(v); };
    const on = (r) => { if (r.id === id) r.error ? done(reject, new Error(r.error)) : done(resolve, r.value); };
    const t = setTimeout(() => done(reject, new Error('sunucu yanıt vermedi')), 5000);
    srv.on('message', on); srv.send({ ...m, id });
  });
  const app = {
    base, MEDIA, ask,
    js: (code) => ask({ do: 'eval', js: code }),
    shot: async (name) => { if (shots) writeFileSync(path.join(shots, `${name}.png`), Buffer.from(await ask({ do: 'shot' }), 'base64')); },
    pair: (pin) => fetch(`${base}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin, name: 'Test' }) }),
    remote(token) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), r = { state: null, channels: [], errors: [] };
      ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token }));
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'state') r.state = m; if (m.t === 'channels') r.channels = m.list; if (m.t === 'error') r.errors.push(m.msg); };
      ws.onclose = () => { r.closed = true; };
      r.send = (m) => ws.send(JSON.stringify(m)); r.key = (k) => r.send({ t: 'key', k });
      return r;
    },
    async connect() {
      const r = await app.pair((await ask({ do: 'pin' })).pin);
      assert.equal(r.status, 200);
      phone = app.remote((await r.json()).token);
      await until(() => phone.state, 'telefon durumu');
      return phone;
    },
    async stop() {
      if (srv.exitCode === null) {
        if (phone) phone.send({ t: 'exit' }); else srv.kill();
        await Promise.race([new Promise((r) => srv.once('exit', r)), sleep(5000)]);
        if (srv.exitCode === null) srv.kill();
      }
      media.closeAllConnections(); media.close();
      try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* tarayıcı dosyayı tutuyor olabilir */ }
    },
  };
  try { await until(() => app.js("document.getElementById('pin').textContent.length === 7"), 'TV açılışı', 25000); }
  catch (e) { await app.stop(); throw e; }
  return app;
}
