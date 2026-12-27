const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const buzz = (ms = 12) => navigator.vibrate?.(ms);

let token = localStorage.getItem('token');
let state = null, channels = [], ws, online = false;

// ---------- bağlantı ----------
const send = (m) => {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
  else toast('Bilgisayara bağlı değil');
};
function connect() {
  if (!token) return showPair();
  clearTimeout(retry);
  ws = new WebSocket(`ws://${location.host}/ws`);
  const mine = ws;
  ws.onopen = () => mine.send(JSON.stringify({ t: 'auth', token }));
  ws.onclose = () => {
    if (ws !== mine) return;
    online = false; drawHeader();
    if (token) retry = setTimeout(connect, 1200);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { state = m; online = true; $('pair').hidden = true; $('app').hidden = false; draw(); }
    else if (m.t === 'channels') { channels = m.list; drawChannels(); }
    else if (m.t === 'unauthorized') { token = null; localStorage.removeItem('token'); showPair(); }
    else if (m.t === 'ok') { plBusy(false); $('plname').value = $('plurl').value = ''; toast('Liste eklendi'); }
    else if (m.t === 'error') { plBusy(false); if (state) draw(); toast(m.msg); }
  };
}
let retry;
document.addEventListener('visibilitychange', () => { if (!document.hidden && token && ws?.readyState !== 1) connect(); });

function showPair() { $('app').hidden = true; $('pair').hidden = false; $('pin').focus(); }
$('pair').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('pin').value.replace(/\D/g, '');
  if (pin.length !== 6) { $('pairmsg').textContent = 'PIN 6 haneli olmalı.'; return; }
  try {
    const name = /Android[^;]*; ([^;)]+)/.exec(navigator.userAgent)?.[1] || 'Telefon';
    const r = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin, name }) });
    const d = await r.json();
    if (!r.ok) { $('pairmsg').textContent = d.error; $('pin').select(); return; }
    token = d.token; localStorage.setItem('token', token); $('pin').value = '';
    connect();
  } catch { $('pairmsg').textContent = 'Bilgisayara ulaşılamadı. Aynı ağda olduğunuzdan emin ol.'; }
});

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}

// ---------- çizim ----------
function drawHeader() {
  if (!state) return;
  const app = state.apps.find((a) => a.id === state.current);
  const ch = channels.find((c) => c.id === state.playing);
  $('now').textContent = ch?.name || app?.name || 'Ana ekran';
  $('sub').textContent = !online ? 'Bağlantı koptu, yeniden deneniyor…' : ch ? ch.group : app?.note || '';
  const bg = app?.bg || (ch ? '#54200a' : '#16302f');
  document.body.style.setProperty('--bg', bg);
  document.querySelector('meta[name=theme-color]').content = bg;
  window.KanepeApp?.color(bg); // Android uygulamasında sistem çubukları
}
function draw() {
  drawHeader();
  $('apps').replaceChildren(...state.apps.map((a) => {
    const b = el('button', a.id === state.current ? 'on' : '', a.name);
    b.style.setProperty('--c', a.color); b.style.setProperty('--i', a.ink);
    b.onclick = () => { buzz(); send({ t: 'open', id: a.id }); tab('remote'); };
    return b;
  }));
  $('playlists').replaceChildren(...state.playlists.map((p) => {
    const li = el('li'), info = el('span', '', p.name);
    info.append(el('small', '', p.error ? `Yenilenemedi: ${p.error}` : `${p.count} kanal`));
    const del = el('button', '', 'Kaldır');
    del.onclick = () => { if (confirm(`${p.name} listesi kaldırılsın mı?`)) send({ t: 'playlist.del', id: p.id }); };
    li.append(info, del);
    return li;
  }));
  $('presets').replaceChildren(...state.presets.map((p) => {
    const b = el('button', 'wide', `${p.name} listesini ekle`);
    b.onclick = () => { b.disabled = true; plBusy(true); send({ t: 'playlist.preset', id: p.id }); };
    return b;
  }));
  drawChannels();
}
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/></svg>';
const norm = (s) => s.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '');
function drawChannels() {
  drawHeader();
  if (!state) return;
  $('search').hidden = !channels.length;
  if (!channels.length) {
    $('channels').replaceChildren(el('li', 'more', 'Henüz kanal yok. Aşağıdan hazır listeyi ya da kendi M3U bağlantını ekle.'));
    $('lists').open = true;
    return;
  }
  const q = norm($('search').value.trim());
  const favs = new Set(state.favs);
  let list = q ? channels.filter((c) => norm(`${c.name} ${c.group}`).includes(q)) : channels;
  if (!q && favs.size) list = [...list.filter((c) => favs.has(c.id)), ...list.filter((c) => !favs.has(c.id))];
  const items = list.slice(0, 150).map((c) => {
    const li = el('li'), b = el('button', `ch ${c.id === state.playing ? 'on' : ''}`), text = el('span');
    if (c.logo) {
      const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.onerror = () => img.replaceWith(el('i')); img.src = c.logo; b.append(img);
    } else b.append(el('i'));
    text.append(el('b', '', c.name), el('small', '', c.group));
    b.append(text);
    b.onclick = () => { buzz(); send({ t: 'channel', id: c.id }); };
    const f = el('button', `fav ${favs.has(c.id) ? 'on' : ''}`);
    f.innerHTML = STAR; f.ariaLabel = favs.has(c.id) ? 'Favorilerden çıkar' : 'Favorilere ekle';
    f.onclick = () => { buzz(); send({ t: 'fav', id: c.id }); };
    li.append(b, f);
    return li;
  });
  if (!list.length) items.push(el('li', 'more', 'Aramana uyan kanal yok.'));
  if (list.length > 150) items.push(el('li', 'more', `${list.length - 150} kanal daha var, aramayla daralt.`));
  $('channels').replaceChildren(...items);
}
$('search').oninput = drawChannels;

