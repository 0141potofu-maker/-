const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const srv = http.createServer(app);
const io = new Server(srv);
app.use(express.static(__dirname + '/public'));

const R = {}; // 合言葉 -> { ids:[], over:false }

function start(code) {
  const r = R[code];
  if (!r || r.ids.length !== 2) return;
  r.over = false;
  r.ids.forEach((id, i) => io.to(id).emit('start', { slot: i }));
}

io.on('connection', (s) => {
  s.on('join', (code) => {
    code = String(code).slice(0, 12);
    const r = R[code] || (R[code] = { ids: [], over: false });
    if (r.ids.length >= 2) { s.emit('full'); return; }
    r.ids.push(s.id);
    s.join(code);
    s.code = code;
    s.emit('joined', { slot: r.ids.length - 1 });
    if (r.ids.length === 2) start(code);
  });

  // 状態・攻撃イベントはそのまま相手に中継する
  for (const ev of ['state', 'hit', 'proj', 'zone', 'fx', 'gone']) {
    s.on(ev, (d) => { if (s.code) s.to(s.code).emit(ev, d); });
  }

  s.on('dead', () => {
    const r = R[s.code];
    if (!r || r.over) return;
    r.over = true;
    io.to(s.code).emit('result', { loser: s.id });
    const code = s.code;
    setTimeout(() => start(code), 4000);
  });

  s.on('disconnect', () => {
    const r = R[s.code];
    if (!r) return;
    r.ids = r.ids.filter((i) => i !== s.id);
    s.to(s.code).emit('left');
    if (!r.ids.length) delete R[s.code];
  });
});

srv.listen(process.env.PORT || 3000, () => console.log('listening'));
