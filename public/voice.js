// Voice chat: WebRTC mesh. Signaling goes through the game WebSocket ({t:'rtc'}).
(() => {
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
let send = null, myId = 0, local = null, micOn = false;
const peers = {}, level = {}, audioEls = {};
let actx = null;
function ctxA() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; }
function watch(id, stream) {
  try { const a = ctxA(), src = a.createMediaStreamSource(stream), an = a.createAnalyser(); an.fftSize = 512; src.connect(an); level[id] = an; } catch (e) {}
}
function mk(id) {
  const pc = new RTCPeerConnection(ICE);
  const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
  const P = { pc, tr, id, polite: myId > id, making: false, queue: [] };
  if (local) tr.sender.replaceTrack(local.getAudioTracks()[0]).catch(() => {});
  pc.ontrack = e => {
    const s = e.streams[0] || new MediaStream([e.track]);
    let el = audioEls[id]; if (!el) { el = audioEls[id] = new Audio(); el.autoplay = true; }
    el.srcObject = s; el.play().catch(() => {}); watch(id, s);
  };
  pc.onicecandidate = e => { if (e.candidate) send({ t: 'rtc', to: id, data: { c: e.candidate } }); };
  pc.onnegotiationneeded = async () => {
    if (myId > id) return; // lower id always makes the offer, so offers never collide
    try { P.making = true; await pc.setLocalDescription(); send({ t: 'rtc', to: id, data: { d: pc.localDescription } }); }
    catch (e) { console.log('neg err', e.message); } finally { P.making = false; }
  };
  peers[id] = P; return P;
}
function onSignal(m) {
  const P = peers[m.from] || mk(m.from);
  P.chain = (P.chain || Promise.resolve()).then(() => handle(P, m.data)).catch(e => console.log('handle err', e.message));
}
async function handle(P, d) {
  const pc = P.pc, id = P.id;
  if (d.d) {
    await pc.setRemoteDescription(d.d);
    for (const c of P.queue.splice(0)) { try { await pc.addIceCandidate(c); } catch (e) {} }
    if (d.d.type === 'offer') { await pc.setLocalDescription(); send({ t: 'rtc', to: id, data: { d: pc.localDescription } }); }
  } else if (d.c) {
    if (!pc.remoteDescription) P.queue.push(d.c); else { try { await pc.addIceCandidate(d.c); } catch (e) {} }
  }
}
function sync(ids) {
  ids = ids.filter(i => i !== myId);
  for (const id of ids) if (!peers[id]) mk(id);
  for (const k of Object.keys(peers)) if (!ids.includes(+k)) { try { peers[k].pc.close(); } catch (e) {} delete peers[k]; delete level[k]; if (audioEls[k]) { audioEls[k].srcObject = null; delete audioEls[k]; } }
}
async function toggle() {
  if (micOn) { micOn = false; local.getAudioTracks().forEach(t => t.enabled = false); return micOn; }
  if (!local) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
    local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    watch(myId, local);
    const t = local.getAudioTracks()[0];
    for (const id in peers) peers[id].tr.sender.replaceTrack(t).catch(() => {});
  }
  local.getAudioTracks().forEach(t => t.enabled = true); micOn = true; ctxA(); return micOn;
}
setInterval(() => { for (const id in peers) { const P = peers[id]; if (myId < +id && P.pc.connectionState !== 'connected' && P.pc.connectionState !== 'connecting') { P.bad = (P.bad || 0) + 1; if (P.bad >= 2) { P.bad = 0; try { P.pc.restartIce(); } catch (e) {} } } else P.bad = 0; } }, 4000);
const buf = new Uint8Array(256);
function speaking(id) {
  const an = level[id]; if (!an) return false;
  if (id === myId && !micOn) return false;
  an.getByteTimeDomainData(buf); let m = 0; for (let i = 0; i < 256; i++) m = Math.max(m, Math.abs(buf[i] - 128));
  return m > 12;
}
window.RTVoice = { init(s, id) { send = s; myId = id; }, onSignal, sync, toggle, speaking, get on() { return micOn; }, peers };
})();
