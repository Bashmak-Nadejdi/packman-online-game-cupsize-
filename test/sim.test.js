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
