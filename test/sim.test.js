// Прогон игр ботов без графики: проверяем, что движок не падает и игры завершаются.
const assert = require('assert');
const { Game } = require('../shared/game.js');
const results = { cup: 0, hunters: 0 };
for (const n of [3, 4, 5]) {
  for (let g = 0; g < 6; g++) {
    const bots = []; for (let i = 0; i <= n; i++) bots.push(i);
    const game = new Game({ hunters: n, bots });
    let t = 0, ev = { dot: 0, eat: 0, die: 0, level: 0 };
    while (!game.over && t < 60 * 60 * 15) {
      game.step();
      for (const e of game.takeEvents()) if (e.t in ev) ev[e.t]++;
      t++;
      for (const h of game.hs) assert(Number.isFinite(h.x) && Number.isFinite(h.y));
      const c = game.cup;
      assert(game.open(Math.round(c.x), Math.round(c.y)), 'cup in wall ' + c.x + ',' + c.y);
    }
    assert(game.over, 'game did not finish');
    results[game.winner]++;
    console.log(`hunters=${n} winner=${game.winner} time=${(t / 60).toFixed(0)}s score=${game.score} level=${game.level}`, JSON.stringify(ev));
  }
}
console.log('OK', results);

// Поворот с запасом: команда пришла чуть позже центра перекрёстка
{
  const g = new Game({ hunters: 3, bots: [1, 2, 3] });
  g.phase = 'play';
  // клетка (5,3) — перекрёсток в первом лабиринте, вверх и вниз открыто
  g.cup.x = 5.3; g.cup.y = 3; g.cup.dir = 1;
  assert(g.open(5, 4), 'ожидался проход вниз');
  g.setInput(0, 2);
  assert.strictEqual(g.cup.dir, 2);
  assert(Math.abs(g.cup.x - 5) < 1e-9 && Math.abs(g.cup.y - 3.3) < 1e-9, 'позиция после поворота');
  g.cup.x = 5.8; g.cup.y = 3; g.cup.dir = 1;
  g.setInput(0, 0);
  assert.strictEqual(g.cup.dir, 1, 'слишком поздно — без поворота');
  console.log('graceTurn OK');
}
