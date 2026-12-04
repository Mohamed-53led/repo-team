const http = require('http');
const fs = require('fs');
const path = require('path');
const miniws = require('./miniws');
const { thinkBots } = require('./ai');
const { buildLevel, LEVEL_COUNT } = require('./level');

const PORT = process.env.PORT || 3000;
const T = 32;
const MAX_PLAYERS = 8;
const PW = 24, PH = 28;
const GRAV = 1500, JUMP = 600, SPEED = 215, ROPE = 220;
const COLORS = ['#ff5a5f', '#3fa7ff', '#ffd23f', '#4cd964', '#b36bff', '#ff9a3c', '#2ee6d6', '#ff7ac8'];

const pub = path.join(__dirname, 'public');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/') p = '/index.html';
  const f = path.join(pub, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(pub)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(d);
  });
});

const rooms = new Map();

function solidAt(room, tx, ty) {
  if (tx < 0 || tx >= room.L.W) return true;
  if (ty < 0) return false;
  if (ty >= room.L.H) return false;
  return room.L.rows[ty][tx] === '#';
}
function rectHitsSolid(room, x, y, w, h) {
  const x1 = Math.floor(x / T), x2 = Math.floor((x + w - 0.001) / T);
  const y1 = Math.floor(y / T), y2 = Math.floor((y + h - 0.001) / T);
  for (let ty = y1; ty <= y2; ty++) for (let tx = x1; tx <= x2; tx++) if (solidAt(room, tx, ty)) return true;
  for (const d of room.L.doors) {
    if (room.doorOpen[d.id]) continue;
    const dx = d.x * T, dy = d.y * T;
    if (x < dx + d.w * T && x + w > dx && y < dy + d.h * T && y + h > dy) return true;
  }
  return false;
}
// move with tile collision; returns collision flags
function moveBody(room, p, dx, dy) {
  let hitY = 0;
  if (dx) {
    p.x += dx;
    if (rectHitsSolid(room, p.x, p.y, PW, PH)) {
      // step back in small increments
      const s = Math.sign(dx);
      while (rectHitsSolid(room, p.x, p.y, PW, PH) && Math.abs(dx) > 0.01) { p.x -= s * 0.5; dx -= s * 0.5; }
      p.vx = 0;
    }
  }
  if (dy) {
    p.y += dy;
    if (rectHitsSolid(room, p.x, p.y, PW, PH)) {
      const s = Math.sign(dy);
      let guard = 0;
      while (rectHitsSolid(room, p.x, p.y, PW, PH) && guard++ < 400) p.y -= s * 0.5;
      hitY = s;
      p.vy = 0;
    }
  }
  return hitY;
}

function newRoom(code) {
  return {
    code, levelIdx: +(process.env.START_LEVEL||0), L: buildLevel(+(process.env.START_LEVEL||0)), players: [], nextId: 1, doorOpen: {}, latched: {}, checkpoint: +(process.env.START_CP || 0),
    finished: false, finishAt: 0, startedAt: Date.now(), resetAt: 0, deaths: 0, tick: 0,
  };
}
function spawnPlayer(room, p) {
  const cp = room.L.checkpoints[room.checkpoint];
  p.x = (cp.x + (p.slot % 4) * 0.6) * T; p.y = (room.L.G - 2) * T;
  p.vx = p.vy = 0; p.alive = true; p.respawnAt = 0; p.onGround = false;
}

function alivePlayers(room) { return room.players.filter(p => p.alive); }

