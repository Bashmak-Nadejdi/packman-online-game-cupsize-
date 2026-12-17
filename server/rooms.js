// Комнаты: лобби, роли, запуск игры, рассылка состояния.
const { Game, TICK } = require('../shared/game.js');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_SPECTATORS = 6;
const SEND_EVERY = 2; // 60 тиков в секунду, рассылка 30 раз в секунду

class Room {
  constructor(manager, code, type, host) {
    this.manager = manager;
    this.code = code;
    this.type = type; // число охотников: 3, 4 или 5
    this.host = host;
    this.clients = new Set();
    this.slots = new Array(type + 1).fill(null);
    this.state = 'lobby';
    this.game = null;
    this.loop = null;
    this.lastResult = null;
  }

  isEmpty() { return this.clients.size === 0; }

  slotOf(client) { return this.slots.indexOf(client); }

  add(client) {
    if (this.clients.has(client)) return null;
    const spectators = [...this.clients].filter(c => this.slotOf(c) < 0).length;
    const free = this.freeSlot();
    if (free < 0 && spectators >= MAX_SPECTATORS) return 'Комната заполнена';
    this.clients.add(client);
    client.room = this;
    if (this.state === 'lobby' && free >= 0) this.slots[free] = client;
    this.broadcastRoom();
    return null;
  }

  freeSlot() {
    // сперва охотники, затем CUPMAN (CUPMAN обычно берёт создатель комнаты)
    for (let i = 1; i < this.slots.length; i++) if (!this.slots[i]) return i;
    return this.slots[0] ? -1 : 0;
  }

  remove(client) {
    if (!this.clients.has(client)) return;
    this.clients.delete(client);
    client.room = null;
    const s = this.slotOf(client);
    if (s >= 0) {
      this.slots[s] = null;
      if (this.game) this.game.setBot(s, true);
    }
    if (this.host === client) this.host = [...this.clients].find(c => this.slotOf(c) >= 0) || [...this.clients][0] || null;
    if (this.isEmpty()) { this.stop(); this.manager.delete(this.code); return; }
    this.broadcastRoom();
  }

  pick(client, slot) {
    if (this.state !== 'lobby') return 'Игра уже идёт';
    if (!Number.isInteger(slot) || slot < -1 || slot >= this.slots.length) return 'Нет такого места';
    if (slot >= 0 && this.slots[slot] && this.slots[slot] !== client) return 'Место занято';
    const cur = this.slotOf(client);
    if (cur >= 0) this.slots[cur] = null;
    if (slot >= 0) this.slots[slot] = client;
    this.broadcastRoom();
    return null;
  }

  setType(client, type) {
    if (client !== this.host) return 'Менять комнату может только создатель';
    if (this.state !== 'lobby') return 'Игра уже идёт';
    if (![3, 4, 5].includes(type)) return 'Неверный тип комнаты';
    const players = this.slots.filter(Boolean);
    const cup = this.slots[0];
    this.type = type;
    this.slots = new Array(type + 1).fill(null);
    if (cup) this.slots[0] = cup;
    for (const p of players) {
      if (p === cup) continue;
      const f = this.freeSlot();
      if (f > 0) this.slots[f] = p;
    }
    this.broadcastRoom();
    return null;
  }

  start(client) {
    if (client !== this.host) return 'Начать игру может только создатель';
    if (this.state !== 'lobby') return 'Игра уже идёт';
    if (!this.slots.some(Boolean)) return 'Займите место в команде';
    const bots = [];
    this.slots.forEach((c, i) => { if (!c) bots.push(i); });
    this.game = new Game({ hunters: this.type, bots });
    this.state = 'playing';
    this.names = this.slots.map(c => (c ? c.nick : null));
    this.game.takeEvents();
    for (const c of this.clients) this.sendStart(c);
    this.broadcastRoom();
    let tick = 0;
    this.loop = setInterval(() => {
      const g = this.game;
      if (!g) return;
      g.step(TICK);
      tick++;
      if (tick % SEND_EVERY === 0 || g.over) {
        const ev = g.takeEvents();
        this.broadcast({ t: 'snap', s: g.snapshot(), e: ev });
        if (g.over) this.end();
      }
    }, 1000 / 60);
    return null;
  }

  sendStart(c) {
    const g = this.game;
    c.send({ t: 'start', slot: this.slotOf(c), names: this.names, full: g.fullState() });
  }

  end() {
    const g = this.game;
    this.stop();
    const result = { winner: g.winner, score: g.score, players: [] };
    this.slots.forEach((c, i) => {
      const st = g.stats[i];
      const role = i === 0 ? 'cup' : 'hunter';
      const win = (g.winner === 'cup') === (i === 0);
      result.players.push({ slot: i, nick: c ? c.nick : null, role, win, kills: st.kills, deaths: st.deaths, score: i === 0 ? g.score : st.score });
      if (c && c.nick) this.manager.stats.record(c.nick, { win, role, kills: st.kills, deaths: st.deaths, score: i === 0 ? g.score : st.score });
    });
    this.lastResult = result;
    this.state = 'lobby';
    // зрители занимают свободные места к следующему матчу
    for (const c of this.clients) {
      if (this.slotOf(c) < 0) { const f = this.freeSlot(); if (f >= 0) this.slots[f] = c; }
    }
    this.broadcast({ t: 'end', result });
    this.broadcastRoom();
  }

  stop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.game = null;
    this.state = 'lobby';
  }

  input(client, d) {
    if (!this.game) return;
    const s = this.slotOf(client);
    if (s >= 0) this.game.setInput(s, d);
  }

  info() {
    return {
      code: this.code,
      type: this.type,
      state: this.state,
      host: this.host ? this.host.nick : null,
      slots: this.slots.map(c => (c ? c.nick : null)),
      spectators: [...this.clients].filter(c => this.slotOf(c) < 0).map(c => c.nick),
    };
  }

  broadcastRoom() {
    const info = this.info();
    for (const c of this.clients) c.send({ t: 'room', room: info, you: this.slotOf(c), host: c === this.host });
  }

  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const c of this.clients) c.sendRaw(data);
  }
}

class RoomManager {
  constructor(stats) {
    this.stats = stats;
    this.rooms = new Map();
  }

  newCode() {
    for (;;) {
      let s = '';
      for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!this.rooms.has(s)) return s;
    }
  }

  create(client, type) {
    if (![3, 4, 5].includes(type)) return { error: 'Неверный тип комнаты' };
    if (client.room) client.room.remove(client);
    const room = new Room(this, this.newCode(), type, client);
    this.rooms.set(room.code, room);
    room.clients.add(client);
    client.room = room;
    room.slots[0] = client;
    room.broadcastRoom();
    return { room };
  }

  join(client, code) {
    code = String(code || '').toUpperCase().trim();
    const room = this.rooms.get(code);
    if (!room) return 'Комната не найдена. Проверьте код';
    if (client.room === room) { room.broadcastRoom(); return null; }
    if (client.room) client.room.remove(client);
    const err = room.add(client);
    if (err) return err;
    if (room.state === 'playing') room.sendStart(client);
    return null;
  }

  delete(code) { this.rooms.delete(code); }
}

module.exports = { RoomManager, Room };
