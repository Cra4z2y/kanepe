import { createHash } from 'node:crypto';

const MAX_BYTES = 60 * 1024 * 1024;

export function parseM3U(text, playlistId = '') {
  const out = [], seen = new Set();
  let info = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      const rest = line.replace(/([\w-]+)="([^"]*)"/g, (_, k, v) => { attrs[k.toLowerCase()] = v; return ''; });
      const comma = rest.indexOf(',');
      info = {
        name: (comma >= 0 ? rest.slice(comma + 1).trim() : '') || attrs['tvg-name'] || '',
        logo: /^https?:\/\//i.test(attrs['tvg-logo'] || '') ? attrs['tvg-logo'] : '',
        group: attrs['group-title'] || '',
      };
    } else if (line.startsWith('#EXTGRP:')) {
      if (info && !info.group) info.group = line.slice(8).trim();
    } else if (!line.startsWith('#')) {
      if (/^https?:\/\//i.test(line)) {
        const name = info?.name || line.split('/').pop();
        const id = createHash('sha1').update(`${playlistId}\n${name}\n${line}`).digest('hex').slice(0, 12);
        if (!seen.has(id)) {
          seen.add(id);
          out.push({ id, name, logo: info?.logo || '', group: info?.group || 'Diğer', url: line });
        }
      }
      info = null;
    }
  }
  return out;
}

export async function fetchPlaylist({ id, url }) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'Kanepe' } });
  if (!res.ok) throw new Error(`Liste sunucusu ${res.status} döndürdü`);
  const chunks = [];
  let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > MAX_BYTES) throw new Error('Liste çok büyük (60 MB üstü)');
    chunks.push(c);
  }
  const channels = parseM3U(Buffer.concat(chunks).toString('utf8'), id);
  if (!channels.length) throw new Error('Bu adreste kanal bulunamadı, M3U bağlantısı olduğundan emin ol');
  return channels;
}
