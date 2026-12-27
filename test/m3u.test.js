import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseM3U } from '../server/m3u.js';
import { pickTr } from '../server/presets.js';

test('M3U ayrıştırma', () => {
  const l = parseM3U('#EXTM3U\r\n#EXTINF:-1 tvg-logo="http://x/a.png" group-title="Haber, Yerel",TRT, Haber\r\n#EXTVLCOPT:x\r\nhttps://x/1\r\n#EXTINF:-1,Dosya\r\nfile:///c:/a\r\nhttp://x/yalin.ts');
  assert.deepEqual(l.map(({ id, ...c }) => c), [
    { name: 'TRT, Haber', logo: 'http://x/a.png', group: 'Haber, Yerel', url: 'https://x/1' },
    { name: 'yalin.ts', logo: '', group: 'Diğer', url: 'http://x/yalin.ts' },
  ]);
});

test('hazır liste bilinmeyen sunucuları eler', () => {
  const l = pickTr([
    { id: '1', name: 'beIN Sports 1 Turk (1080p)', url: 'https://edge02.cdn.omxx.net/a.m3u8' },
    { id: '2', name: 'Sahte', url: 'https://medya.trt.com.tr.kotu.com/a.m3u8' },
    { id: '3', name: 'TRT Haber (720p) [Geo-blocked]', url: 'https://tv-trthaber.medya.trt.com.tr/a.m3u8' },
    { id: '4', name: 'TRT 1 (1440p)', url: 'https://tv-trt1.medya.trt.com.tr/a.m3u8' },
  ]);
  assert.deepEqual(l.map((c) => [c.name, c.group]), [['TRT 1', 'Genel'], ['TRT Haber', 'Haber']]);
});
