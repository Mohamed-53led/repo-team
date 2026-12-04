// Cloudflare Workers host (free plan, no card). One Durable Object holds all rooms and runs the game loop.
import { DurableObject } from 'cloudflare:workers';
import core from './core.js';

export class GameHub extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.count = 0; this.timer = null; }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const client = pair[0], server = pair[1];
    server.accept();
    const h = {};
    const ws = { readyState: 1, send: d => { try { server.send(d); } catch (e) {} }, on: (ev, fn) => { h[ev] = fn; } };
    this.count++;
    if (!this.timer) this.timer = setInterval(() => { try { core.tick(1 / 60); } catch (e) { console.log('tick error', e && e.message); } }, 1000 / 60);
    core.onConnect(ws);
    let closed = false;
    const done = () => {
      if (closed) return; closed = true; ws.readyState = 3;
      try { h.close && h.close(); } catch (e) {}
      if (--this.count <= 0) { this.count = 0; clearInterval(this.timer); this.timer = null; }
    };
    server.addEventListener('message', e => { try { h.message && h.message(typeof e.data === 'string' ? e.data : ''); } catch (err) { console.log('msg error', err && err.message); } });
    server.addEventListener('close', done);
    server.addEventListener('error', done);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') return env.HUB.get(env.HUB.idFromName('main')).fetch(request);
    return env.ASSETS.fetch(request);
  },
};
