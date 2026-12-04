// Simple bot brain. Bots follow the leader, jump at gaps/walls/spikes, and hold plates for doors.
const PW = 24, PH = 28;
function makeAI(LEVEL, solidAt, room) {
  const T = LEVEL.TILE;
  const none = () => ({ l: 0, r: 0, j: 0, pull: 0 });
  function groundAhead(p, ax) {
    const ty = Math.floor((p.y + PH + 2) / T);
    for (let y = ty; y <= ty + 1; y++) if (solidAt(room, ax, y)) return true;
    return false;
  }
  function spikeAhead(ax) { for (let y = LEVEL.G - 2; y <= LEVEL.G; y++) if (y >= 0 && y < LEVEL.H && LEVEL.rows[y][ax] === '^') return true; return false; }
  function goTo(p, tx, hold) {
    const cx = (p.x + PW / 2) / T, dx = tx - cx, inp = none();
    const dead = hold ? 0.12 : 0.5;
    if (dx > dead) inp.r = 1; else if (dx < -dead) inp.l = 1;
    const dir = inp.r ? 1 : inp.l ? -1 : 0;
    if (dir && p.onGround) {
      const ax = Math.floor(cx + dir * 0.55);
      if (!groundAhead(p, ax) || spikeAhead(ax)) inp.j = 1;
      if (Math.abs(p.vx) < 10) inp.j = 1; // blocked
    }
    // target is well above: keep trying to hop
    if (dir && Math.abs(dx) < 4 && p.onGround && p.ty !== undefined && p.ty < (p.y / T) - 2) inp.j = 1;
    return inp;
  }
  return { goTo, none };
}

