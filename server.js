const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const srv = http.createServer(app);
const io = new Server(srv);
app.use(express.static(__dirname + '/public'));

// R[合言葉] = { p:[{id,t,ready,dead}], playing }  t: 0=ヒーロー 1=ヴィラン
const R = {};
const cnt = (r, t) => r.p.filter((x) => x.t === t).length;
const lobby = (c) => {
  const r = R[c];
  if (r) io.to(c).emit('lobby', { list: r.p.map((x) => ({ id: x.id, t: x.t, ready: x.ready })) });
};

function start(c) {
  const r = R[c];
  if (!r) return;
  const n0 = cnt(r, 0), n1 = cnt(r, 1);
  if (!n0 || !n1) return;
  r.playing = true;
  r.sz = { L: 0, R: 2400, t: 0 };
  const idx = [0, 0];
  const members = r.p.map((x) => ({ id: x.id, team: x.t }));
  r.p.forEach((x) => {
    x.ready = false;
    x.dead = false;
    const i = idx[x.t]++;
    io.to(x.id).emit('start', {
      team: x.t,
      x: x.t ? 2300 - i * 90 : 200 + i * 90,
      mul: x.t ? Math.max(1, n0 / n1) : Math.max(1, n1 / n0), // 少ない側のHPを補正
      members,
    });
  });
}

function judge(c) {
  const r = R[c];
  if (!r || !r.playing) return;
  const alive = [0, 1].map((t) => r.p.some((x) => x.t === t && !x.dead));
  if (alive[0] && alive[1]) return;
  r.playing = false;
  io.to(c).emit('result', { winner: alive[0] ? 0 : 1 });
  r.p.forEach((x) => { x.ready = false; });
  setTimeout(() => lobby(c), 5000);
}

io.on('connection', (s) => {
  s.on('join', (code) => {
    code = String(code).slice(0, 12);
    const r = R[code] || (R[code] = { p: [], playing: false });
    if (r.playing) { s.emit('busy'); return; }
    if (r.p.length >= 4) { s.emit('full'); return; }
    r.p.push({ id: s.id, t: cnt(r, 0) <= cnt(r, 1) ? 0 : 1, ready: false, dead: false });
    s.join(code);
    s.code = code;
    s.emit('joined');
    lobby(code);
  });
  s.on('team', () => {
    const r = R[s.code];
    const x = r && !r.playing && r.p.find((i) => i.id === s.id);
    if (x) { x.t = 1 - x.t; x.ready = false; lobby(s.code); }
  });
  s.on('ready', () => {
    const r = R[s.code];
    const x = r && !r.playing && r.p.find((i) => i.id === s.id);
    if (!x) return;
    x.ready = true;
    lobby(s.code);
    if (r.p.length >= 2 && r.p.every((i) => i.ready)) start(s.code);
  });
  s.on('hit', (d) => {
    const r = R[s.code];
    if (r && d && r.p.some((i) => i.id === d.to)) io.to(d.to).emit('hit', d);
  });
  s.on('state', (d) => { if (s.code) s.to(s.code).emit('state', { ...d, id: s.id }); });
  for (const ev of ['proj', 'zone', 'fx', 'gone']) {
    s.on(ev, (d) => { if (s.code) s.to(s.code).emit(ev, d); });
  }
  s.on('dead', () => {
    const r = R[s.code];
    const x = r && r.playing && r.p.find((i) => i.id === s.id);
    if (!x || x.dead) return;
    x.dead = true;
    io.to(s.code).emit('dead', { id: s.id });
    judge(s.code);
  });
  s.on('disconnect', () => {
    const c = s.code, r = R[c];
    if (!r) return;
    r.p = r.p.filter((x) => x.id !== s.id);
    s.to(c).emit('left', { id: s.id });
    if (!r.p.length) { delete R[c]; return; }
    if (r.playing) judge(c); else lobby(c);
  });
});

// セーフエリア：開始60秒後から左右が縮む。生存人数が減るほど縮む速さがゆるやかになる
setInterval(() => {
  for (const c in R) {
    const r = R[c];
    if (!r.playing || !r.sz) continue;
    const z = r.sz;
    z.t += 0.2;
    const alive = r.p.filter((x) => !x.dead).length;
    const f = alive >= 4 ? 1 : alive === 3 ? 0.8 : 0.6;
    if (z.t > 60 && z.R - z.L > 500) {
      const v = 10.5 * f * 0.2;
      z.L += v;
      z.R -= v;
    }
    io.to(c).emit('sz', { L: z.L, R: z.R, w: Math.max(0, 60 - z.t) });
  }
}, 200);

srv.listen(process.env.PORT || 3000, () => console.log('listening'));
