// Хранилище ников и статистики.
// Если задан DATABASE_URL — данные хранятся в PostgreSQL (например, бесплатный Neon),
// иначе в JSON-файле. Все игроки держатся в памяти, изменения записываются в фоне.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NICK_RE = /^[\p{L}\p{N}_-]{2,16}$/u;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

class Stats {
  constructor(file, dbUrl) {
    this.file = file;
    this.dbUrl = dbUrl || '';
    this.db = null;
    this.players = {};
    this.dirty = new Set();
    this.saveTimer = null;
  }

  async init() {
    if (!this.dbUrl) {
      try {
        this.players = JSON.parse(fs.readFileSync(this.file, 'utf8')).players || {};
      } catch (e) { /* файла ещё нет */ }
      return 'файл ' + this.file;
    }
    const { Pool } = require('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(this.dbUrl);
    const opts = { connectionString: this.dbUrl, max: 3 };
    if (!local && !/sslmode=/.test(this.dbUrl)) opts.ssl = { rejectUnauthorized: false };
    this.db = new Pool(opts);
    this.db.on('error', (e) => console.error('База данных:', e.message));
    await this.db.query(`CREATE TABLE IF NOT EXISTS cupman_players (
      key TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const r = await this.db.query('SELECT key, data FROM cupman_players');
    for (const row of r.rows) this.players[row.key] = row.data;
    return 'PostgreSQL, игроков: ' + r.rows.length;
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
    this.save(key);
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
    this.save(nick.toLowerCase());
  }

  save(key) {
    if (key) this.dirty.add(key);
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.write().catch(() => {}); }, 1000);
  }

  async write() {
    if (this.db) {
      const keys = [...this.dirty];
      this.dirty.clear();
      for (const k of keys) {
        try {
          await this.db.query(
            `INSERT INTO cupman_players (key, data, updated_at) VALUES ($1, $2, now())
             ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [k, this.players[k]]);
        } catch (e) {
          console.error('Не удалось записать игрока в базу:', e.message);
          this.dirty.add(k);
        }
      }
      if (this.dirty.size) this.save();
      return;
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ players: this.players }));
      fs.renameSync(tmp, this.file);
      this.dirty.clear();
    } catch (e) { console.error('Не удалось сохранить статистику:', e.message); }
  }

  async flush() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    await this.write();
    if (this.db) await this.db.end().catch(() => {});
  }
}

module.exports = Stats;
