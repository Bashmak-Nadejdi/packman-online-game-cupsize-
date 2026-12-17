// Отрисовка игры на canvas в пиксельном стиле.
(function () {
  const T = 8; // размер клетки в пикселях
  const FONT = '8px "Press Start 2P", monospace';

  class Renderer {
    constructor(canvas) {
      this.cv = canvas;
      this.g = canvas.getContext('2d');
      this.mazeCache = {};
      this.popups = [];
      this.flashUntil = 0;
    }

    setMap(index) {
      const map = CupGame.MAPS[index];
      this.map = map;
      this.W = map.rows[0].length;
      this.H = map.rows.length;
      this.cv.width = this.W * T;
      this.cv.height = this.H * T;
      this.g.imageSmoothingEnabled = false;
      this.maze = this.buildMaze(index, false);
      this.mazeFlash = this.buildMaze(index, true);
    }

    buildMaze(index, flash) {
      const key = index + (flash ? 'f' : '');
      if (this.mazeCache[key]) return this.mazeCache[key];
      const map = CupGame.MAPS[index];
      const W = map.rows[0].length, H = map.rows.length;
      const cv = document.createElement('canvas');
      cv.width = W * T; cv.height = H * T;
      const g = cv.getContext('2d');
      const at = (x, y) => (y < 0 || y >= H || x < 0 || x >= W ? ' ' : map.rows[y][x]);
      const isWall = (x, y) => {
        const c = at(x, y);
        if (x < 0 || x >= W) return at(Math.max(0, Math.min(W - 1, x)), y) === '#';
        if (y < 0 || y >= H) return true;
        return c === '#';
      };
      const fill = flash ? '#ffffff' : Sprites.shade(map.wall, 0.35);
      const edge = flash ? '#ffffff' : map.edge;
      const mid = flash ? '#dddddd' : map.wall;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = at(x, y);
        const px = x * T, py = y * T;
        if (c === 'H') { g.fillStyle = '#0e0a24'; g.fillRect(px, py, T, T); continue; }
        if (c === '-') { g.fillStyle = '#ff8ac0'; g.fillRect(px, py + 3, T, 2); continue; }
        if (c !== '#') continue;
        g.fillStyle = fill; g.fillRect(px, py, T, T);
        // кирпичная текстура
        g.fillStyle = mid;
        if ((x + y) % 2 === 0) g.fillRect(px + 2, py + 2, 2, 2); else g.fillRect(px + 5, py + 5, 1, 1);
        g.fillStyle = edge;
        if (!isWall(x, y - 1)) g.fillRect(px, py, T, 1);
        if (!isWall(x, y + 1)) g.fillRect(px, py + T - 1, T, 1);
        if (!isWall(x - 1, y)) g.fillRect(px, py, 1, T);
        if (!isWall(x + 1, y)) g.fillRect(px + T - 1, py, 1, T);
        // внутренние углы
        if (isWall(x, y - 1) && isWall(x - 1, y) && !isWall(x - 1, y - 1)) g.fillRect(px, py, 1, 1);
        if (isWall(x, y - 1) && isWall(x + 1, y) && !isWall(x + 1, y - 1)) g.fillRect(px + T - 1, py, 1, 1);
        if (isWall(x, y + 1) && isWall(x - 1, y) && !isWall(x - 1, y + 1)) g.fillRect(px, py + T - 1, 1, 1);
        if (isWall(x, y + 1) && isWall(x + 1, y) && !isWall(x + 1, y + 1)) g.fillRect(px + T - 1, py + T - 1, 1, 1);
      }
      this.mazeCache[key] = cv;
      return cv;
    }

    popup(text, x, y, color) {
      this.popups.push({ text: String(text), x, y, t: performance.now(), color: color || '#7df9ff' });
    }

    flash(ms) { this.flashUntil = performance.now() + ms; }

    // view: { snap, dots, hunters, me, now }
    draw(view) {
      const g = this.g, s = view.snap, now = view.now;
      g.fillStyle = '#07060f';
      g.fillRect(0, 0, this.cv.width, this.cv.height);
      const flashing = (s.ph === 'clear') || now < this.flashUntil;
      g.drawImage(flashing && Math.floor(now / 200) % 2 ? this.mazeFlash : this.maze, 0, 0);

      // точки и зёрна
      const dots = view.dots, W = this.W;
      const beanOn = Math.floor(now / 250) % 2 === 0 || s.ph !== 'play';
      g.fillStyle = '#ffe7c2';
      for (let i = 0; i < dots.length; i++) {
        if (!dots[i]) continue;
        const x = (i % W) * T, y = Math.floor(i / W) * T;
        if (dots[i] === 1) g.fillRect(x + 3, y + 3, 2, 2);
        else if (beanOn) g.drawImage(Sprites.bean(), x + 1, y + 1);
      }
      if (s.b) g.drawImage(Sprites.cookie(), s.b[0] * T, s.b[1] * T);

      // охотники
      const legs = Math.floor(now / 120) % 2;
      s.h.forEach((h, k) => {
        if (s.ph === 'dying' && s.pt < 1.0) return;
        if (s.ph === 'clear') return;
        let mode = 'n';
        if (h[4]) mode = s.fr < 2 && Math.floor(now / 160) % 2 ? 'w' : 'f';
        let yOff = 0;
        if (h[3] === 2) yOff = Math.round(Math.sin(now / 180 + k) * 1.5);
        const spr = Sprites.bug(k, legs, h[2], mode);
        this.blitWrap(spr, h[0], h[1] + yOff / T);
        if (view.me === k + 1) this.marker(h[0], h[1] + yOff / T, now);
      });

      // CUPMAN
      const c = s.c;
      if (!(s.ph === 'over' && view.winner === 'hunters')) {
        if (c[2] === 1) this.face = false; else if (c[2] === 3) this.face = true;
        let frame = 0;
        if (s.ph === 'play' && c[3]) frame = [0, 1, 2, 1][Math.floor(now / 60) % 4];
        const spr = Sprites.cup(frame, !!this.face);
        if (s.ph === 'dying') {
          const p = Math.min(1, 1 - s.pt / 1.6);
          g.save();
          g.translate(Math.round(c[0] * T + 4), Math.round(c[1] * T + 4));
          g.rotate((this.face ? -1 : 1) * p * Math.PI * 0.6);
          g.globalAlpha = Math.max(0, 1 - Math.max(0, p - 0.6) * 2.5);
          g.drawImage(spr, -5, -5);
          g.restore();
          if (p > 0.35) { // разлитый кофе
            g.fillStyle = '#6b3a1e';
            const w = Math.min(14, Math.round((p - 0.35) * 30));
            g.fillRect(Math.round(c[0] * T + 4 - w / 2), Math.round(c[1] * T + 7), w, 2);
          }
        } else {
          this.blitWrap(spr, c[0], c[1]);
        }
        if (view.me === 0 && s.ph === 'ready') this.marker(c[0], c[1], now);
      }

      // всплывающие очки
      this.popups = this.popups.filter(p => now - p.t < 900);
      g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const p of this.popups) {
        g.fillStyle = '#000'; g.fillText(p.text, p.x * T + 5, p.y * T + 4 - (now - p.t) / 150 + 1);
        g.fillStyle = p.color; g.fillText(p.text, p.x * T + 4, p.y * T + 4 - (now - p.t) / 150);
      }

      // надписи
      if (s.ph === 'ready') this.banner('ГОТОВ!', '#ffe14d');
      if (s.ph === 'clear') this.banner('ЧИСТО!', '#7dff9a');
    }

    banner(text, color) {
      const g = this.g;
      const y = 12 * T + 4, x = this.W * T / 2;
      g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#000'; g.fillText(text, x + 1, y + 1);
      g.fillStyle = color; g.fillText(text, x, y);
    }

    marker(x, y, now) {
      if (Math.floor(now / 300) % 2) return;
      const g = this.g;
      const px = Math.round(x * T + 4), py = Math.round(y * T - 4);
      g.fillStyle = '#ffffff';
      g.fillRect(px - 2, py - 2, 5, 1);
      g.fillRect(px - 1, py - 1, 3, 1);
      g.fillRect(px, py, 1, 1);
    }

    // Рисует спрайт 10x10 по центру клетки, с переносом через туннель
    blitWrap(spr, x, y) {
      const g = this.g;
      const px = Math.round(x * T - 1), py = Math.round(y * T - 1);
      g.drawImage(spr, px, py);
      if (px < 0) g.drawImage(spr, px + this.W * T, py);
      if (px + 10 > this.W * T) g.drawImage(spr, px - this.W * T, py);
    }
  }

  window.Renderer = Renderer;
})();