function thinkBots(room, LEVEL, solidAt) {
  const bots = room.players.filter(p => (p.bot || p.auto) && p.alive);
  if (!bots.length) return;
  const T = LEVEL.TILE, ai = makeAI(LEVEL, solidAt, room);
  const alive = room.players.filter(p => p.alive);
  const humans = alive.filter(p => !p.bot && !p.auto);
  const autos = alive.filter(p => p.auto);
  const lead = (humans.length ? humans : autos.length ? autos : alive).reduce((a, b) => (b.x > a.x ? b : a), alive[0]);
  const n = room.players.length;
  const nb = room.players.filter(p => p.bot).length;
  const botsSorted = room.players.filter(p => p.bot).sort((a, b) => a.id - b.id);
  const aliveBots = botsSorted.filter(p => p.alive);
  // next door not yet passed
  let door = LEVEL.doors.find(d => !alive.every(p => p.x / T > d.x + 1.5));
  const wall = LEVEL.walls.find(w => !alive.every(p => p.x / T > w.x2 + 1));
  const plan = new Map(); // bot -> {tx, hold}
  const wallFirst = wall && (!door || wall.x1 < door.x);
  if (wallFirst) {
    const feet = p => p.y + PH;
    const onTop = p => p.x / T >= wall.x1 - 0.2 && feet(p) <= wall.top * T + 4;
    const aliveB = aliveBots;
    const baseBot = aliveB[0], climber = aliveB[1];
    const tops = aliveB.filter(onTop);
    const allUp = alive.every(p => onTop(p) || p.x / T > wall.x2 + 0.5);
    aliveB.forEach((b, i) => {
      if (allUp) return; // everybody is up: follow the lead again
      if (onTop(b)) { plan.set(b, { tx: b.x / T + (b.x / T - (wall.x1 + 0.4)), hold: true, pull: true, still: true }); return; }
      if (b === baseBot && !tops.length) { plan.set(b, { tx: wall.base, hold: true }); return; }
      if (b === climber && !tops.length) {
        const ready = alive.some(q => q !== b && Math.abs(q.x / T - wall.base) < 1.0 && q.onGround && q.y + PH >= LEVEL.G * T - 2);
        const lg = wall.ledge;
        const onLedge = lg && b.x / T >= lg.x1 - 0.2 && b.x / T <= lg.x2 + 0.2 && feet(b) <= lg.top * T + 4;
        if (onLedge) { plan.set(b, { climb: true }); return; }
        const runStart = wall.base - 4;
        if (!ready) { plan.set(b, { tx: runStart, hold: false }); return; }
        if (b.climbing || Math.abs(b.x / T - runStart) < 0.8) { b.climbing = true; plan.set(b, { climb: true }); }
        else plan.set(b, { tx: runStart, hold: false });
        return;
      }
      if (tops.length) plan.set(b, { climb: true, push: true });
      else plan.set(b, { tx: wall.base - 0.8 - i * 0.5, hold: false });
    });
    if (!tops.length && climber) { /* keep others waiting at base */ }
    door = null;
  }
  if (door && !wallFirst && lead.x / T > door.x - 22) {
    const open = !!room.doorOpen[door.id];
    let need = Math.max(0, Math.min(door.need, n - 1));
    if (!door.latch && nb > 0) need = Math.min(need, Math.max(1, Math.floor(nb / 2)));
    const near = LEVEL.plates.filter(p => p.group === door.group && p.x < door.x);
    const far = LEVEL.plates.filter(p => p.group === door.group && p.x > door.x);
    const holders = aliveBots.slice(0, need);
    const passers = aliveBots.slice(need);
    const farHolders = door.latch ? [] : passers.slice(0, need);
    const farPressed = LEVEL.plates.reduce((c, p, i) => c + (p.group === door.group && p.x > door.x && p.pressed ? 1 : 0), 0);
    const holdersPast = holders.every(h => h.x / T > door.x + 1.5);
    holders.forEach((h, i) => {
      if (door.latch) { if (!open) plan.set(h, { tx: near[i % near.length].x + 0.5, hold: true }); }
      else if (!(farPressed >= need && open) && !holdersPast) plan.set(h, { tx: near[i % near.length].x + 0.5, hold: true });
      // else released: follows lead
    });
    if (!door.latch && open && far.length) farHolders.forEach((f, i) => {
      if (!holdersPast || f.x / T < door.x + 1) plan.set(f, { tx: far[i % far.length].x + 0.5, hold: true });
    });
    // passers who are not far holders wait close to the door on the near side until it opens
    if (!open) passers.forEach((p, i) => { if (!plan.has(p)) plan.set(p, { tx: Math.min(door.x - 1.5 - i * 0.7, lead.x / T), hold: false }); });
  }
  bots.forEach((b, k) => {
    let inp;
    const pl = plan.get(b);
    if (pl && pl.climb) { inp = { l: 0, r: 1, j: 1, pull: 0 }; }
    else if (pl && pl.pull) { inp = { l: 0, r: 0, j: 0, pull: 1 }; }
    else if (b.auto) { const tx = door && !room.doorOpen[door.id] ? door.x - 1.5 : LEVEL.finish.x1 + 4; inp = ai.goTo(b, tx, false); }
    else if (pl) inp = ai.goTo(b, pl.tx, pl.hold);
    else {
      const idx = aliveBots.indexOf(b);
      let tx = lead.x / T + (b === lead ? 0 : -0.8 - idx * 0.7);
      if (door && !room.doorOpen[door.id]) tx = Math.min(tx, door.x - 1.2 - idx * 0.6);
      inp = ai.goTo(b, tx, false);
    }
    b.input = inp;
    if (process.env.DBG && room.tick % 240 === 0) console.log('DBG', b.id, b.auto ? 'auto' : 'bot', Math.round(b.x/32*10)/10, JSON.stringify(inp), pl ? JSON.stringify(pl) : '-', 'door', door && door.id, door && room.doorOpen[door.id], 'wallFirst', wallFirst, b.onGround, Math.round(b.vx));
  });
}
module.exports = { thinkBots };
