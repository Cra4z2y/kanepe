import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, start, until } from './helper.mjs';

let app, phone;
before(async () => { app = await start(18785); phone = await app.connect(); }, { timeout: 50000 });
after(() => app?.stop());

test('yayın yoksa açık bir hata gösterilir', async () => {
  phone.send({ t: 'playlist.add', name: 'Deneme', url: `http://127.0.0.1:${app.MEDIA}/list.m3u` });
  await until(() => phone.channels.length === 302, 'kanallar');
  phone.send({ t: 'channel', id: phone.channels[5].id });
  await until(() => app.js("document.getElementById('osdmsg').textContent.startsWith('Yayın açılamadı')"), 'hata mesajı', 35000);
  phone.key('back');
  await until(() => app.js("!document.getElementById('home').hidden"), 'ana ekran');
});

test('sitelerde yön tuşu, OK, yazı ve geri', async () => {
  await app.js(`location.href='http://127.0.0.1:${app.MEDIA}/site'`);
  await until(() => app.js("!!document.getElementById('c')"), 'deneme sitesi');
  // Sunucu bir uygulama açık sansın diye gerçek bir uygulama yerine sitenav doğrudan denenir.
  const { navScript, activateScript } = await import('../server/sitenav.js');
  const at = () => app.js('document.activeElement.id');
  await app.js(navScript('right')); assert.equal(await at(), 'a');
  await app.js(navScript('right')); assert.equal(await at(), 'b');
  await app.js(navScript('down')); assert.equal(await at(), 'c');
  assert.equal(await app.js(activateScript), 'key');
  phone.send({ t: 'edit', k: 'ok' });
  await until(() => app.js("document.getElementById('c').dataset.hit"), 'tıklama');
  await app.js(navScript('left')); assert.equal(await at(), 'i');
  phone.send({ t: 'text', v: 'çığ' });
  await until(async () => (await app.js("document.getElementById('i').value")) === 'çığ', 'yazı');
});