function step(room, dt) {
  room.tick++;
  const now = Date.now();
  // plates & doors
  const pressed = {};
  for (const pl of room.L.plates) {
    pl.pressed = false;
    for (const p of room.players) {
      if (!p.alive) continue;
      const px = pl.x * T, py = (room.L.G) * T - 8;
      if (p.x < px + T && p.x + PW > px && p.y + PH >= py - 2 && p.y + PH <= (room.L.G) * T + 2) { pl.pressed = true; break; }
    }
    if (pl.pressed) pressed[pl.group] = (pressed[pl.group] || 0) + 1;
  }
  const n = room.players.length;
  for (const d of room.L.doors) {
    let need = Math.max(0, Math.min(d.need, n - 1));
    const nbots = room.players.filter(p => p.bot).length;
    if (!d.latch && nbots > 0) need = Math.min(need, Math.max(1, Math.floor(nbots / 2)));
    const open = (pressed[d.group] || 0) >= need;
    if (d.latch) { if (open && (pressed[d.group] || 0) > 0) room.latched[d.id] = true; room.doorOpen[d.id] = !!room.latched[d.id] || need === 0; }
    else room.doorOpen[d.id] = open;
  }
  if (room.tick % 3 === 0) thinkBots(room, room.L, solidAt);
  // players
  for (const p of room.players) {
    if (!p.alive) { if (now >= p.respawnAt) spawnPlayer(room, p); continue; }
    const target = (p.input.r - p.input.l) * SPEED;
    const acc = p.onGround ? 3200 : 2200;
    if (p.vx < target) p.vx = Math.min(target, p.vx + acc * dt); else if (p.vx > target) p.vx = Math.max(target, p.vx - acc * dt);
    // jump: buffering (press slightly before landing) + coyote time (slightly after leaving ledge) + variable height
    if (p.onGround) p.coyote = 0; else p.coyote = (p.coyote === undefined ? 1 : p.coyote) + dt;
    if (p.input.j && !p.prevJ) p.jumpBuf = 0.13;
    else if (p.input.j && p.onGround) p.jumpBuf = 0.13;
    else p.jumpBuf = Math.max(0, (p.jumpBuf || 0) - dt);
    p.prevJ = p.input.j;
    if (p.jumpBuf > 0 && p.coyote <= 0.1) { p.vy = -JUMP; p.onGround = false; p.coyote = 1; p.jumpBuf = 0; }
    if (!p.input.j && p.vy < -280 && !p.bot && !p.auto) p.vy = -280;
    p.vy += GRAV * dt; if (p.vy > 900) p.vy = 900;
  }
  // pull
  const al = alivePlayers(room);
  for (let i = 0; i < al.length; i++) {
    const h = al[i];
    if (!h.input.pull) continue;
    for (const j of [i - 1, i + 1]) {
      const o = al[j]; if (!o) continue;
      const dx = (h.x - o.x), dy = (h.y - o.y), d = Math.hypot(dx, dy);
      if (d < 36) continue;
      o.vx += dx / d * 2200 * dt; o.vy += dy / d * 3400 * dt;
      const sp = Math.hypot(o.vx, o.vy); if (sp > 420) { o.vx *= 420 / sp; o.vy *= 420 / sp; }
      o.onGround = false;
    }
  }
  for (const p of al) {
    const gy = moveBody(room, p, 0, p.vy * dt);
    p.onGround = gy > 0;
    moveBody(room, p, p.vx * dt, 0);
  }
  // player-player collisions (can stand on heads)
  for (let it = 0; it < 2; it++) for (let a = 0; a < al.length; a++) for (let b = a + 1; b < al.length; b++) {
    const A = al[a], B = al[b];
    const ox = Math.min(A.x + PW, B.x + PW) - Math.max(A.x, B.x);
    const oy = Math.min(A.y + PH, B.y + PH) - Math.max(A.y, B.y);
    if (ox <= 0 || oy <= 0) continue;
    if (oy < ox && oy < 14) {
      const top = A.y < B.y ? A : B, bot = top === A ? B : A;
      moveBody(room, top, 0, -oy);
      if (top.vy > 0) top.vy = 0;
      top.onGround = true;
    } else {
      const s = A.x < B.x ? -1 : 1;
      moveBody(room, A, s * ox / 2, 0); moveBody(room, B, -s * ox / 2, 0);
    }
  }
  // rope constraints
  for (let it = 0; it < 4; it++) for (let i = 0; i < al.length - 1; i++) {
    const a = al[i], b = al[i + 1];
    const dx = (b.x - a.x), dy = (b.y - a.y), d = Math.hypot(dx, dy);
    if (d > ROPE) {
      const ex = (d - ROPE), nx = dx / d, ny = dy / d;
      moveBody(room, a, nx * ex / 2, 0); moveBody(room, a, 0, ny * ex / 2);
      moveBody(room, b, -nx * ex / 2, 0); moveBody(room, b, 0, -ny * ex / 2);
      // remove stretching velocity
      const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rv > 0) { a.vx += nx * rv / 2; a.vy += ny * rv / 2; b.vx -= nx * rv / 2; b.vy -= ny * rv / 2; }
    }
  }
  // hazards, checkpoints
  for (const p of al) {
    let dead = p.y > room.L.H * T;
    const x1 = Math.floor(p.x / T), x2 = Math.floor((p.x + PW) / T), y1 = Math.floor(p.y / T), y2 = Math.floor((p.y + PH - 1) / T);
    for (let ty = y1; ty <= y2 && !dead; ty++) for (let tx = x1; tx <= x2; tx++) {
      if (ty >= 0 && ty < room.L.H && tx >= 0 && tx < room.L.W && room.L.rows[ty][tx] === '^' && p.y + PH > ty * T + 12) { dead = true; break; }
    }
    if (dead) { p.alive = false; p.respawnAt = now + 1500; room.deaths++; p.deaths++; continue; }
    for (let c = room.checkpoint + 1; c < room.L.checkpoints.length; c++) if (p.x / T >= room.L.checkpoints[c].x) room.checkpoint = c;
  }
  // finish
  if (!room.finished && n >= 1 && al.length === n && al.every(p => p.x / T >= room.L.finish.x1 && p.x / T <= room.L.finish.x2)) {
    room.finished = true; room.finishAt = now; room.resetAt = now + 7000;
  }
  if (room.finished && now >= room.resetAt) resetRoom(room);
}
function levelPayload(room) {
  const L = room.L;
  return { phys: { GRAV, JUMP, SPEED, PW, PH }, idx: room.levelIdx, count: LEVEL_COUNT, name: L.name, TILE: T, W: L.W, H: L.H, G: L.G, rows: L.rows, doors: L.doors, plates: L.plates.map(({ x, group }) => ({ x, group })), checkpoints: L.checkpoints, finish: L.finish, rope: ROPE };
}
function resetRoom(room) {
  if (room.finished) {
    room.levelIdx = (room.levelIdx + 1) % LEVEL_COUNT; room.L = buildLevel(room.levelIdx); room.doorOpen = {};
    room.players.forEach(q => send(q.ws, { t: 'level', level: levelPayload(room) }));
  }
  room.finished = false; room.checkpoint = 0; room.latched = {}; room.startedAt = Date.now(); room.deaths = 0;
  room.players.forEach((p, i) => { p.slot = i; p.deaths = 0; spawnPlayer(room, p); });
}

