// Пиксельные спрайты CUPMAN (оригинальная графика).
(function (root) {
  const CUP_PAL = {
    Y: '#ffd23f', y: '#d99a00', H: '#f0a500', k: '#1a1020', m: '#5a1020', t: '#ff6b81', s: '#cfe8ff',
  };
  // CUPMAN: круглая жёлтая кружка-колобок смотрит вправо. Ручка слева, пар сверху, глаз.
  // Три кадра рта: закрыт, приоткрыт, открыт.
  const CUP_FRAMES = [
    [
      '....s..s..',
      '...YYYY...',
      '..YYYYkYY.',
      '.YYYYYkYYY',
      'HYYYYYYYYY',
      'H.YYYYmmmY',
      'HYYYYYYYYY',
      '.YYYYYYYY.',
      '..yYYYYyy.',
      '...yyyy...',
    ],
    [
      '....s..s..',
      '...YYYY...',
      '..YYYYkYY.',
      '.YYYYYkYYY',
      'HYYYYYYYmm',
      'H.YYYYYmtt',
      'HYYYYYYYmm',
      '.YYYYYYYY.',
      '..yYYYYyy.',
      '...yyyy...',
    ],
    [
      '....s..s..',
      '...YYYY...',
      '..YYYYkYY.',
      '.YYYYYkYm.',
      'HYYYYYYm..',
      'H.YYYYmtt.',
      'HYYYYYYm..',
      '.YYYYYYYm.',
      '..yYYYYyy.',
      '...yyyy...',
    ],
  ];

  // Охотник-жук. B тело, d пятна, a усики, l лапки. Глаза рисуются отдельно.
  const BUG_FRAMES = [
    [
      '.a......a.',
      '..a....a..',
      '..BBBBBB..',
      '.BBBBBBBB.',
      '.BBBBBBBB.',
      'BBBBBBBBBB',
      'BBBBBBBBBB',
      'BdBBBBBBdB',
      '.BBBBBBBB.',
      '.l.l..l.l.',
    ],
    [
      'a........a',
      '.a......a.',
      '..BBBBBB..',
      '.BBBBBBBB.',
      '.BBBBBBBB.',
      'BBBBBBBBBB',
      'BBBBBBBBBB',
      'BdBBBBBBdB',
      '.BBBBBBBB.',
      'l.l....l.l',
    ],
  ];

  const HUNTER_COLORS = ['#ff4b4b', '#3fd56b', '#ffa23a', '#b45cff', '#36d0e6'];
  const HUNTER_NAMES = ['Красный', 'Зелёный', 'Оранжевый', 'Фиолетовый', 'Голубой'];

  const BEAN = [
    '..bbb.',
    '.bbLbb',
    'bbbLbb',
    'bbLbbb',
    'bbLbb.',
    '.bbb..',
  ];
  const BEAN_PAL = { b: '#9a5428', L: '#f0b878' };

  const COOKIE = [
    '..cccc..',
    '.cccckc.',
    'cckccccc',
    'cccccckc',
    'ckcccccc',
    'cccckccc',
    '.cccccc.',
    '..cccc..',
  ];
  const COOKIE_PAL = { c: '#d99a4e', k: '#4a2412' };

  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    const b = Math.min(255, Math.round((n & 255) * f));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  const DATA = { CUP_PAL, CUP_FRAMES, BUG_FRAMES, HUNTER_COLORS, HUNTER_NAMES, BEAN, BEAN_PAL, COOKIE, COOKIE_PAL, shade };
  if (typeof module !== 'undefined' && module.exports) { module.exports = DATA; return; }

  // ---------- построение холстов в браузере ----------
  function paint(rows, pal, flip) {
    const h = rows.length, w = rows[0].length;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ch = rows[y][flip ? w - 1 - x : x];
      const col = pal[ch];
      if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
    }
    return cv;
  }

  // Глаза жука по направлению: 0 вверх, 1 вправо, 2 вниз, 3 влево
  const PUPIL = [[0, 0], [1, 1], [0, 1], [0, 1]];
  const PUPIL2 = [[1, 0], [1, 1], [1, 1], [0, 1]];

  function bug(color, frame, dir, mode) {
    // mode: 'n' обычный, 'f' испуган, 'w' испуган-мигает
    let body = color, dark = shade(color, 0.55);
    if (mode === 'f') { body = '#2f3fbf'; dark = '#6577ff'; }
    if (mode === 'w') { body = '#e8e8ff'; dark = '#ff5a6e'; }
    const cv = paint(BUG_FRAMES[frame], { B: body, d: dark, a: dark, l: dark });
    const g = cv.getContext('2d');
    if (mode === 'n') {
      for (const [ex, pp] of [[2, PUPIL[dir]], [6, PUPIL2[dir]]]) {
        g.fillStyle = '#ffffff'; g.fillRect(ex, 4, 2, 2);
        g.fillStyle = '#10101a'; g.fillRect(ex + pp[0], 4 + pp[1], 1, 1);
      }
    } else {
      const ec = mode === 'f' ? '#ffd6d6' : '#c01030';
      g.fillStyle = ec; g.fillRect(3, 4, 1, 1); g.fillRect(6, 4, 1, 1);
      // волнистый рот
      for (let x = 1; x < 9; x++) g.fillRect(x, (x % 2) ? 7 : 6, 1, 1);
    }
    return cv;
  }

  const cache = {};
  const Sprites = {
    ...DATA,
    cup(frame, flip) {
      const key = 'c' + frame + (flip ? 'f' : '');
      return cache[key] || (cache[key] = paint(CUP_FRAMES[frame], CUP_PAL, flip));
    },
    bug(k, frame, dir, mode) {
      const key = 'b' + k + frame + dir + mode;
      return cache[key] || (cache[key] = bug(HUNTER_COLORS[k % 5], frame, dir < 0 ? 2 : dir, mode));
    },
    bean() { return cache.bean || (cache.bean = paint(BEAN, BEAN_PAL)); },
    cookie() { return cache.cookie || (cache.cookie = paint(COOKIE, COOKIE_PAL)); },
    paint,
  };
  root.Sprites = Sprites;
})(typeof self !== 'undefined' ? self : this);
