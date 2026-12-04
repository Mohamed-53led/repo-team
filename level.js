// Level definition. Tile = 32px. Ground top row = G.
const TILE = 32, W = 212, H = 22, G = 16;

function buildField() {
  const grid = [];
  for (let y = 0; y < H; y++) grid.push(new Array(W).fill(' '));
  const fill = (x1, y1, x2, y2, c) => { for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) grid[y][x] = c; };
  fill(0, G, W - 1, H - 1, '#');
  const hole = (x1, x2) => fill(x1, G, x2, H - 1, ' ');
  // left boundary wall
  fill(0, 0, 0, H - 1, '#');
  fill(W - 1, 0, W - 1, H - 1, '#');

  // A: first gap
  hole(14, 17);
  // C: wall 4 tall (needs a head boost, then haul)
  fill(58, G - 4, 60, G - 1, '#');
  // D: stepping stones over a long pit
  hole(70, 90);
  fill(74, G, 75, G, '#'); fill(80, G, 81, G, '#'); fill(86, G, 87, G, '#');
  // spike gauntlet
  fill(136, G - 1, 139, G - 1, '^');
  fill(144, G - 1, 147, G - 1, '^');
  // F: tall wall with a ledge
  fill(160, G - 6, 162, G - 1, '#');
  fill(157, G - 3, 159, G - 3, '#');

  const rows = grid.map(r => r.join(''));
  const doors = [
    { id: 'd1', group: 'A', x: 33, y: G - 5, w: 1, h: 5, need: 1, latch: false },
    { id: 'd2', group: 'B', x: 111, y: G - 6, w: 1, h: 6, need: 2, latch: false },
    { id: 'd3', group: 'C', x: 182, y: G - 6, w: 1, h: 6, need: 3, latch: true },
  ];
  const plates = [
    { x: 30, group: 'A' }, { x: 36, group: 'A' },
    { x: 106, group: 'B' }, { x: 108, group: 'B' }, { x: 114, group: 'B' }, { x: 116, group: 'B' },
    { x: 172, group: 'C' }, { x: 174, group: 'C' }, { x: 176, group: 'C' },
  ];
  const walls = [
    { x1: 58, x2: 60, top: G - 4, base: 56.4 },
    { x1: 160, x2: 162, top: G - 6, base: 156.4, ledge: { x1: 157, x2: 159, top: G - 3 } },
  ];
  const checkpoints = [3, 22, 40, 64, 93, 128, 166].map(x => ({ x }));
  return {
    name: 'الحقل', TILE, W, H, G, rows, doors, plates, checkpoints, walls,
    spawn: { x: 3, y: G - 2 },
    finish: { x1: 192, x2: 208 },
  };
}

// Generated levels: a list of steps placed left to right.
function compose(name, steps) {
  const W2 = steps.reduce((s, st) => s + ({ flat: st[1], gap: st[1], wall: 3, spikes: st[1], stones: 19, door1: 7, door2: 11, door3: 11, tall: 6, finish: 0 }[st[0]] || 0), 0) + 30;
  const grid = [];
  for (let y = 0; y < H; y++) grid.push(new Array(W2).fill(' '));
  const fill = (x1, y1, x2, y2, c) => { for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) grid[y][x] = c; };
  fill(0, G, W2 - 1, H - 1, '#'); fill(0, 0, 0, H - 1, '#'); fill(W2 - 1, 0, W2 - 1, H - 1, '#');
  const hole = (a, b) => fill(a, G, b, H - 1, ' ');
  const doors = [], plates = [], walls = [], cps = [3];
  const groups = 'ABCDEFGH'; let gi = 0, x = 4, finish = null;
  for (const st of steps) {
    const k = st[0];
    if (k === 'flat') x += st[1];
    else if (k === 'gap') { hole(x, x + st[1] - 1); x += st[1]; }
    else if (k === 'wall') { fill(x, G - st[1], x + 2, G - 1, '#'); walls.push({ x1: x, x2: x + 2, top: G - st[1], base: x - 1.6 }); x += 3; }
    else if (k === 'spikes') { fill(x, G - 1, x + st[1] - 1, G - 1, '^'); x += st[1]; }
    else if (k === 'stones') { hole(x, x + 18); fill(x + 4, G, x + 5, G, '#'); fill(x + 10, G, x + 11, G, '#'); fill(x + 16, G, x + 17, G, '#'); x += 19; }
    else if (k === 'door1') { const g = groups[gi++]; doors.push({ id: 'd' + doors.length, group: g, x: x + 3, y: G - 5, w: 1, h: 5, need: 1, latch: false }); plates.push({ x, group: g }, { x: x + 6, group: g }); x += 7; }
    else if (k === 'door2') { const g = groups[gi++]; doors.push({ id: 'd' + doors.length, group: g, x: x + 5, y: G - 6, w: 1, h: 6, need: 2, latch: false }); plates.push({ x, group: g }, { x: x + 2, group: g }, { x: x + 8, group: g }, { x: x + 10, group: g }); x += 11; }
    else if (k === 'door3') { const g = groups[gi++]; doors.push({ id: 'd' + doors.length, group: g, x: x + 10, y: G - 6, w: 1, h: 6, need: 3, latch: true }); plates.push({ x, group: g }, { x: x + 2, group: g }, { x: x + 4, group: g }); x += 11; }
    else if (k === 'tall') { fill(x, G - 3, x + 2, G - 3, '#'); fill(x + 3, G - 6, x + 5, G - 1, '#'); walls.push({ x1: x + 3, x2: x + 5, top: G - 6, base: x - 0.6, ledge: { x1: x, x2: x + 2, top: G - 3 } }); x += 6; }
    else if (k === 'finish') { finish = { x1: x + 2, x2: x + 14 }; }
    if (k !== 'flat' && k !== 'finish') cps.push(x + 2);
  }
  const rows = grid.map(r => r.join('')).map(r => r);
  const kept = []; for (const c of cps) if (!kept.length || c - kept[kept.length - 1] >= 18) kept.push(c); const cpList = kept.map(c => ({ x: c }));
  return { name, TILE, W: W2, H, G, rows, doors, plates, checkpoints: cpList, walls, spawn: { x: 3, y: G - 2 }, finish };
}
const LEVEL_DEFS = [
  () => buildField(),
  () => compose('الجبل', [['flat', 8], ['gap', 4], ['flat', 6], ['wall', 4], ['flat', 6], ['spikes', 4], ['flat', 4], ['gap', 4], ['flat', 4], ['spikes', 4], ['flat', 6], ['door1'], ['flat', 8], ['wall', 4], ['flat', 8], ['stones'], ['flat', 6], ['door2'], ['flat', 8], ['tall'], ['flat', 8], ['door3'], ['flat', 8], ['finish']]),
  () => compose('القمة', [['flat', 6], ['door1'], ['flat', 6], ['tall'], ['flat', 6], ['wall', 4], ['flat', 5], ['wall', 4], ['flat', 6], ['stones'], ['flat', 4], ['door2'], ['flat', 6], ['spikes', 4], ['flat', 3], ['spikes', 4], ['flat', 5], ['tall'], ['flat', 6], ['door2'], ['flat', 5], ['door3'], ['flat', 6], ['stones'], ['flat', 6], ['door3'], ['flat', 8], ['finish']]),
];
function buildLevel(i) { return LEVEL_DEFS[i % LEVEL_DEFS.length](); }
module.exports = { buildLevel, LEVEL_COUNT: LEVEL_DEFS.length, TILE };
