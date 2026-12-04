// Local / Node host: HTTP static files + WebSocket, game logic lives in core.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const miniws = require('./miniws');
const core = require('./core');
const PORT = process.env.PORT || 3000;
const pub = path.join(__dirname, 'public');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/ping') { res.writeHead(200, { 'Cache-Control': 'no-store' }); return res.end('ok'); }
  if (p === '/') p = '/index.html';
  const f = path.join(pub, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(pub)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});
miniws.attach(server, core.onConnect);
setInterval(core.tick, 1000 / 60);
server.listen(PORT, () => console.log('Rope Team on http://localhost:' + PORT));
