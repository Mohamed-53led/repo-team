(() => {
const $ = id => document.getElementById(id);
const cv = $('c'), ctx = cv.getContext('2d');
let LV = null, me = 0, roomCode = '', ws = null;
let roster = {}, snap = null, view = {}, doorOpen = {}, platesP = '';
const PW = 24, PH = 28, OUT = '#2b2b3a';
const keys = {};
let camX = 0, camY = 0, zoom = 1;
const VER = 'v3';
// ---- client-side prediction for the local player (no input lag) ----
let pred = null;
function tileSolid(tx, ty) { if (tx < 0 || tx >= LV.W) return true; if (ty < 0 || ty >= LV.H) return false; return LV.rows[ty][tx] === '#'; }
function hits(x, y) {
  const T = LV.TILE, x1 = Math.floor(x / T), x2 = Math.floor((x + PW - 0.001) / T), y1 = Math.floor(y / T), y2 = Math.floor((y + PH - 0.001) / T);
  for (let ty = y1; ty <= y2; ty++) for (let tx = x1; tx <= x2; tx++) if (tileSolid(tx, ty)) return true;
  for (const d of LV.doors) { if (doorOpen[d.id]) continue; const dx = d.x * T, dy = d.y * T; if (x < dx + d.w * T && x + PW > dx && y < dy + d.h * T && y + PH > dy) return true; }
  return false;
}
function predStep(dt) {
  const P = LV.phys, p = pred;
  const l = keys.ArrowLeft || keys.KeyA, r = keys.ArrowRight || keys.KeyD, j = keys.ArrowUp || keys.KeyW || keys.Space;
  const target = ((r ? 1 : 0) - (l ? 1 : 0)) * P.SPEED, acc = p.og ? 12000 : 6000;
  if (p.vx < target) p.vx = Math.min(target, p.vx + acc * dt); else if (p.vx > target) p.vx = Math.max(target, p.vx - acc * dt);
  if (p.og) p.coyote = 0; else p.coyote += dt;
  if (j && !p.prevJ) p.buf = 0.13; else if (j && p.og) p.buf = 0.13; else p.buf = Math.max(0, p.buf - dt);
  p.prevJ = j;
  if (p.buf > 0 && p.coyote <= 0.1) { p.vy = -P.JUMP; p.og = false; p.coyote = 1; p.buf = 0; }
  if (!j && p.vy < -340) p.vy = -340;
  p.vy += P.GRAV * dt; if (p.vy > 1300) p.vy = 1300;
  let dy = p.vy * dt; p.y += dy; p.og = false;
  if (hits(p.x, p.y)) { const s = Math.sign(dy); let g = 0; while (hits(p.x, p.y) && g++ < 400) p.y -= s * 0.5; if (s > 0) p.og = true; p.vy = 0; }
  let dx = p.vx * dt; p.x += dx;
  if (hits(p.x, p.y)) { const s = Math.sign(dx); let g = 0; while (hits(p.x, p.y) && g++ < 400) p.x -= s * 0.5; p.vx = 0; }
}

// ---- reconciliation: compare the server position with where WE were one round trip ago ----
let rtt = 120; const hist = [];
const nh = {}; const pend = { x: 0, y: 0 }; window.__fixArc = 1;
function applyCorr(dx, dy, maxPx) {
  if (!pred) return;
  const m = Math.hypot(dx, dy); if (m < 0.01) return;
  const f = m > maxPx ? maxPx / m : 1, ox = pred.x, oy = pred.y;
  pred.x += dx * f; pred.y += dy * f;
  if (hits(pred.x, pred.y)) { pred.x = ox; pred.y = oy; }
  window.__corrMax = Math.max(window.__corrMax || 0, Math.hypot(pred.x - ox, pred.y - oy));
}
function histAt(t) {
  if (!hist.length) return null;
  if (t <= hist[0].t) return hist[0];
  for (let i = hist.length - 1; i > 0; i--) if (hist[i - 1].t <= t) { const p = hist[i - 1], q = hist[i], f = q.t === p.t ? 0 : (t - p.t) / (q.t - p.t); return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f }; }
  return hist[hist.length - 1];
}
function reconcile(a) {
  if (!a[3]) { pred = null; hist.length = 0; return; }
  if (!pred) { pred = { x: a[1], y: a[2], vx: a[5], vy: 0, og: !!a[6], coyote: 0, buf: 0, prevJ: 0 }; hist.length = 0; return; }
  const h = histAt(performance.now() - rtt);
  const ex = a[1] - (h ? h.x : pred.x), ey = a[2] - (h ? h.y : pred.y);
  (window.__errs || (window.__errs = [])).push(Math.hypot(ex, ey));
  const err = Math.hypot(ex, ey);
  if (err > 420) { window.__snaps = (window.__snaps || 0) + 1; pred.x = a[1]; pred.y = a[2]; pred.vx = a[5]; pred.vy = 0; pred.og = !!a[6]; hist.length = 0; pend.x = 0; pend.y = 0; return; }
  if (!pred.og) { // in the air: bank the error, never move him mid-jump
    window.__midAirCorr = (window.__midAirCorr || 0) + 1;
    pend.x = ex; pend.y = ey;
    const m = Math.hypot(pend.x, pend.y); if (m > 160) { pend.x *= 160 / m; pend.y *= 160 / m; }
    return;
  }
  pend.x = 0; pend.y = 0;
  applyCorr(ex * 0.12, ey * 0.12, 4); // on the ground: soft pull, never more than 4px in one frame
}
let edgeMs = 0;
let fpsN = 0, fpsT = performance.now(), fps = 60;
setInterval(() => { if (!ws || ws.readyState !== 1) return; const t0 = performance.now(); fetch('/ping?x=' + Math.random(), { cache: 'no-store' }).then(r => r.text()).then(() => { const v = performance.now() - t0; edgeMs = edgeMs ? edgeMs * 0.6 + v * 0.4 : v; }).catch(() => {}); }, 3000);
setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', c: performance.now() })); }, 1000);

// rope: same rule as the server (a neighbour farther than the rope pulls me back by half the excess), measured against where I see the neighbour
function nhAt(id, t) {
  const H = nh[id]; if (!H || !H.length) return null;
  if (t <= H[0].t) return H[0];
  for (let i = H.length - 1; i > 0; i--) if (H[i - 1].t <= t) { const p = H[i - 1], q = H[i], f = q.t === p.t ? 0 : (t - p.t) / (q.t - p.t); return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f }; }
  return H[H.length - 1];
}
function ropeClamp(dt) {
  if (window.__noClamp || !snap || !pred) return;
  const al = snap.p.filter(a => a[3]); const i = al.findIndex(a => a[0] === me); if (i < 0) return;
  const t = performance.now() - rtt; // where the neighbour was when the server last saw us
  const cap = 900 * (dt || 1 / 120); // never move the local player more than this in one step
  for (const j of [i - 1, i + 1]) {
    const o = al[j]; if (!o) continue; const v = view[o[0]]; if (!v || v.x === undefined) continue;
    const rp = nhAt(o[0], t) || v;
    const dx = rp.x - pred.x, dy = rp.y - pred.y, d = Math.hypot(dx, dy);
    if (d > LV.rope) {
      const ex = Math.min((d - LV.rope) / 2, cap), nx = dx / d, ny = dy / d, ox = pred.x, oy = pred.y;
      window.__clampMax = Math.max(window.__clampMax || 0, ex); window.__clampN = (window.__clampN || 0) + 1;
      pred.x += nx * ex; if (hits(pred.x, pred.y)) pred.x = ox;
      pred.y += ny * ex; if (hits(pred.x, pred.y)) pred.y = oy;
    }
  }
}
function resize() { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; }
addEventListener('resize', resize); resize();

