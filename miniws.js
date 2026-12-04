// Tiny zero-dependency WebSocket server (text frames only) so no npm install is needed.
const crypto = require('crypto');
const { EventEmitter } = require('events');
class Sock extends EventEmitter {
  constructor(socket) { super(); this.socket = socket; this.readyState = 1; this.buf = Buffer.alloc(0);
    socket.on('data', d => { this.buf = Buffer.concat([this.buf, d]); this.parse(); });
    const close = () => { if (this.readyState !== 3) { this.readyState = 3; this.emit('close'); } };
    socket.on('close', close); socket.on('error', close); }
  parse() {
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const op = b[0] & 0x0f; let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      const masked = !!(b[1] & 0x80); if (masked) off += 4;
      if (len > 1e6) { this.socket.destroy(); return; }
      if (b.length < off + len) return;
      let p = b.slice(off, off + len);
      if (masked) { const m = b.slice(off - 4, off); p = Buffer.from(p); for (let i = 0; i < p.length; i++) p[i] ^= m[i % 4]; }
      this.buf = b.slice(off + len);
      if (op === 1) this.emit('message', p.toString('utf8'));
      else if (op === 8) { this.close(); return; }
      else if (op === 9) this.frame(10, p);
    }
  }
  frame(op, p) {
    let h; if (p.length < 126) h = Buffer.from([0x80 | op, p.length]);
    else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(p.length, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
    if (!this.socket.destroyed) this.socket.write(Buffer.concat([h, p]));
  }
  send(s) { if (this.readyState === 1) this.frame(1, Buffer.from(s)); }
  close() { if (this.readyState === 1) { this.readyState = 2; try { this.frame(8, Buffer.alloc(0)); } catch (e) {} this.socket.end(); } }
}
function attach(server, onConnection) {
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) return socket.destroy();
    const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
    onConnection(new Sock(socket));
  });
}
module.exports = { attach };
