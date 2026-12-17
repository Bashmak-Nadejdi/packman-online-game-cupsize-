// Сервер CUPMAN: раздаёт клиент (PWA) и ведёт онлайн-игры по WebSocket.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const Stats = require('./stats');
const { RoomManager } = require('./rooms');

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const ROOT = path.join(__dirname, '..');
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data', 'stats.json');

const stats = new Stats(DATA_FILE, process.env.DATABASE_URL);
const rooms = new RoomManager(stats);
const online = new Map(); // ник в нижнем регистре -> клиент

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch (e) { return null; }
  if (p === '/') p = '/index.html';
  const base = p.startsWith('/shared/') ? ROOT : path.join(ROOT, 'public');
  const file = path.normalize(path.join(base, p));
  if (!file.startsWith(base + path.sep)) return null;
  return file;
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(400); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
    const ext = path.extname(file);
    const fresh = ext === '.html' || file.endsWith('sw.js') || ext === '.webmanifest';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': fresh ? 'no-cache' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

class Client {
  constructor(ws) {
    this.ws = ws;
    this.nick = null;
    this.room = null;
  }
  send(msg) { this.sendRaw(JSON.stringify(msg)); }
  sendRaw(data) { if (this.ws.readyState === 1) this.ws.send(data); }
  error(text) { this.send({ t: 'error', text }); }
}

function friendInfo(nick) {
  const s = stats.get(nick);
  if (!s) return { nick, unknown: true };
  const c = online.get(nick.toLowerCase());
  return { ...s, online: !!c, playing: !!(c && c.room && c.room.state === 'playing') };
}

function handle(client, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'hello') {
    const err = stats.claim(msg.nick, msg.token);
    if (err) return client.send({ t: 'hello', ok: false, text: err });
    const key = msg.nick.toLowerCase();
    const prev = online.get(key);
    if (prev && prev !== client) { prev.error('Вы вошли с другого устройства'); prev.ws.close(); }
    if (client.nick && client.nick.toLowerCase() !== key) online.delete(client.nick.toLowerCase());
    client.nick = msg.nick;
    online.set(key, client);
    return client.send({ t: 'hello', ok: true, nick: client.nick, me: stats.get(client.nick) });
  }
  if (!client.nick) return client.error('Сначала введите ник');

  switch (msg.t) {
    case 'create': {
      const r = rooms.create(client, Number(msg.type));
      if (r.error) client.error(r.error);
      break;
    }
    case 'join': {
      const err = rooms.join(client, msg.code);
      if (err) client.send({ t: 'joinFail', text: err });
      break;
    }
    case 'leave':
      if (client.room) client.room.remove(client);
      client.send({ t: 'left' });
      break;
    case 'pick': {
      if (!client.room) return;
      const err = client.room.pick(client, Number(msg.slot));
      if (err) client.error(err);
      break;
    }
    case 'type': {
      if (!client.room) return;
      const err = client.room.setType(client, Number(msg.type));
      if (err) client.error(err);
      break;
    }
    case 'start': {
      if (!client.room) return;
      const err = client.room.start(client);
      if (err) client.error(err);
      break;
    }
    case 'in':
      if (client.room) client.room.input(client, Number(msg.d));
      break;
    case 'friends': {
      const names = Array.isArray(msg.names) ? msg.names.slice(0, 100).filter(n => typeof n === 'string') : [];
      if (!names.some(n => n.toLowerCase() === client.nick.toLowerCase())) names.push(client.nick);
      client.send({ t: 'friends', list: names.map(friendInfo) });
      break;
    }
    case 'invite': {
      if (!client.room) return client.error('Сначала создайте комнату');
      const target = typeof msg.nick === 'string' && online.get(msg.nick.toLowerCase());
      if (!target) return client.error('Игрок сейчас не в сети');
      target.send({ t: 'invited', from: client.nick, code: client.room.code, type: client.room.type });
      client.send({ t: 'info', text: `Приглашение отправлено: ${target.nick}` });
      break;
    }
    case 'ping':
      client.send({ t: 'pong', ts: msg.ts });
      break;
  }
}

wss.on('connection', (ws) => {
  const client = new Client(ws);
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    try { handle(client, msg); } catch (e) { console.error(e); }
  });
  ws.on('close', () => {
    if (client.room) client.room.remove(client);
    if (client.nick && online.get(client.nick.toLowerCase()) === client) online.delete(client.nick.toLowerCase());
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAliveFlag === false) { ws.terminate(); continue; }
    ws.isAliveFlag = false;
    ws.ping();
  }
}, 30000);
wss.on('connection', (ws) => { ws.isAliveFlag = true; ws.on('pong', () => { ws.isAliveFlag = true; }); });
wss.on('close', () => clearInterval(heartbeat));

function shutdown() { stats.flush().finally(() => process.exit(0)); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

stats.init().then((where) => {
  console.log('Статистика:', where);
  server.listen(PORT, () => console.log(`CUPMAN запущен: http://localhost:${server.address().port}`));
}).catch((e) => {
  console.error('Не удалось подключиться к базе данных:', e.message);
  process.exit(1);
});

module.exports = { server, wss, rooms, stats };