const qs = new URLSearchParams(location.search);
if (qs.get('room')) $('room').value = qs.get('room').toUpperCase();
$('name').value = qs.get('name') || localStorage.getItem('rt_name') || '';

function connect(create) {
  const name = $('name').value.trim() || 'لاعب';
  try { localStorage.setItem('rt_name', name); } catch (e) {}
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(proto + '://' + location.host + '/ws');
  ws.onopen = () => ws.send(JSON.stringify({ t: 'join', create, name, room: $('room').value }));
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.t === 'error') { $('err').textContent = m.msg; ws.close(); }
    else if (m.t === 'welcome') {
      LV = m.level; me = m.id; roomCode = m.room; RTVoice.init(o => ws.send(JSON.stringify(o)), me);
      $('lobby').style.display = 'none'; $('hud').style.display = 'flex'; $('help').style.display = 'block';
      $('roomPill').textContent = 'الغرفة: ' + roomCode + ' · ' + (LV.idx + 1) + '/' + LV.count + ' ' + LV.name;
      history.replaceState(null, '', '?room=' + roomCode);
      requestAnimationFrame(loop);
    } else if (m.t === 'rtc') { RTVoice.onSignal(m); }
    else if (m.t === 'pong') { const r = performance.now() - m.c; rtt = rtt * 0.6 + r * 0.4; }
    else if (m.t === 'level') { LV = m.level; $('roomPill').textContent = 'الغرفة: ' + roomCode + ' · ' + (LV.idx + 1) + '/' + LV.count + ' ' + LV.name; pred = null; doorOpen = {}; platesP = ''; view = {}; }
    else if (m.t === 'roster') { roster = {}; m.players.forEach(p => roster[p.id] = p); RTVoice.sync(m.players.filter(p => !p.bot).map(p => p.id)); }
    else if (m.t === 'state') { snap = m; doorOpen = {}; m.d.forEach(d => doorOpen[d] = 1); platesP = m.pl;
      for (const a of m.p) { const v = view[a[0]] || (view[a[0]] = { x: a[1], y: a[2], sq: 0 });
        v.tx = a[1]; v.ty = a[2]; v.alive = a[3]; v.pull = a[4]; v.vx = a[5]; v.g = a[6];
        if (a[0] !== me) { const H = nh[a[0]] || (nh[a[0]] = []); H.push({ t: performance.now(), x: a[1], y: a[2] }); while (H.length > 90) H.shift(); }
        if (a[0] === me) { reconcile(a); } }
      const ids = new Set(m.p.map(a => a[0])); for (const k in view) if (!ids.has(+k)) delete view[k];
      $('statPill').textContent = '🔖 ' + VER + ' · 🏃 ' + Math.round(LV.phys.SPEED) + ' · 👥 ' + m.p.length + ' لاعبين · ⏱ ' + m.time + 'ث · 💀 ' + m.deaths + ' · 📶 ' + Math.round(rtt) + 'ms · 📊 ' + Math.round(fps);
      $('banner').style.display = m.fin ? 'block' : 'none';
    }
  };
  ws.onerror = () => { if (!LV) $('err').textContent = 'مش قادر أتصل بالسيرفر (WebSocket فشل). السيرفر مش شغال أو الاتصال مقفول.'; };
  ws.onclose = () => { if (!LV && !$('err').textContent) $('err').textContent = 'الاتصال بالسيرفر اتقفل قبل ما يبدأ. جرب تاني.'; if (LV) { $('banner').style.display = 'block'; $('banner').textContent = 'الاتصال اتقطع - اعمل ريفريش'; } };
}
$('create').onclick = () => connect(true);
$('join').onclick = () => { if (!$('room').value) { $('err').textContent = 'اكتب كود الغرفة'; return; } connect(false); };
$('copy').onclick = () => { const u = location.origin + '/?room=' + roomCode; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => $('copy').textContent = '✅ اتنسخ', () => prompt('انسخ اللينك', u)); };

