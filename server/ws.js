// Bağımlılıksız, küçük bir WebSocket sunucusu (RFC 6455, yalnızca metin mesajları).
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX = 256 * 1024;

function frame(opcode, data) {
  const n = data.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(n, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, data]);
}

export function accept(req, socket, head, { onMessage, onClose }) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
  socket.setNoDelay(true);

  let buf = head?.length ? head : Buffer.alloc(0);
  let parts = [], partsLen = 0, closed = false, alive = true;

  const conn = {
    send: (obj) => { if (!closed) socket.write(frame(1, Buffer.from(JSON.stringify(obj)))); },
    close: () => { if (!closed) socket.end(frame(8, Buffer.alloc(0))); },
  };
  const timer = setInterval(() => {
    if (!alive) return socket.destroy();
    alive = false;
    socket.write(frame(9, Buffer.alloc(0)));
  }, 20000);

  function parse() {
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f, off = 2;
      if (!(buf[1] & 0x80)) return socket.destroy(); // istemci çerçeveleri maskeli olmalı
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > MAX || partsLen + len > MAX) return socket.destroy();
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);

      alive = true;
      if (op === 8) { conn.close(); return; }
      if (op === 9) { socket.write(frame(10, data)); continue; }
      if (op === 10) continue;
      parts.push(data); partsLen += len;
      if (!fin) continue;
      const text = Buffer.concat(parts).toString('utf8');
      parts = []; partsLen = 0;
      let msg;
      try { msg = JSON.parse(text); } catch { continue; }
      if (msg && typeof msg === 'object') onMessage(conn, msg);
    }
  }
  socket.on('data', (d) => { buf = buf.length ? Buffer.concat([buf, d]) : d; parse(); });
  socket.on('error', () => {});
  socket.on('close', () => { closed = true; clearInterval(timer); onClose(conn); });
  if (buf.length) parse();
  return conn;
}
