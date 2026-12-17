// Интеграционный тест сервера: ники, комната, старт, ввод, конец игры, статистика.
const assert = require('assert');
const os = require('os');
const path = require('path');
process.env.PORT = '0';
process.env.DATA_FILE = path.join(os.tmpdir(), 'cupman-test-' + Date.now() + '.json');
const WebSocket = require('ws');
const { server, rooms, stats } = require('../server/index.js');
const Stats = require('../server/stats.js');
const SUF = String(Math.floor(Math.random() * 1e6));
const ANNA = 'Анна' + SUF, BORIS = 'Boris' + SUF;

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const queue = []; let waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d); queue.push(m);
    waiters = waiters.filter(w => { const i = queue.findIndex(w.pred); if (i >= 0) { w.res(queue.splice(i, 1)[0]); return false; } return true; });
  });
  return {
    ws,
    open: () => new Promise(r => ws.on('open', r)),
    send: (m) => ws.send(JSON.stringify(m)),
    wait: (t, pred = () => true) => new Promise((res, rej) => {
      const p = (m) => m.t === t && pred(m);
      const i = queue.findIndex(p);
      if (i >= 0) return res(queue.splice(i, 1)[0]);
      const w = { pred: p, res }; waiters.push(w);
      setTimeout(() => rej(new Error('timeout waiting ' + t)), 4000);
    }),
  };
}

server.on('listening', async () => {
  const port = server.address().port;
  try {
    const http = await fetch(`http://localhost:${port}/`); assert.strictEqual(http.status, 200);
    const sh = await fetch(`http://localhost:${port}/shared/game.js`); assert.strictEqual(sh.status, 200);
    const tr = await fetch(`http://localhost:${port}/..%2fpackage.json`); assert.notStrictEqual(tr.status, 200);

    const a = client(port), b = client(port), c = client(port);
    await Promise.all([a.open(), b.open(), c.open()]);
    a.send({ t: 'hello', nick: ANNA, token: 'a'.repeat(32) });
    assert((await a.wait('hello')).ok);
    b.send({ t: 'hello', nick: BORIS, token: 'b'.repeat(32) });
    assert((await b.wait('hello')).ok);
    c.send({ t: 'hello', nick: ANNA.toLowerCase(), token: 'c'.repeat(32) });
    assert.strictEqual((await c.wait('hello')).ok, false, 'чужой ник должен быть занят');

    a.send({ t: 'create', type: 4 });
    const r1 = await a.wait('room');
    assert.strictEqual(r1.room.slots.length, 5); assert.strictEqual(r1.you, 0); assert(r1.host);
    b.send({ t: 'friends', names: [ANNA] });
    const fr = await b.wait('friends');
    assert(fr.list.find(f => f.nick === ANNA).online);
    a.send({ t: 'invite', nick: BORIS.toLowerCase() });
    const inv = await b.wait('invited');
    assert.strictEqual(inv.code, r1.room.code);
    b.send({ t: 'join', code: inv.code.toLowerCase() });
    const r2 = await b.wait('room');
    assert.strictEqual(r2.you, 1);
    b.send({ t: 'pick', slot: 3 });
    await b.wait('room', m => m.you === 3);
    b.send({ t: 'start' });
    await b.wait('error');
    a.send({ t: 'type', type: 5 });
    const r3 = await b.wait('room', m => m.room.type === 5);
    assert.strictEqual(r3.room.slots.length, 6);
    a.send({ t: 'start' });
    const st = await b.wait('start');
    assert.strictEqual(st.full.hunters, 5);
    const snap = await a.wait('snap');
    assert(snap.s.h.length === 5);
    a.send({ t: 'in', d: 1 });
    const room = rooms.rooms.get(r1.room.code);
    room.game.stats[0].kills = 2;
    room.game.finish('cup');
    const end = await a.wait('end');
    assert.strictEqual(end.result.winner, 'cup');
    b.send({ t: 'friends', names: [ANNA] });
    const fr2 = await b.wait('friends');
    const anna = fr2.list.find(f => f.nick === ANNA);
    assert.strictEqual(anna.games, 1); assert.strictEqual(anna.wins, 1); assert.strictEqual(anna.kills, 2);
    const boris = fr2.list.find(f => f.nick === BORIS);
    assert.strictEqual(boris.games, 1); assert.strictEqual(boris.wins, 0);
    b.ws.close();
    await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(room.clients.size, 1);
    // данные переживают перезапуск сервера
    await stats.flush();
    const again = new Stats(process.env.DATA_FILE, process.env.DATABASE_URL);
    await again.init();
    assert.strictEqual(again.get(ANNA).games, 1, 'статистика не сохранилась');
    assert(again.claim(ANNA, 'x'.repeat(32)), 'ник должен остаться за владельцем');
    if (again.db) await again.db.end();
    console.log('server OK' + (process.env.DATABASE_URL ? ' (PostgreSQL)' : ' (файл)'));
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});
