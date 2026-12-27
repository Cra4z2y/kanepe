import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep, start, until } from './helper.mjs';

let app, phone;
before(async () => { app = await start(18775, { video: true }); phone = await app.connect(); }, { timeout: 50000 });
after(() => app?.stop());

test('IPTV: liste, HLS ve ffmpeg yolu', async () => {
  phone.send({ t: 'playlist.add', name: 'Deneme', url: `http://127.0.0.1:${app.MEDIA}/list.m3u` });
  await until(() => phone.channels.length === 302, 'kanallar');
  assert.ok(phone.channels.every((c) => !('url' in c)));
  const playing = "(()=>{const v=document.querySelector('video');return v.currentTime>0.5&&v.videoWidth===1280?(v.src.includes('/api/stream/')?'ffmpeg':'dogrudan'):''})()";
  phone.send({ t: 'channel', id: phone.channels[0].id });
  console.log('HLS yolu:', await until(() => app.js(playing), 'HLS oynatma', 35000));
  await app.shot('tv-live');
  phone.key('down');
  await until(() => phone.state.playing === phone.channels[1].id || phone.state.playing === phone.channels.at(-1).id, 'kanal değişimi');
  phone.send({ t: 'channel', id: phone.channels[1].id });
  await until(async () => (await app.js(playing)) === 'ffmpeg', 'TS oynatma', 35000);
  phone.key('ok'); await sleep(500); await app.shot('tv-guide');
  phone.send({ t: 'fav', id: phone.channels[0].id });
  phone.key('home');
  await until(() => phone.state.playing === null && phone.state.favs.length === 1, 'ana ekrana dönüş');
  await sleep(500); await app.shot('tv-home-channels');
});
