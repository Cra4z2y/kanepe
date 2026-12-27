// Hazır listeler. Kaynak topluluk listesidir ve içine ücretli kanalların izinsiz aktarımları
// karışabilir. Bu yüzden yalnızca aşağıdaki bilinen yayın sunucularından gelenler alınır.
const TR_HOSTS = [
  'medya.trt.com.tr', 'trt.daioncdn.net', 'dogus.daioncdn.net', 'ciner.daioncdn.net', 'demiroren.daioncdn.net',
  'beyaztv-live.daioncdn.net', 'halktv-live.daioncdn.net', 'kanal7-live.daioncdn.net', 'tv8.daioncdn.net',
  'turknet.ercdn.net', 'meclistv-live.ercdn.net', 'bikanal-live.ercdn.net',
  '360tv-live.lg.mncdn.com', 'kanal24-live.lg.mncdn.com', 'tv4-live.lg.mncdn.com',
  'live.duhnet.tv', 'canli.tgrthaber.com', 'livetv.powerapp.com.tr', 'mediatriple.net', 'cdn.ekoturk.net',
  'stream.ilketv.com.tr', 'canliyayin.tv42.com.tr', 'canli.tvden.com.tr', 'yayin.com.tr',
  'live.artidijitalmedya.com', 'edge.taksimbilisim.com',
];
const LOCAL = /artidijitalmedya|taksimbilisim|yayin\.com\.tr|tv42|tvden/;
const TOP = ['TRT 1', 'ATV', 'Kanal D', 'Show TV', 'Star TV', 'TV8', 'Kanal 7', 'Beyaz TV', '360', 'A2TV',
  'TRT Haber', 'NTV', 'A Haber', 'Haberturk TV', 'Bloomberg HT', 'TGRT Haber', '24 TV', 'Halk TV',
  'TRT Spor', 'TRT Spor Yildiz', 'A Spor', 'HTSpor TV', 'TRT 2', 'TRT Belgesel', 'TRT Cocuk', 'Minika Cocuk', 'Minika Go', 'TRT Muzik'];
const GROUPS = [
  [/haber|ntv|bloomberg|24 tv|halk tv|a para|ekoturk|cnbc|ilke/i, 'Haber'], [/spor/i, 'Spor'],
  [/cocuk|minika|eba|genc/i, 'Çocuk ve genç'], [/muzik|power|number 1|kral|dream/i, 'Müzik'], [/belgesel|trt 2/i, 'Kültür ve belgesel'],
];

export const PRESETS = {
  tr: { name: 'Ücretsiz Türk kanalları', url: 'https://iptv-org.github.io/iptv/countries/tr.m3u', pick: pickTr },
};

export function pickTr(list) {
  return list.flatMap((c) => {
    const host = new URL(c.url).hostname;
    if (!TR_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return [];
    const name = c.name.replace(/\s*[([](\d+p|not 24\/7|geo-blocked|turkiye)[)\]]/gi, '').replace(/ SD$/, '').trim();
    const group = LOCAL.test(host) ? 'Yerel' : GROUPS.find(([re]) => re.test(name))?.[1] || 'Genel';
    const top = TOP.indexOf(name);
    return [{ ...c, name, group, rank: top >= 0 ? top : group === 'Yerel' ? 200 : 100 }];
  }).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'tr')).map(({ rank, ...c }) => c);
}