$('mic').onclick = async () => {
  try { const on = await RTVoice.toggle(); $('mic').textContent = on ? '🎤 الصوت شغال' : '🔇 الصوت مقفول'; $('mic').style.background = on ? '#b6f5c1' : '#fff'; }
  catch (e) { $('mic').textContent = '🚫 الميكروفون مش متاح'; }
};
$('restart').onclick = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'restart' })); };
$('addbot').onclick = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'bot', op: 'add' })); };
$('rmbot').onclick = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'bot', op: 'remove' })); };
function sendInput() {
  if (!ws || ws.readyState !== 1 || !LV) return;
  ws.send(JSON.stringify({ t: 'input', l: keys.ArrowLeft || keys.KeyA, r: keys.ArrowRight || keys.KeyD,
    j: keys.ArrowUp || keys.KeyW || keys.Space, pull: keys.ShiftLeft || keys.ShiftRight || keys.KeyE }));
}
addEventListener('keydown', e => { if (document.activeElement.tagName === 'INPUT') return; if (e.code === 'KeyR' && ws && ws.readyState === 1 && LV) { ws.send(JSON.stringify({ t: 'restart' })); return; } if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault(); if (!keys[e.code]) { keys[e.code] = 1; sendInput(); } });
addEventListener('keyup', e => { keys[e.code] = 0; sendInput(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; sendInput(); });
setInterval(sendInput, 100);

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function outlineFill(fill, lw = 3) { ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = OUT; ctx.lineJoin = 'round'; ctx.stroke(); }
function cloud(x, y, s) { ctx.beginPath(); ctx.arc(x, y, 30 * s, 0, 7); ctx.arc(x + 32 * s, y - 14 * s, 38 * s, 0, 7); ctx.arc(x + 70 * s, y, 30 * s, 0, 7); ctx.rect(x, y, 70 * s, 30 * s); ctx.fillStyle = '#fff'; ctx.fill(); }

function drawBackground(W, H, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#5ec4ff'); g.addColorStop(1, '#d6f3ff');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun
  ctx.beginPath(); ctx.arc(W - 120, 100, 50, 0, 7); ctx.fillStyle = '#ffe45e'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = OUT; ctx.stroke();
  // far hills
  for (const [par, col, hgt, off] of [[0.15, '#9be38c', 200, 0], [0.3, '#6fcf6a', 140, 300]]) {
    ctx.fillStyle = col; ctx.strokeStyle = OUT; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W + 40; x += 40) { const wx = x + camX * par + off; ctx.lineTo(x, H - hgt - 40 * Math.sin(wx / 160) - 25 * Math.sin(wx / 57)); }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  for (let i = 0; i < 8; i++) { const x = ((i * 380 - camX * 0.1 + t * 8) % (W + 500) + W + 500) % (W + 500) - 200; cloud(x, 90 + (i % 3) * 60, 0.8 + (i % 2) * 0.4); }
}

function drawTiles(T, W, H) {
  const wb = LV.H * T - camY; if (wb < H) { ctx.fillStyle = '#b97a45'; ctx.fillRect(0, wb, W, H - wb + 2); ctx.strokeStyle = OUT; ctx.lineWidth = 3; }
  const x1 = Math.max(0, Math.floor(camX / T) - 1), x2 = Math.min(LV.W - 1, Math.ceil((camX + W) / T) + 1);
  for (let y = 0; y < LV.H; y++) for (let x = x1; x <= x2; x++) {
    const c = LV.rows[y][x]; const px = x * T - camX, py = y * T - camY;
    if (c === '#') {
      const above = y > 0 && LV.rows[y - 1][x] === '#';
      ctx.fillStyle = (x + y) % 2 ? '#b97a45' : '#c4854c'; ctx.fillRect(px, py, T + 1, T + 1);
      if (!above) { ctx.fillStyle = '#5fd35a'; ctx.fillRect(px, py, T + 1, 10); ctx.fillStyle = '#46b044'; ctx.fillRect(px, py + 8, T + 1, 4); }
      ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.arc(px + 9, py + 20, 3, 0, 7); ctx.arc(px + 23, py + 14, 2.5, 0, 7); ctx.fill();
    } else if (c === '^') {
      ctx.beginPath(); ctx.moveTo(px + 2, py + T); ctx.lineTo(px + T / 2, py + 6); ctx.lineTo(px + T - 2, py + T); ctx.closePath(); outlineFill('#e8e8f0');
      ctx.beginPath(); ctx.moveTo(px + 10, py + T - 2); ctx.lineTo(px + T / 2, py + 14); ctx.lineTo(px + T / 2 + 2, py + T - 2); ctx.fillStyle = '#fff'; ctx.fill();
    }
  }
  // outline on tile edges (cartoon look): draw dark line on exposed top edges
  ctx.strokeStyle = OUT; ctx.lineWidth = 3; ctx.beginPath();
  for (let y = 0; y < LV.H; y++) for (let x = x1; x <= x2; x++) if (LV.rows[y][x] === '#') {
    const px = x * T - camX, py = y * T - camY;
    if (y === 0 || LV.rows[y - 1][x] !== '#') { ctx.moveTo(px, py); ctx.lineTo(px + T, py); }
    if (x > 0 && LV.rows[y][x - 1] !== '#') { ctx.moveTo(px, py); ctx.lineTo(px, py + T); }
    if (x < LV.W - 1 && LV.rows[y][x + 1] !== '#') { ctx.moveTo(px + T, py); ctx.lineTo(px + T, py + T); }
    if (y < LV.H - 1 && LV.rows[y + 1][x] !== '#') { ctx.moveTo(px, py + T); ctx.lineTo(px + T, py + T); }
  }
  ctx.stroke();
}
const GCOL = { A: '#ff5a5f', B: '#3fa7ff', C: '#b36bff', D: '#ffd23f', E: '#4cd964', F: '#ff9a3c', G: '#2ee6d6', H: '#ff7ac8' };
function drawObjects(T, t) {
  // checkpoints
  LV.checkpoints.forEach((c, i) => {
    if (i === 0) return; const px = c.x * T - camX, py = LV.G * T - camY; const on = snap && snap.cp >= i;
    ctx.strokeStyle = OUT; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 70); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px, py - 70); ctx.lineTo(px + 38, py - 58 + Math.sin(t * 5 + i) * 3); ctx.lineTo(px, py - 46); ctx.closePath(); outlineFill(on ? '#4cd964' : '#ccc');
  });
  // finish
  { const px = (LV.finish.x1 + 8) * T - camX, py = LV.G * T - camY;
    ctx.strokeStyle = OUT; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 120); ctx.stroke();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { ctx.fillStyle = (r + c) % 2 ? '#222' : '#fff'; ctx.fillRect(px + c * 14, py - 120 + r * 14, 14, 14); }
    ctx.lineWidth = 3; ctx.strokeRect(px, py - 120, 56, 42);
    ctx.font = 'bold 26px Trebuchet MS'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.strokeStyle = OUT; ctx.lineWidth = 5; ctx.strokeText('FINISH', px + 28, py - 136); ctx.fillText('FINISH', px + 28, py - 136); }
  // plates
  LV.plates.forEach((p, i) => {
    const on = platesP[i] === '1', px = p.x * T - camX + 2, py = LV.G * T - camY - (on ? 4 : 10);
    rr(px, py, T - 4, on ? 4 : 10, 4); outlineFill(GCOL[p.group], 3);
  });
  // doors
  LV.doors.forEach(d => {
    const px = d.x * T - camX, py = d.y * T - camY, open = doorOpen[d.id];
    const h = open ? 10 : d.h * T;
    const y = open ? py + d.h * T - 10 : py;
    rr(px + 2, y, d.w * T - 4, h, 6); outlineFill(open ? 'rgba(255,255,255,.5)' : '#d9a066', 3);
    if (!open) { ctx.fillStyle = GCOL[d.group]; for (let k = 0; k < d.h; k++) { ctx.beginPath(); ctx.arc(px + T / 2, py + k * T + T / 2, 6, 0, 7); ctx.fill(); ctx.stroke(); } }
  });
}