function snapshot(room) {
  return JSON.stringify({
    t: 'state',
    p: room.players.map(p => [p.id, Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, p.alive ? 1 : 0, p.input.pull ? 1 : 0, Math.round(p.vx), p.onGround ? 1 : 0]),
    d: Object.keys(room.doorOpen).filter(k => room.doorOpen[k]),
    pl: room.L.plates.map(p => p.pressed ? 1 : 0).join(''),
    cp: room.checkpoint, fin: room.finished ? 1 : 0, deaths: room.deaths,
    time: Math.floor(((room.finished ? room.finishAt : Date.now()) - room.startedAt) / 1000),
  });
}
function roster(room) {
  return JSON.stringify({ t: 'roster', players: room.players.map(p => ({ id: p.id, name: p.name, color: p.color, bot: !!p.bot })), bots: room.players.filter(p => p.bot).length });
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj)); }

let botNo = 0;
function addBot(room) {
  const used = new Set(room.players.map(p => p.color));
  const p = { id: room.nextId++, name: '🤖 بوت ' + (++botNo), bot: true, color: COLORS.find(c => !used.has(c)) || COLORS[0],
    input: { l: 0, r: 0, j: 0, pull: 0 }, slot: room.players.length, deaths: 0, ws: null };
  room.players.push(p); spawnPlayer(room, p); return p;
}
function makeCode() {
  const ab = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c; do { c = Array.from({ length: 4 }, () => ab[Math.floor(Math.random() * ab.length)]).join(''); } while (rooms.has(c));
  return c;
}