function tab(name) {
  for (const b of document.querySelectorAll('nav button')) {
    b.classList.toggle('on', b.dataset.tab === name);
    $(`tab-${b.dataset.tab}`).hidden = b.dataset.tab !== name;
  }
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => tab(b.dataset.tab);

// ---------- tuşlar (basılı tutunca tekrarlar) ----------
for (const b of document.querySelectorAll('[data-k]')) {
  let t;
  const fire = () => { send({ t: 'key', k: b.dataset.k }); buzz(); };
  const end = () => { clearTimeout(t); b.classList.remove('held'); };
  b.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    b.classList.add('held'); fire();
    if ('rep' in b.dataset) { const again = () => { fire(); t = setTimeout(again, 130); }; t = setTimeout(again, 420); }
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, end);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  b.addEventListener('click', (e) => { if (e.detail === 0) fire(); }); // klavye / ekran okuyucu
}
// Android uygulamasındaki fiziksel ses tuşları burayı çağırır.
window.kanepeKey = (k) => { if (online) send({ t: 'key', k }); };

// ---------- dokunmatik fare ----------
$('mode').onclick = () => {
  const touch = $('touch').hidden;
  $('touch').hidden = !touch; $('dpad').hidden = touch;
  $('mode').textContent = touch ? 'Yön tuşları' : 'Fare';
};
const pts = new Map();
let acc = { x: 0, y: 0, s: 0 }, moved = 0, downAt = 0, fingers = 0, raf = 0;
function flush() {
  raf = 0;
  const x = Math.trunc(acc.x), y = Math.trunc(acc.y), s = Math.trunc(acc.s);
  if (x || y) { send({ t: 'move', x, y }); acc.x -= x; acc.y -= y; }
  if (s) { send({ t: 'scroll', y: s }); acc.s -= s; }
}
$('touch').addEventListener('pointerdown', (e) => {
  $('touch').setPointerCapture(e.pointerId);
  if (!pts.size) { moved = 0; downAt = Date.now(); fingers = 0; }
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  fingers = Math.max(fingers, pts.size);
});
$('touch').addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p[0], dy = e.clientY - p[1];
  p[0] = e.clientX; p[1] = e.clientY;
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved < 6) return;
  if (pts.size > 1) acc.s += dy * 2.5;
  else if (fingers === 1) {
    const gain = 1.6 + Math.min(3, Math.hypot(dx, dy) / 6);
    acc.x += dx * gain; acc.y += dy * gain;
  }
  raf ||= requestAnimationFrame(flush);
});
const lift = (e) => {
  if (!pts.delete(e.pointerId) || pts.size || e.type === 'pointercancel') return;
  if (moved < 6 && Date.now() - downAt < 350) { send({ t: 'click', b: fingers > 1 ? 'r' : 'l' }); buzz(); }
};
$('touch').addEventListener('pointerup', lift);
$('touch').addEventListener('pointercancel', lift);

// ---------- klavye ----------
$('kbd').onclick = () => { $('typing').hidden = !$('typing').hidden; if (!$('typing').hidden) $('text').focus(); };
$('typing').addEventListener('submit', (e) => {
  e.preventDefault();
  // Doluysa metni yazar; boşken Gönder, Enter'a basar (aramayı başlatmak için).
  if ($('text').value) { send({ t: 'text', v: $('text').value }); $('text').value = ''; }
  else send({ t: 'edit', k: 'ok' });
});
$('bksp').onclick = () => send({ t: 'edit', k: 'backspace' });

// ---------- listeler ----------
function plBusy(on) { $('plbtn').disabled = on; $('plbtn').textContent = on ? 'Liste indiriliyor…' : 'Listeyi ekle'; }
$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!$('plurl').value.trim()) return toast('M3U bağlantısını yapıştır');
  plBusy(true);
  send({ t: 'playlist.add', name: $('plname').value.trim(), url: $('plurl').value.trim() });
});
$('refresh').onclick = () => { send({ t: 'playlist.refresh' }); toast('Listeler yenileniyor'); };
$('exit').onclick = () => { if (confirm('Televizyondaki Kanepe kapansın mı?')) send({ t: 'exit' }); };

connect();
