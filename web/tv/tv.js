const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

let state = null, channels = [], byId = new Map();
let view = 'home';
let ws;

// ---------- bağlantı ----------
const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => send({ t: 'auth', token });
  ws.onclose = () => setTimeout(connect, 1000);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') {
      const first = !state;
      state = m;
      if (first && !m.paired) show('pair');
      else if (view === 'pair' && m.paired && pairedBefore === 0) show('home');
      pairedBefore = m.paired;
      drawHome(); drawPair();
      if (view === 'live') drawGuide();
    } else if (m.t === 'channels') {
      channels = m.list; byId = new Map(channels.map((c) => [c.id, c]));
      buildGroups(); drawHome();
      if (view === 'live') drawGuide();
    } else if (m.t === 'play') play(m.id);
    else if (m.t === 'home') { stop(); show('home'); }
    else if (m.t === 'error') toast(m.msg);
  };
}
let pairedBefore = null;

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 5000);
}

function show(v) {
  view = v;
  for (const id of ['home', 'pair', 'live']) $(id).hidden = id !== v;
  document.body.classList.toggle('live', v === 'live');
  document.body.style.setProperty('--bg', v === 'home' ? focusedTile()?.bg || '#16302f' : '#16302f');
}

// ---------- ana ekran ----------
let rows = [], ry = 0, rx = [0, 0];
const focusedTile = () => rows[ry]?.items[rx[ry]];

function drawHome() {
  if (!state) return;
  const tiles = [
    { name: 'Canlı TV', note: channels.length ? `${channels.length.toLocaleString('tr')} kanal` : 'Telefondan M3U listesi ekleyince kanallar burada', color: '#ff7a45', ink: '#210b02', bg: '#54200a', go: openGuide },
    ...state.apps.map((a) => ({ ...a, go: () => { $('note').textContent = 'Açılıyor…'; send({ t: 'open', id: a.id }); } })),
    { name: 'Kumanda', note: 'Telefon bağla ya da bağlı telefonları unut', color: '#2c5553', ink: '#fff', bg: '#16302f', go: () => show('pair') },
    { name: 'Kapat', note: 'Kanepe kapanır, masaüstüne dönersin', color: '#3a3d42', ink: '#fff', bg: '#1d1f22', go: () => send({ t: 'exit' }) },
  ];
  rows = [{ items: tiles }];
  const ids = [...new Set([...state.favs, ...state.recent])].filter((id) => byId.has(id)).slice(0, 14);
  if (ids.length) {
    rows.push({ title: 'Kanalların', items: ids.map((id) => {
      const c = byId.get(id);
      return { name: c.name, note: c.group, logo: c.logo, ch: true, bg: '#54200a', go: () => play(id) };
    }) });
  }
  ry = Math.min(ry, rows.length - 1);
  rows.forEach((r, i) => { rx[i] = Math.min(rx[i] || 0, r.items.length - 1); });

  $('rows').replaceChildren(...rows.map((r) => {
    const row = el('div', 'row');
    if (r.title) row.append(el('h2', '', r.title));
    const strip = el('div', 'strip');
    for (const t of r.items) {
      const tile = el('div', t.ch ? 'tile ch' : 'tile');
      if (!t.ch) { tile.style.setProperty('--c', t.color); tile.style.setProperty('--i', t.ink); }
      if (t.logo) tile.append(logo(t.logo, () => tile.replaceChildren(t.name)));
      else tile.textContent = t.name;
      strip.append(tile);
    }
    row.append(strip);
    return row;
  }));
  $('remotes').textContent = state.remotes ? 'Kumanda bağlı' : state.paired ? 'Kumanda bekleniyor' : '';
  focusHome();
}
function logo(src, onFail) {
  const img = el('img');
  img.loading = 'lazy'; img.alt = ''; img.onerror = onFail; img.src = src;
  return img;
}
function focusHome() {
  const t = focusedTile();
  if (!t) return;
  $('title').textContent = t.name;
  $('title').style.fontSize = '';
  const max = innerWidth * 0.9, w = $('title').scrollWidth;
  if (w > max) $('title').style.fontSize = `${11 * max / w}rem`;
  $('note').textContent = t.note || '';
  if (view === 'home') document.body.style.setProperty('--bg', t.bg);
  document.querySelectorAll('.strip').forEach((strip, y) => {
    [...strip.children].forEach((c, x) => c.classList.toggle('on', y === ry && x === rx[y]));
    const c = strip.children[rx[y]];
    const pad = innerWidth * 0.05;
    const shift = Math.max(0, Math.min(c.offsetLeft - innerWidth * 0.35, strip.scrollWidth - innerWidth + pad * 0));
    strip.style.transform = `translateX(${-shift}px)`;
  });
}
function homeKey(k) {
  if (k === 'ArrowLeft') rx[ry] = Math.max(0, rx[ry] - 1);
  else if (k === 'ArrowRight') rx[ry] = Math.min(rows[ry].items.length - 1, rx[ry] + 1);
  else if (k === 'ArrowUp') ry = Math.max(0, ry - 1);
  else if (k === 'ArrowDown') ry = Math.min(rows.length - 1, ry + 1);
  else if (k === 'Enter') return focusedTile()?.go();
  else if (k === 'Escape') { ry = 0; rx[0] = 0; }
  focusHome();
}

// ---------- eşleşme ----------
function drawPair() {
  $('address').textContent = state.address;
  $('pin').textContent = `${state.pin.slice(0, 3)} ${state.pin.slice(3)}`;
  $('pairinfo').textContent = state.paired ? `${state.paired} telefon kayıtlı, ${state.remotes} tanesi bağlı.` : 'Henüz kayıtlı telefon yok.';
  $('forget').hidden = !state.paired;
}