function drawRope(order, T) {
  for (let i = 0; i < order.length - 1; i++) {
    const a = order[i], b = order[i + 1];
    const ax = a.x + PW / 2 - camX, ay = a.y + PH / 2 - camY, bx = b.x + PW / 2 - camX, by = b.y + PH / 2 - camY;
    const d = Math.hypot(bx - ax, by - ay), slack = Math.max(0, LV.rope - d);
    const mx = (ax + bx) / 2, my = (ay + by) / 2 + slack * 0.5;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by);
    ctx.lineCap = 'round'; ctx.strokeStyle = OUT; ctx.lineWidth = 10; ctx.stroke();
    ctx.strokeStyle = (a.pull || b.pull) ? '#ffd23f' : '#e0b070'; ctx.lineWidth = 5; ctx.stroke();
    ctx.setLineDash([4, 7]); ctx.strokeStyle = 'rgba(120,70,20,.6)'; ctx.lineWidth = 5; ctx.stroke(); ctx.setLineDash([]);
  }
}
function drawPlayer(v, info, isMe, t) {
  const cx = v.x + PW / 2 - camX, bot = v.y + PH - camY;
  const air = !v.g; const stretch = air ? 1.12 : 1, squash = air ? 0.9 : 1;
  const w = 34 * squash, h = 34 * stretch;
  const bob = !air && Math.abs(v.vx) > 20 ? Math.sin(t * 20) * 2 : 0;
  ctx.save(); ctx.translate(cx, bot + bob);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.beginPath(); ctx.ellipse(0, 1, 15, 4, 0, 0, 7); ctx.fill();
  // feet
  const stepx = !air && Math.abs(v.vx) > 20 ? Math.sin(t * 20) * 5 : 0;
  ctx.fillStyle = OUT; ctx.beginPath(); ctx.ellipse(-8 + stepx, -3, 7, 5, 0, 0, 7); ctx.ellipse(8 - stepx, -3, 7, 5, 0, 0, 7); ctx.fill();
  // body
  rr(-w / 2, -h - 2, w, h, 16); outlineFill(info.color, 4);
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(-6, -h + 8, 6, 4, -0.5, 0, 7); ctx.fill();
  // eyes
  const dir = v.vx > 20 ? 1 : v.vx < -20 ? -1 : 0, ey = -h * 0.62;
  for (const ex of [-6, 7]) { ctx.beginPath(); ctx.ellipse(ex + dir * 1.5, ey, 5.5, 7, 0, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = OUT; ctx.stroke();
    ctx.beginPath(); ctx.arc(ex + dir * 3.5, ey + 1, 2.8, 0, 7); ctx.fillStyle = OUT; ctx.fill(); }
  // mouth
  ctx.strokeStyle = OUT; ctx.lineWidth = 2.5; ctx.beginPath();
  if (v.pull) { ctx.arc(1, -h * 0.25, 4, 0, 7); ctx.fillStyle = OUT; ctx.fill(); } else { ctx.arc(1, -h * 0.33, 5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
  // hands holding rope
  ctx.fillStyle = info.color; ctx.lineWidth = 3;
  for (const hx of [-w / 2, w / 2]) { ctx.beginPath(); ctx.arc(hx, -h * 0.35 + (v.pull ? -6 : 0), 5, 0, 7); outlineFill(info.color, 3); }
  ctx.restore();
  // name
  ctx.font = 'bold 14px Trebuchet MS'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = OUT; ctx.fillStyle = '#fff';
  const ny = bot - 52; ctx.strokeText((isMe ? '▼ ' : '') + info.name, cx, ny); ctx.fillText((isMe ? '▼ ' : '') + info.name, cx, ny);
  if (window.RTVoice && RTVoice.speaking(info.id)) { ctx.font = '20px sans-serif'; ctx.fillText('🔊', cx + ctx.measureText(info.name).width / 2 + 14, ny + 2); }
}

function drawVersionTag() {
  const label = VER + ' · سرعة ' + (LV && LV.phys ? Math.round(LV.phys.SPEED) : '?');
  ctx.save();
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); // screen space, so it always sits in the corner
  ctx.font = 'bold 15px Trebuchet MS'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(label).width + 22, h = 26, x = 12, y = innerHeight - 46;
  rr(x, y, w, h, 9); ctx.fillStyle = '#ff7a1a'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = OUT; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.fillText(label, x + 11, y + h / 2 + 1);
  ctx.restore();
}
let lastT = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const t = now / 1000, dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  fpsN++; const fel = now - fpsT; if (fel > 500) { fps = fpsN * 1000 / fel; fpsN = 0; fpsT = now; }
  const W = cv.width, H = cv.height;
  zoom = Math.max(1.1, Math.min(3.0, innerHeight / 380)) * devicePixelRatio;
  const vw = W / zoom, vh = H / zoom;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  if (pred && LV.phys) {
    let rem = dt; while (rem > 0) { const h = Math.min(rem, 1 / 120); predStep(h); ropeClamp(h);
      if (pred.og && (pend.x || pend.y)) { const k = Math.min(1, h * 10); applyCorr(pend.x * k, pend.y * k, 4); window.__pendApply = (window.__pendApply || 0) + 1;
        pend.x *= 1 - k; pend.y *= 1 - k; if (Math.hypot(pend.x, pend.y) < 0.4) { pend.x = 0; pend.y = 0; } }
      rem -= h; }
    hist.push({ t: performance.now(), x: pred.x, y: pred.y }); while (hist.length > 1 && hist[0].t < performance.now() - 3000) hist.shift();
  }
  for (const k in view) { const v = view[k]; if (v.tx === undefined) continue; if (+k === me && pred) { v.x = pred.x; v.y = pred.y; v.vx = pred.vx; v.g = pred.og ? 1 : 0; continue; } const f = 1 - Math.pow(0.0005, dt); v.x += (v.tx - v.x) * f; v.y += (v.ty - v.y) * f; }
  const T = LV.TILE;
  const ids = snap ? snap.p.map(a => a[0]) : [];
  const alive = ids.map(id => view[id]).filter(v => v && v.alive);
  const focus = alive.length ? alive : Object.values(view);
  if (focus.length) {
    let minX = 1e9, maxX = -1e9, sy = 0; focus.forEach(v => { minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); sy += v.y; });
    // keep ME centred (a friend's correction must not shake the screen), with a light pull toward the group
    const mv = pred, groupX = (minX + maxX) / 2;
    const targetX = mv ? mv.x - vw * 0.45 + (groupX - mv.x) * 0.25 : groupX - vw / 2 + 40;
    const targetY = (mv ? mv.y : sy / focus.length) - vh * 0.55;
    camX += (targetX - camX) * Math.min(1, dt * 6);
    if (Math.abs(targetY - camY) > 6) camY += (targetY - camY) * Math.min(1, dt * 4);
    camX = Math.max(0, Math.min(LV.W * T - vw, camX)); camY = Math.max(-100, Math.min(LV.H * T - vh + 40, camY));
  }
  drawBackground(vw, vh, t);
  drawTiles(T, vw, vh);
  drawObjects(T, t);
  const order = ids.map(id => view[id] && Object.assign(view[id], { id })).filter(v => v && v.alive);
  drawRope(order, T);
  ids.forEach(id => { const v = view[id]; if (v && v.alive && roster[id]) drawPlayer(v, roster[id], id === me, t); });
  drawVersionTag();
  // dead markers
  ids.forEach(id => { const v = view[id]; if (v && !v.alive && roster[id] && id === me) { ctx.font = 'bold 28px Trebuchet MS'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.strokeStyle = OUT; ctx.lineWidth = 6; ctx.strokeText('اتخبطت! هترجع حالًا', vw / 2, vh / 2); ctx.fillText('اتخبطت! هترجع حالًا', vw / 2, vh / 2); } });
}
window.__rt = { get snap() { return snap; }, keys, dbgX: () => pred && Math.round(pred.x), dbgY: () => pred && pred.y, get rtt() { return rtt; } };
})();
