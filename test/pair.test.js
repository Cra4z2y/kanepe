import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, start, until } from './helper.mjs';

let app, phone;
before(async () => { app = await start(18765); }, { timeout: 50000 });
after(() => app?.stop());

test('yetkisiz erişim reddedilir', async () => {
  const bad = app.remote('yanlis');
  await until(() => bad.closed, 'bağlantının kesilmesi');
  assert.equal(bad.state, null);
  assert.equal((await fetch(`${app.base}/api/stream/x?k=yanlis`)).status, 403);
  assert.ok([403, 404].includes((await fetch(`${app.base}/..%2fpackage.json`)).status));
  assert.equal((await fetch(`${app.base}/api/pair`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
});

test('PIN ile eşleşme', async () => {
  await app.shot('tv-pair');
  const { pin } = await app.ask({ do: 'pin' });
  assert.equal((await app.pair(pin === '000000' ? '000001' : '000000')).status, 403);
  const r = await app.pair(pin);
  assert.equal(r.status, 200);
  phone = app.remote((await r.json()).token);
  await until(() => phone.state, 'telefon durumu');
  assert.equal((await app.pair(pin)).status, 403, 'kullanılan PIN geçersiz olmalı');
  assert.equal(phone.state.pin, undefined);
  await until(() => app.js("!document.getElementById('home').hidden"), 'ana ekran');
});

test('ana ekranda gezinme', async () => {
  await sleep(600); await app.shot('tv-home');
  phone.key('right'); phone.key('right');
  await until(async () => (await app.js("document.getElementById('title').textContent")) === 'Netflix', 'Netflix odağı');
  await sleep(600); await app.shot('tv-home-netflix');
});