miniws.attach(server, ws => {
  ws.player = null; ws.room = null;
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'join' && !ws.room) {
      let code = String(m.room || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      let room = code && rooms.get(code);
      if (!room) {
        if (m.create) { code = makeCode(); room = newRoom(code); rooms.set(code, room); }
        else return send(ws, { t: 'error', msg: 'الغرفة دي مش موجودة' });
      }
      if (room.players.length >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'الغرفة ممتلئة (٨ لاعبين)' });
      const used = new Set(room.players.map(p => p.color));
      const p = { id: room.nextId++, name: String(m.name || 'لاعب').slice(0, 12), color: COLORS.find(c => !used.has(c)) || COLORS[0],
        input: { l: 0, r: 0, j: 0, pull: 0 }, slot: room.players.length, deaths: 0, ws };
      if (process.env.AUTOHUMAN && m.name === 'AUTO') { p.bot = false; p.auto = true; }
      room.players.push(p); spawnPlayer(room, p);
      ws.player = p; ws.room = room;
      send(ws, { t: 'welcome', id: p.id, room: room.code, level: levelPayload(room) });
      room.players.forEach(q => send(q.ws, roster(room)));
    } else if (m.t === 'bot' && ws.room) {
      const room = ws.room;
      if (m.op === 'add') {
        if (room.players.length >= MAX_PLAYERS) return send(ws, { t: 'error2', msg: 'الغرفة ممتلئة' });
        addBot(room);
      } else if (m.op === 'remove') {
        const bs = room.players.filter(p => p.bot); if (!bs.length) return;
        room.players = room.players.filter(p => p !== bs[bs.length - 1]);
      }
      room.players.forEach(q => send(q.ws, roster(room)));
    } else if (m.t === 'rtc' && ws.room && ws.player) {
      const target = ws.room.players.find(q => q.id === m.to && q.ws);
      if (target) send(target.ws, { t: 'rtc', from: ws.player.id, data: m.data });
    } else if (m.t === 'restart' && ws.room) {
      const room = ws.room;
      room.players.forEach(p => spawnPlayer(room, p));
    } else if (m.t === 'input' && ws.player) {
      const i = ws.player.input; i.l = m.l ? 1 : 0; i.r = m.r ? 1 : 0; i.j = m.j ? 1 : 0; i.pull = m.pull ? 1 : 0;
    }
  });
  ws.on('close', () => {
    const room = ws.room; if (!room) return;
    room.players = room.players.filter(p => p !== ws.player);
    if (!room.players.some(p => !p.bot)) { rooms.delete(room.code); return; }
    room.players.forEach(q => send(q.ws, roster(room)));
  });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now(); let dt = Math.min(0.05, (now - last) / 1000); last = now;
  for (const room of rooms.values()) { for (let k = 0; k < (+process.env.SIM_SPEED || 1); k++) step(room, (+process.env.SIM_SPEED > 1) ? 1 / 60 : dt); if (room.tick % 2 === 0) { const s = snapshot(room); room.players.forEach(p => send(p.ws, s)); } }
}, 1000 / 60);

server.listen(PORT, () => console.log('Rope Team on http://localhost:' + PORT));
