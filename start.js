// Starts the game server + a public tunnel (Cloudflare quick tunnel, no account) and prints the link.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
process.env.PORT = process.env.PORT || '3000';
const PORT = process.env.PORT;
process.on('uncaughtException', e => {
  if (e.code === 'EADDRINUSE') console.log('\nالبورت ' + PORT + ' مشغول. اقفل أي نافذة تانية شغالة بالعبة وجرب تاني.\n');
  else console.log(e);
  process.exit(1);
});
require('./server.js');
const win = process.platform === 'win32';
// open the game in its own app window (Edge ships with Windows; Chrome as fallback)
if (win && !process.env.NO_APP_WINDOW) setTimeout(() => {
  const url = '--app=http://localhost:' + PORT;
  const c = spawn('cmd', ['/c', 'start', '', 'msedge', url, '--window-size=1280,760'], { stdio: 'ignore', windowsHide: true });
  c.on('exit', code => { if (code) spawn('cmd', ['/c', 'start', '', 'chrome', url, '--window-size=1280,760'], { stdio: 'ignore', windowsHide: true }); });
}, 1500);
const exe = path.join(__dirname, win ? 'cloudflared.exe' : 'cloudflared');
const bin = fs.existsSync(exe) ? exe : 'cloudflared';
let shown = false;
console.log('\nالعبة شغالة على جهازك: http://localhost:' + PORT);
console.log('بجهز لينك الأصحاب... (ثواني)\n');
const cf = spawn(bin, ['tunnel', '--url', 'http://localhost:' + PORT, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] });
cf.on('error', () => console.log('\nمعرفتش أشغل cloudflared. شغّل rope-setup تاني عشان ينزّله، أو العب على نفس الواي فاي بس.\n'));
const onData = d => {
  const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (m && !shown) {
    shown = true;
    setTimeout(() => {
      console.log('==================================================');
      console.log('  ابعت اللينك ده لصحابك:');
      console.log('  ' + m[0]);
      console.log('  (افتحه انت الأول وادوس "افتح غرفة جديدة")');
      console.log('  لو مفتحش، استنى ١٠ ثواني وجرب تاني');
      console.log('==================================================\n');
      console.log('عشان توقف اللعبة: اضغط Ctrl+C أو اقفل النافذة دي.');
      if (win) { try { const c = spawn('clip'); c.stdin.end(m[0]); console.log('(اللينك اتنسخ، تقدر تعمل Paste)'); } catch (e) {} }
    }, 8000);
  }
};
cf.stdout.on('data', onData); cf.stderr.on('data', onData);
cf.on('exit', () => { if (shown) console.log('\nاللينك وقف. شغّل start تاني.'); });
process.on('exit', () => { try { cf.kill(); } catch (e) {} });
process.on('SIGINT', () => process.exit(0));