// ---------- canlı TV ----------
const video = $('video');
let groups = [], gi = 0, ci = 0, now = null, attempt = 0, watchdog;

function buildGroups() {
  const keep = groups[gi]?.name;
  const m = new Map();
  for (const c of channels) { if (!m.has(c.group)) m.set(c.group, []); m.get(c.group).push(c); }
  groups = [{ name: 'Tüm kanallar', list: channels }, ...[...m].map(([name, list]) => ({ name, list }))];
  gi = Math.max(0, groups.findIndex((g) => g.name === keep));
  ci = Math.min(ci, Math.max(0, groups[gi].list.length - 1));
}
function openGuide() {
  if (!channels.length) return toast('Önce telefondaki Kanallar sekmesinden bir M3U listesi ekle.');
  show('live'); $('live').classList.add('guide'); drawGuide();
}
function drawGuide() {
  const g = groups[gi];
  if (!g) return;
  $('group').textContent = g.name;
  $('groupcount').textContent = `${g.list.length.toLocaleString('tr')} kanal`;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const n = Math.max(5, Math.floor((innerHeight - 15 * rem) / (4.2 * rem)));
  const start = Math.max(0, Math.min(ci - Math.floor(n / 2), g.list.length - n));
  $('list').replaceChildren(...g.list.slice(start, start + n).map((c, i) => {
    const li = el('li', `${start + i === ci ? 'on' : ''} ${c.id === now ? 'now' : ''}`);
    li.append(c.logo ? logo(c.logo, (e) => e.target.replaceWith(el('i'))) : el('i'), el('span', '', c.name));
    return li;
  }));
}
let osdTimer;
function osd(name, msg = '', sticky = false) {
  $('osdname').textContent = name; $('osdmsg').textContent = msg; $('osd').classList.add('on');
  clearTimeout(osdTimer);
  if (!sticky) osdTimer = setTimeout(() => $('osd').classList.remove('on'), 3500);
}

function play(id) {
  const c = byId.get(id);
  if (!c) return;
  if (!groups[gi]?.list.includes(c)) gi = 0;
  ci = groups[gi].list.indexOf(c);
  show('live'); $('live').classList.remove('guide');
  now = id;
  send({ t: 'playing', id });
  // Önce tarayıcının kendi oynatıcısı (HLS/MP4); olmazsa ffmpeg çevirisi.
  tryPlay(/\.(m3u8|mp4)(\?|$)/i.test(c.url) ? 0 : 1);
}
function tryPlay(n) {
  const c = byId.get(now);
  attempt = n;
  clearTimeout(watchdog);
  if (!c) return;
  if (n > 1) return osd(c.name, 'Yayın açılamadı. Kanal kapalı olabilir.', true);
  osd(c.name, n ? 'Yayın çevriliyor…' : 'Açılıyor…', true);
  video.src = n ? `/api/stream/${c.id}?k=${token}&_=${Date.now()}` : c.url;
  video.play().catch(() => {});
  watchdog = setTimeout(() => tryPlay(attempt + 1), n ? 20000 : 10000);
}
function stop() {
  clearTimeout(watchdog);
  if (now) send({ t: 'playing', id: null });
  now = null;
  video.removeAttribute('src'); video.load();
  $('osd').classList.remove('on');
}
video.onplaying = () => { clearTimeout(watchdog); const c = byId.get(now); if (c) osd(c.name, c.group); };
video.onerror = () => { if (now && video.getAttribute('src')) tryPlay(attempt + 1); };
video.onended = () => { if (now) tryPlay(attempt); };

function liveKey(k) {
  const guide = $('live').classList.contains('guide');
  const list = groups[gi].list;
  if (!guide) {
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      const c = list[(ci + (k === 'ArrowUp' ? 1 : -1) + list.length) % list.length];
      if (c) play(c.id);
    } else if (k === 'Escape') { stop(); show('home'); drawHome(); }
    else { $('live').classList.add('guide'); drawGuide(); }
    return;
  }
  if (k === 'ArrowUp') ci = Math.max(0, ci - 1);
  else if (k === 'ArrowDown') ci = Math.min(list.length - 1, ci + 1);
  else if (k === 'ArrowLeft') { gi = (gi - 1 + groups.length) % groups.length; ci = 0; }
  else if (k === 'ArrowRight') { gi = (gi + 1) % groups.length; ci = 0; }
  else if (k === 'Enter') { if (list[ci]) play(list[ci].id); return; }
  else if (k === 'Escape') {
    if (now) $('live').classList.remove('guide'); else { show('home'); drawHome(); }
    return;
  }
  drawGuide();
}

addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'Backspace'].includes(e.key) || !state) return;
  e.preventDefault();
  const k = e.key === 'Backspace' ? 'Escape' : e.key;
  if (view === 'home') homeKey(k);
  else if (view === 'live') liveKey(k);
  else if (k === 'Escape') { show('home'); focusHome(); }
  else if (k === 'Enter' && state.paired) send({ t: 'remotes.clear' });
});
// Fareyle (dokunmatik alan) da kullanılabilsin.
$('rows').addEventListener('click', (e) => {
  const tile = e.target.closest('.tile');
  if (!tile) return;
  ry = [...document.querySelectorAll('.strip')].indexOf(tile.parentElement);
  rx[ry] = [...tile.parentElement.children].indexOf(tile);
  focusHome(); focusedTile().go();
});
$('forget').addEventListener('click', () => send({ t: 'remotes.clear' }));

const tick = () => { $('clock').textContent = new Date().toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' }); };
tick(); setInterval(tick, 5000);
addEventListener('resize', () => { focusHome(); if (view === 'live') drawGuide(); });
connect();
