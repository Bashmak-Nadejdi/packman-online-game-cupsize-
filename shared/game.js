// Игровой движок CUPMAN. Общий для браузера (офлайн) и сервера (онлайн).
// Слот 0 — CUPMAN, слоты 1..N — охотники.
(function (root) {
  const MAPS = typeof module !== 'undefined' && module.exports ? require('./maps.js') : root.CUP_MAPS;

  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const OPEN = 0, WALL = 1, DOOR = 2, HOUSE = 3;
  const TICK = 1 / 60;

  const CFG = {
    lives: 3,
    maxLevels: 3,
    cupSpeed: 5.8,
    cupPowerSpeed: 6.4,
    hunterSpeed: { 3: 5.4, 4: 5.2, 5: 5.0 },
    frightMult: 0.6,
    houseSpeed: 3,
    releaseGap: 2,
    respawn: 3,
    readyTime: 2.2,
    firstReadyTime: 3.2,
    dyingTime: 1.6,
    clearTime: 2.2,
    catchDist: 0.62,
    dotPts: 10,
    powerPts: 50,
    catchPts: 500,
    bonusAt: [70, 170],
    bonusTime: 9,
  };
  const MODES = [7, 20, 7, 20, 5, 1e9]; // разведка/погоня

  function rnd(n) { return Math.floor(Math.random() * n); }

  class Game {
    constructor(opts = {}) {
      this.hunters = Math.max(3, Math.min(5, opts.hunters || 3));
      this.maxLevels = opts.maxLevels || CFG.maxLevels;
      this.bots = new Set(opts.bots || []); // слоты, которыми управляет ИИ
      this.events = [];
      this.score = 0;
      this.lives = CFG.lives;
      this.level = 0;
      this.stats = [];
      for (let i = 0; i <= this.hunters; i++) this.stats.push({ kills: 0, deaths: 0, score: 0 });
      this.inputs = new Array(this.hunters + 1).fill(-1);
      this.over = false;
      this.winner = null;
      this.nextLevel(true);
    }

    // ---------- уровень ----------
    nextLevel(first) {
      this.level++;
      const map = MAPS[(this.level - 1) % MAPS.length];
      this.mapIndex = (this.level - 1) % MAPS.length;
      this.map = map;
      this.H = map.rows.length;
      this.W = map.rows[0].length;
      this.grid = new Uint8Array(this.W * this.H);
      this.dots = new Uint8Array(this.W * this.H);
      this.dotsLeft = 0;
      for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) {
        const c = map.rows[y][x];
        const i = y * this.W + x;
        this.grid[i] = c === '#' ? WALL : c === '-' ? DOOR : c === 'H' ? HOUSE : OPEN;
        if (c === '.') { this.dots[i] = 1; this.dotsLeft++; }
        if (c === 'o') { this.dots[i] = 2; this.dotsLeft++; }
      }
      this.dotsEaten = 0;
      this.bonus = null;
      this.resetPositions(first ? CFG.firstReadyTime : CFG.readyTime);
      this.events.push({ t: 'level', n: this.level, map: this.mapIndex, dots: this.dotString() });
    }

    dotString() {
      let s = '';
      for (let i = 0; i < this.dots.length; i++) s += this.dots[i];
      return s;
    }

    resetPositions(readyTime) {
      const m = this.map;
      this.cup = { x: m.cup.x, y: m.cup.y, dir: 3, want: 3, moving: true, mouth: 0 };
      this.hs = [];
      for (let k = 0; k < this.hunters; k++) {
        const p = m.house[k % m.house.length];
        this.hs.push({
          k, x: p.x, y: p.y, dir: 0, want: -1, state: 'house',
          timer: k * CFG.releaseGap, fr: false,
        });
      }
      this.fright = 0;
      this.combo = 0;
      this.modeIdx = 0;
      this.modeTime = 0;
      this.phase = 'ready';
      this.phaseTime = readyTime;
      this.inputs.fill(-1);
    }

    // ---------- управление ----------
    setInput(slot, dir) {
      if (slot < 0 || slot > this.hunters) return;
      if (!(dir >= -1 && dir <= 3)) return;
      this.inputs[slot] = dir;
      if (this.bots.has(slot) || this.phase !== 'play') return;
      const e = slot === 0 ? this.cup : this.hs[slot - 1];
      if (slot > 0 && e.state !== 'active') return;
      this.graceTurn(e, dir);
    }

    // Поворот «с запасом»: если команда пришла чуть позже центра клетки
    // (сетевая задержка), поворачиваем так, будто она пришла вовремя.
    graceTurn(e, want, grace = 0.45) {
      if (want < 0 || e.dir < 0 || want === e.dir || want === (e.dir + 2) % 4) return false;
      let px = e.x, py = e.y, d;
      switch (e.dir) {
        case 0: py = Math.ceil(e.y); d = py - e.y; break;
        case 1: px = Math.floor(e.x); d = e.x - px; break;
        case 2: py = Math.floor(e.y); d = e.y - py; break;
        default: px = Math.ceil(e.x); d = px - e.x;
      }
      if (!(d > 1e-6 && d <= grace)) return false;
      if (px < 0 || px > this.W - 1) return false;
      if (!this.open(px + DX[want], py + DY[want])) return false;
      e.x = px + DX[want] * d; e.y = py + DY[want] * d;
      e.dir = want; e.want = want;
      return true;
    }

    // Только карта (без точек): для предсказания движения на клиенте.
    useMap(index) {
      const map = MAPS[index];
      this.map = map; this.mapIndex = index;
      this.H = map.rows.length; this.W = map.rows[0].length;
      this.grid = new Uint8Array(this.W * this.H);
      for (let y = 0; y < this.H; y++) for (let x = 0; x < this.W; x++) {
        const c = map.rows[y][x];
        this.grid[y * this.W + x] = c === '#' ? WALL : c === '-' ? DOOR : c === 'H' ? HOUSE : OPEN;
      }
    }

    // Скорость сущности (клеток в секунду) по данным снимка.
    speedOf(slot, level, fright, frightened) {
      const lm = 1 + 0.05 * (level - 1);
      if (slot === 0) return (fright > 0 ? CFG.cupPowerSpeed : CFG.cupSpeed) * Math.min(1.15, lm);
      return (CFG.hunterSpeed[this.hunters] || 5.2) * lm * (frightened ? CFG.frightMult : 1);
    }

    setBot(slot, isBot) {
      if (isBot) this.bots.add(slot); else this.bots.delete(slot);
    }

    // ---------- карта ----------
    cell(x, y) {
      if (y < 0 || y >= this.H) return WALL;
      x = ((x % this.W) + this.W) % this.W;
      return this.grid[y * this.W + x];
    }
    open(x, y) { return this.cell(x, y) === OPEN; }
    idx(x, y) { return y * this.W + (((x % this.W) + this.W) % this.W); }

    // ---------- шаг симуляции ----------
    step(dt = TICK) {
      if (this.over) return;
      this.phaseTime -= dt;
      if (this.phase === 'ready') {
        if (this.phaseTime <= 0) { this.phase = 'play'; this.events.push({ t: 'go' }); }
        return;
      }
      if (this.phase === 'dying') {
        if (this.phaseTime <= 0) {
          if (this.lives <= 0) return this.finish('hunters');
          this.resetPositions(CFG.readyTime);
        }
        return;
      }
      if (this.phase === 'clear') {
        if (this.phaseTime <= 0) {
          if (this.level >= this.maxLevels) return this.finish('cup');
          this.nextLevel(false);
        }
        return;
      }
      // phase === 'play'
      // режим разведка/погоня
      if (this.fright <= 0) {
        this.modeTime += dt;
        if (this.modeTime >= MODES[this.modeIdx]) {
          this.modeTime = 0; this.modeIdx = Math.min(this.modeIdx + 1, MODES.length - 1);
          for (const h of this.hs) if (h.state === 'active' && this.bots.has(h.k + 1)) h.dir = (h.dir + 2) % 4;
        }
      }
      if (this.fright > 0) {
        this.fright -= dt;
        if (this.fright <= 0) { this.fright = 0; for (const h of this.hs) h.fr = false; this.events.push({ t: 'frightEnd' }); }
      }
      if (this.bonus) {
        this.bonus.time -= dt;
        if (this.bonus.time <= 0) { this.bonus = null; this.events.push({ t: 'bonusGone' }); }
      }

      this.moveCup(dt);
      for (const h of this.hs) this.moveHunter(h, dt);
      this.collide();
    }

    finish(winner) {
      this.over = true;
      this.winner = winner;
      this.phase = 'over';
      this.stats[0].score = this.score;
      this.events.push({ t: 'over', win: winner, score: this.score, stats: this.stats });
    }

    levelMult() { return 1 + 0.05 * (this.level - 1); }

    // ---------- движение по сетке ----------
    // Перемещает сущность на dist клеток. canEnter(x,y) — можно ли войти в клетку.
    // decide(e) вызывается в центре клетки для ботов.
    moveGrid(e, dist, canEnter, decide, allowReverse) {
      let guard = 0;
      while (dist > 1e-6 && guard++ < 8) {
        const cx = Math.round(e.x), cy = Math.round(e.y);
        const atCenter = Math.abs(e.x - cx) < 1e-4 && Math.abs(e.y - cy) < 1e-4;
        if (atCenter) {
          e.x = cx; e.y = cy;
          if (decide) decide(e);
          if (e.want >= 0 && canEnter(cx + DX[e.want], cy + DY[e.want])) e.dir = e.want;
          if (e.dir < 0 || !canEnter(cx + DX[e.dir], cy + DY[e.dir])) { e.moving = false; break; }
          e.moving = true;
          const s = Math.min(dist, 1);
          e.x += DX[e.dir] * s; e.y += DY[e.dir] * s; dist -= s;
        } else {
          if (allowReverse && e.want >= 0 && e.want === (e.dir + 2) % 4) e.dir = e.want;
          e.moving = true;
          let d;
          switch (e.dir) {
            case 0: d = e.y - Math.floor(e.y); break;
            case 1: d = Math.ceil(e.x) - e.x; break;
            case 2: d = Math.ceil(e.y) - e.y; break;
            default: d = e.x - Math.floor(e.x);
          }
          if (d < 1e-6) d = 1;
          const s = Math.min(dist, d);
          e.x += DX[e.dir] * s; e.y += DY[e.dir] * s; dist -= s;
          if (Math.abs(s - d) < 1e-6) { e.x = Math.round(e.x); e.y = Math.round(e.y); }
        }
        if (e.x < -0.5) e.x += this.W;
        if (e.x >= this.W - 0.5) e.x -= this.W;
      }
    }

    moveCup(dt) {
      const c = this.cup;
      const bot = this.bots.has(0);
      if (!bot) { const w = this.inputs[0]; if (w >= 0) c.want = w; }
      const sp = this.speedOf(0, this.level, this.fright, false);
      this.moveGrid(c, sp * dt, (x, y) => this.open(x, y), bot ? (e) => this.cupAI(e) : null, !bot);
      if (c.moving) c.mouth += dt * 14;
      // поедание
      const cx = Math.round(c.x), cy = Math.round(c.y);
      if (Math.abs(c.x - cx) < 0.3 && Math.abs(c.y - cy) < 0.3) {
        const i = this.idx(cx, cy);
        const d = this.dots[i];
        if (d) {
          this.dots[i] = 0; this.dotsLeft--; this.dotsEaten++;
          if (d === 1) { this.score += CFG.dotPts; this.events.push({ t: 'dot', i }); }
          else { this.score += CFG.powerPts; this.events.push({ t: 'power', i }); this.startFright(); }
          if (CFG.bonusAt.includes(this.dotsEaten)) {
            this.bonus = { x: this.map.cup.x, y: this.map.cup.y, time: CFG.bonusTime };
            this.events.push({ t: 'bonus', x: this.bonus.x, y: this.bonus.y });
          }
          if (this.dotsLeft <= 0) {
            this.phase = 'clear'; this.phaseTime = CFG.clearTime;
            this.fright = 0; for (const h of this.hs) h.fr = false;
            this.events.push({ t: 'clear' });
          }
        }
        if (this.bonus && Math.abs(c.x - this.bonus.x) < 0.6 && Math.abs(c.y - this.bonus.y) < 0.6) {
          const pts = 300 + 200 * (this.level - 1);
          this.score += pts;
          this.events.push({ t: 'bonusEat', pts, x: this.bonus.x, y: this.bonus.y });
          this.bonus = null;
        }
      }
    }

    startFright() {
      const dur = Math.max(2.5, 7 - (this.level - 1) * 1.5);
      this.fright = dur;
      this.combo = 0;
      for (const h of this.hs) {
        if (h.state === 'house') continue;
        h.fr = true;
        if (h.state === 'active' && this.bots.has(h.k + 1)) h.dir = (h.dir + 2) % 4;
      }
    }

    hunterCanEnter(x, y) { return this.open(x, y); }

    moveHunter(h, dt) {
      const slot = h.k + 1;
      const bot = this.bots.has(slot);
      if (!bot) { const w = this.inputs[slot]; if (w >= 0) h.want = w; }
      const sp = this.speedOf(slot, this.level, this.fright, h.fr);
      const m = this.map;
      if (h.state === 'house') {
        h.timer -= dt;
        if (h.timer <= 0) h.state = 'leaving';
        return;
      }
      if (h.state === 'leaving') {
        let d = CFG.houseSpeed * dt;
        // сперва по горизонтали к двери, затем вверх к выходу
        if (Math.abs(h.x - m.door.x) > 1e-4) {
          const s = Math.min(d, Math.abs(h.x - m.door.x));
          h.x += Math.sign(m.door.x - h.x) * s; h.dir = m.door.x > h.x ? 1 : 3; d -= s;
        }
        if (d > 0 && Math.abs(h.x - m.door.x) <= 1e-4) {
          h.x = m.door.x;
          const s = Math.min(d, h.y - m.exit.y);
          h.y -= s; h.dir = 0;
          if (h.y - m.exit.y <= 1e-4) {
            h.y = m.exit.y; h.state = 'active';
            h.dir = Math.random() < 0.5 ? 1 : 3; h.want = bot ? -1 : h.want;
            if (!bot && h.want === 2) h.want = -1;
          }
        }
        return;
      }
      this.moveGrid(h, sp * dt, (x, y) => this.hunterCanEnter(x, y), bot ? (e) => this.hunterAI(e) : null, !bot);
    }

    collide() {
      if (this.phase !== 'play') return;
      const c = this.cup;
      for (const h of this.hs) {
        if (h.state !== 'active' && h.state !== 'leaving') continue;
        let dx = Math.abs(h.x - c.x); if (dx > this.W / 2) dx = this.W - dx;
        const dy = Math.abs(h.y - c.y);
        if (dx * dx + dy * dy > CFG.catchDist * CFG.catchDist) continue;
        if (h.fr) {
          const pts = 200 * Math.pow(2, Math.min(this.combo, 4));
          this.combo++;
          this.score += pts;
          this.stats[0].kills++;
          this.stats[h.k + 1].deaths++;
          this.events.push({ t: 'eat', h: h.k, pts, x: h.x, y: h.y });
          const p = this.map.house[h.k % this.map.house.length];
          h.x = p.x; h.y = p.y; h.state = 'house'; h.timer = CFG.respawn; h.fr = false; h.dir = 0;
        } else {
          this.lives--;
          this.stats[0].deaths++;
          this.stats[h.k + 1].kills++;
          this.stats[h.k + 1].score += CFG.catchPts;
          this.phase = 'dying'; this.phaseTime = CFG.dyingTime;
          this.fright = 0; for (const o of this.hs) o.fr = false;
          this.bonus = null;
          this.events.push({ t: 'die', by: h.k, lives: this.lives });
          return;
        }
      }
    }

    // ---------- ИИ ----------
    bfs(sources, blocked) {
      const W = this.W, H = this.H;
      const dist = new Int16Array(W * H).fill(-1);
      const q = [];
      for (const [x, y] of sources) {
        const i = this.idx(x, y);
        if (dist[i] === -1 && this.grid[i] === OPEN) { dist[i] = 0; q.push(i); }
      }
      for (let qi = 0; qi < q.length; qi++) {
        const i = q[qi];
        const x = i % W, y = (i / W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = (x + DX[d] + W) % W, ny = y + DY[d];
          if (ny < 0 || ny >= H) continue;
          const ni = ny * W + nx;
          if (dist[ni] !== -1 || this.grid[ni] !== OPEN) continue;
          if (blocked && blocked[ni]) continue;
          dist[ni] = dist[i] + 1; q.push(ni);
        }
      }
      return dist;
    }

    cupAI(e) {
      const cx = Math.round(e.x), cy = Math.round(e.y);
      const opts = [];
      for (let d = 0; d < 4; d++) if (this.open(cx + DX[d], cy + DY[d])) opts.push(d);
      if (opts.length === 1) { e.want = opts[0]; return; }
      const danger = this.bfs(this.hs.filter(h => !h.fr && (h.state === 'active' || h.state === 'leaving'))
        .map(h => [Math.round(h.x), Math.round(h.y)]));
      const frs = this.hs.filter(h => h.fr && h.state === 'active');
      const W = this.W;
      let best = -1e9, bestD = opts[0];
      for (const d of opts) {
        const nx = cx + DX[d], ny = cy + DY[d];
        const ni = this.idx(nx, ny);
        let s = 0;
        const hd = danger[ni] < 0 ? 99 : danger[ni];
        if (hd <= 1) s -= 1000;
        else if (hd < 7) s -= (7 - hd) * 45;
        // путь до ближайшей точки, не проходя через опасные клетки и текущую клетку
        const blocked = new Uint8Array(W * this.H);
        blocked[this.idx(cx, cy)] = 1;
        for (let i = 0; i < danger.length; i++) if (danger[i] >= 0 && danger[i] <= 2) blocked[i] = 1;
        blocked[ni] = 0;
        const dist = this.bfs([[nx, ny]], blocked);
        let dd = 60, pd = 60, fd = 60;
        for (let i = 0; i < dist.length; i++) {
          if (dist[i] < 0) continue;
          if (this.dots[i] && dist[i] < dd) dd = dist[i];
          if (this.dots[i] === 2 && dist[i] < pd) pd = dist[i];
        }
        if (this.fright > 2) for (const h of frs) {
          const v = dist[this.idx(Math.round(h.x), Math.round(h.y))];
          if (v >= 0 && v < fd) fd = v;
        }
        s -= dd * 4;
        if (hd < 8 && pd < 60) s -= pd * 6;
        if (fd < 60) s -= fd * 8;
        if (d === (e.dir + 2) % 4) s -= 4;
        s += Math.random() * 3;
        if (s > best) { best = s; bestD = d; }
      }
      e.want = bestD;
    }

    hunterTarget(h) {
      const c = this.cup;
      const cx = Math.round(c.x), cy = Math.round(c.y), cd = c.dir < 0 ? 3 : c.dir;
      const corners = [[this.W - 2, -3], [1, -3], [this.W - 1, this.H + 2], [0, this.H + 2], [Math.floor(this.W / 2), this.H + 2]];
      if (this.modeIdx % 2 === 0 && this.modeIdx < MODES.length - 1) return corners[h.k % 5];
      switch (h.k % 5) {
        case 0: return [cx, cy];
        case 1: return [cx + DX[cd] * 4, cy + DY[cd] * 4];
        case 2: {
          const a = this.hs[0];
          const px = cx + DX[cd] * 2, py = cy + DY[cd] * 2;
          return [px * 2 - Math.round(a.x), py * 2 - Math.round(a.y)];
        }
        case 3: {
          const dx = h.x - cx, dy = h.y - cy;
          return dx * dx + dy * dy > 64 ? [cx, cy] : corners[3];
        }
        default: return [cx - DX[cd] * 3, cy - DY[cd] * 3];
      }
    }

    hunterAI(e) {
      const cx = Math.round(e.x), cy = Math.round(e.y);
      const opts = [];
      for (let d = 0; d < 4; d++) {
        if (d === (e.dir + 2) % 4) continue;
        if (this.open(cx + DX[d], cy + DY[d])) opts.push(d);
      }
      if (!opts.length) { e.want = (e.dir + 2) % 4; return; }
      if (e.fr) { e.want = opts[rnd(opts.length)]; return; }
      const [tx, ty] = this.hunterTarget(e);
      let best = 1e9, bestD = opts[0];
      for (const d of opts) {
        const dx = cx + DX[d] - tx, dy = cy + DY[d] - ty;
        const v = dx * dx + dy * dy;
        if (v < best) { best = v; bestD = d; }
      }
      e.want = bestD;
    }

    // ---------- сеть ----------
    snapshot() {
      const r = (v) => Math.round(v * 1000) / 1000;
      return {
        ph: this.phase,
        pt: r(Math.max(0, this.phaseTime)),
        lv: this.level,
        sc: this.score,
        li: this.lives,
        fr: r(this.fright),
        b: this.bonus ? [this.bonus.x, this.bonus.y] : 0,
        c: [r(this.cup.x), r(this.cup.y), this.cup.dir, this.cup.moving ? 1 : 0],
        h: this.hs.map(h => [r(h.x), r(h.y), h.dir, h.state === 'active' ? 0 : h.state === 'leaving' ? 1 : 2, h.fr ? 1 : 0]),
      };
    }

    fullState() {
      return { map: this.mapIndex, dots: this.dotString(), hunters: this.hunters, snap: this.snapshot() };
    }

    takeEvents() { const e = this.events; this.events = []; return e; }
  }

  const API = { Game, MAPS, CFG, DX, DY, TICK };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.CupGame = API;
})(typeof self !== 'undefined' ? self : this);
