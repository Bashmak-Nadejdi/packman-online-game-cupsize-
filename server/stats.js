// Хранилище ников и статистики в JSON-файле.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NICK_RE = /^[\p{L}\p{N}_-]{2,16}$/u;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

class Stats {
  constructor(file) {
    this.file = file;
    this.players = {};
    try {
      this.players = JSON.parse(fs.readFileSync(file, 'utf8')).players || {};
    } catch (e) { /* файла ещё нет */ }
    this.saveTimer = null;
  }

  static validNick(nick) { return typeof nick === 'string' && NICK_RE.test(nick); }

  // Закрепляет ник за токеном устройства. Возвращает null или текст ошибки.
  claim(nick, token) {
    if (!Stats.validNick(nick)) return 'Ник: 2–16 символов, буквы, цифры, _ или -';
    if (typeof token !== 'string' || token.length < 16 || token.length > 128) return 'Неверный токен';
    const key = nick.toLowerCase();
    const p = this.players[key];
    if (p && p.token !== hash(token)) return 'Этот ник уже занят другим игроком';
    if (!p) {
      this.players[key] = { nick, token: hash(token), games: 0, wins: 0, kills: 0, deaths: 0, score: 0, best: 0, cupGames: 0, hunterGames: 0, created: Date.now() };
    }
    this.players[key].nick = nick;
    this.players[key].seen = Date.now();
    this.save();
    return null;
  }

  exists(nick) { return typeof nick === 'string' && !!this.players[nick.toLowerCase()]; }

  get(nick) {
    const p = typeof nick === 'string' && this.players[nick.toLowerCase()];
    if (!p) return null;
    const { token, ...pub } = p;
    return pub;
  }

  record(nick, r) {
    const p = this.players[nick.toLowerCase()];
    if (!p) return;
    p.games++;
    if (r.win) p.wins++;
    if (r.role === 'cup') p.cupGames++; else p.hunterGames++;
    p.kills += r.kills;
    p.deaths += r.deaths;
    p.score += r.score;
    p.best = Math.max(p.best, r.score);
    this.save();
  }

  save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify({ players: this.players }));
        fs.renameSync(tmp, this.file);
      } catch (e) { console.error('Не удалось сохранить статистику:', e.message); }
    }, 1000);
  }

  flush() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ players: this.players }));
    } catch (e) { /* ignore */ }
  }
}

module.exports = Stats;
