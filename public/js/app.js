// CUPMAN: меню, офлайн и онлайн игра, друзья.
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const { Game, TICK } = CupGame;
  const NICK_RE = /^[\p{L}\p{N}_-]{2,16}$/u;
  const KEYS = {
    ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3,
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- хранилище ----------
  function token() {
    let t = localStorage.getItem('cup.token');
    if (!t) {
      const a = new Uint8Array(24); crypto.getRandomValues(a);
      t = [...a].map(b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('cup.token', t);
    }
    return t;
  }
  const getFriends = () => { try { return JSON.parse(localStorage.getItem('cup.friends')) || []; } catch (e) { return []; } };
  const setFriends = (l) => localStorage.setItem('cup.friends', JSON.stringify(l));
  const getNick = () => localStorage.getItem('cup.nick') || '';

  // ---------- экраны ----------
  let screen = 'menu';
  function show(name) {
    screen = name;
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-' + name));
    if (name === 'friends') openFriends();
    if (name === 'online') openOnline();
    if (name === 'offline') $('#off-best').textContent = 'Рекорд офлайн: ' + (localStorage.getItem('cup.best') || 0);
    if (name === 'settings') $('#server-url').value = localStorage.getItem('cup.server') || '';
  }
  $$('[data-go]').forEach(b => b.addEventListener('click', () => { Sound.click(); if (b.dataset.go !== 'menu' && b.dataset.go !== 'help' && b.dataset.go !== 'settings' && b.dataset.go !== 'offline' && !checkNick()) return; show(b.dataset.go); }));

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  function choice(id, cb) {
    const el = $(id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      Sound.click();
      el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (cb) cb(b.dataset.v);
    });
    return () => (el.querySelector('.on') || {}).dataset?.v;
  }

  // ---------- ник ----------
  const nickInput = $('#nick');
  nickInput.value = getNick();
  function checkNick() {
    const n = nickInput.value.trim();
    if (!NICK_RE.test(n)) { $('#nick-err').textContent = 'Введите ник: 2–16 букв или цифр'; show('menu'); nickInput.focus(); return false; }
    $('#nick-err').textContent = '';
    if (n !== getNick()) {
      localStorage.setItem('cup.nick', n);
      if (net.ready) hello();
    }
    return true;
  }
  nickInput.addEventListener('change', checkNick);

  // ---------- маскот ----------
  const mc = $('#logo-cup').getContext('2d');
  mc.drawImage(Sprites.cup(2, false), 0, 0);

  // ---------- звук ----------
  const btnSound = $('#btn-sound');
  const soundLabel = () => { btnSound.textContent = Sound.muted ? 'Звук: выкл' : 'Звук: вкл'; };
  soundLabel();
  btnSound.addEventListener('click', () => { Sound.toggle(); soundLabel(); });
  document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });

  // ---------- сеть ----------
  const net = new Net();
  let me = null;          // подтверждённый ник
  let room = null;        // информация о комнате
  let mySlot = -1, iAmHost = false;
  let friendsData = [];

  function hello() { net.send({ t: 'hello', nick: getNick(), token: token() }); }
  net.on('open', hello);
  net.on('status', (s) => {
    const text = {
      connecting: 'Подключаемся к серверу… Бесплатный сервер может просыпаться до минуты.',
      open: 'В сети',
      closed: 'Нет связи с сервером, переподключаемся…',
      error: 'Ошибка подключения',
    }[s] || '';
    $('#net-status').textContent = text;
    $('#friends-status').textContent = s === 'open' ? '' : text;
  });
  net.on('hello', (m) => {
    if (!m.ok) { me = null; $('#nick-err').textContent = m.text; toast(m.text); show('menu'); return; }
    me = m.nick;
    if (pendingRoom) { net.send({ t: 'join', code: pendingRoom }); pendingRoom = null; }
    if (screen === 'friends' || screen === 'room') requestFriends();
  });
  net.on('error', (m) => toast(m.text));
  net.on('info', (m) => toast(m.text));
  net.on('joinFail', (m) => { $('#join-err').textContent = m.text; toast(m.text); if (screen !== 'online') show('online'); });
  net.on('close', () => {
    if (room) { toast('Связь потеряна'); room = null; if (session && session.online) endSession(); show('online'); }
  });

  function ensureOnline() {
    if (!checkNick()) return false;
    net.connect();
    return true;
  }

  // ---------- онлайн-меню ----------
  function openOnline() {
    ensureOnline();
    $('#join-err').textContent = '';
  }
  $('#create-type').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    Sound.click();
    if (!ensureOnline()) return;
    net.send({ t: 'create', type: Number(b.dataset.v) });
  });
  function joinByCode() {
    const code = $('#join-code').value.trim().toUpperCase();
    if (code.length !== 5) { $('#join-err').textContent = 'Код состоит из 5 символов'; return; }
    if (!ensureOnline()) return;
    net.send({ t: 'join', code });
  }
  $('#btn-join').addEventListener('click', joinByCode);
  $('#join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinByCode(); });

  // ---------- комната ----------
  net.on('room', (m) => {
    const fresh = !room || room.code !== m.room.code;
    room = m.room; mySlot = m.you; iAmHost = m.host;
    if (fresh) { history.replaceState(null, '', '?room=' + room.code); requestFriends(); $('#room-result').innerHTML = ''; }
    renderRoom();
    if (screen !== 'room' && screen !== 'game') show('room');
  });
  net.on('left', () => { room = null; history.replaceState(null, '', location.pathname); show('online'); });

  function slotIcon(i) {
    const cv = document.createElement('canvas'); cv.width = 10; cv.height = 10;
    cv.getContext('2d').drawImage(i === 0 ? Sprites.cup(0, false) : Sprites.bug(i - 1, 0, 2, 'n'), 0, 0);
    return cv;
  }

  function renderRoom() {
    if (!room) return;
    $('#room-code').textContent = room.code;
    $('#room-type-box').style.display = iAmHost && room.state === 'lobby' ? '' : 'none';
    $$('#room-type button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) === room.type));
    const ul = $('#slots'); ul.innerHTML = '';
    room.slots.forEach((nick, i) => {
      const li = document.createElement('li');
      if (i === mySlot) li.classList.add('me');
      li.appendChild(slotIcon(i));
      const role = i === 0 ? 'CUPMAN' : Sprites.HUNTER_NAMES[i - 1];
      const who = document.createElement('span'); who.className = 'who';
      who.innerHTML = `${esc(role)}: ` + (nick ? `<b>${esc(nick)}</b>` : '<span class="bot">бот</span>');
      li.appendChild(who);
      if (!nick && room.state === 'lobby') {
        const b = document.createElement('button'); b.textContent = 'Занять';
        b.onclick = () => { Sound.click(); net.send({ t: 'pick', slot: i }); };
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    $('#spectators').textContent = room.spectators.length ? 'Зрители: ' + room.spectators.join(', ') : '';
    $('#btn-start').style.display = iAmHost ? '' : 'none';
    $('#btn-start').disabled = room.state !== 'lobby';
    $('#wait-host').style.display = iAmHost ? 'none' : '';
    $('#wait-host').textContent = room.state === 'playing' ? 'Идёт матч…' : 'Ждём, пока создатель комнаты (' + (room.host || '') + ') начнёт игру…';
    renderInvites();
  }
  $('#room-type').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    net.send({ t: 'type', type: Number(b.dataset.v) });
  });
  $('#btn-start').addEventListener('click', () => { Sound.unlock(); net.send({ t: 'start' }); });
  $('#btn-leave').addEventListener('click', () => { net.send({ t: 'leave' }); });
  function roomLink() { return location.origin + location.pathname + '?room=' + (room ? room.code : ''); }
  function copy(text, msg) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(msg), () => toast(text));
  }
  $('#btn-copy').addEventListener('click', () => copy(roomLink(), 'Ссылка скопирована'));
  if (navigator.share) {
    $('#btn-share').hidden = false;
    $('#btn-share').addEventListener('click', () => {
      if (!room) return;
      navigator.share({ title: 'CUPMAN', text: `Заходи играть в CUPMAN! Код комнаты: ${room.code}`, url: roomLink() }).catch(() => {});
    });
  }
  $('#btn-copy-code').addEventListener('click', () => room && copy(room.code, 'Код скопирован'));

  function renderInvites() {
    const ul = $('#invite-list'); ul.innerHTML = '';
    const inRoom = room ? new Set([...room.slots, ...room.spectators].filter(Boolean).map(n => n.toLowerCase())) : new Set();
    const list = friendsData.filter(f => !f.unknown && me && f.nick.toLowerCase() !== me.toLowerCase());
    if (!list.length) { ul.innerHTML = '<li class="bot">Список друзей пуст. Добавьте друзей в разделе «Друзья и рейтинг».</li>'; return; }
    list.sort((a, b) => (b.online - a.online));
    for (const f of list) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="${f.online ? 'dot-on' : 'dot-off'}">●</span><span class="who">${esc(f.nick)}</span>`;
      if (inRoom.has(f.nick.toLowerCase())) li.insertAdjacentHTML('beforeend', '<span class="bot">в комнате</span>');
      else if (f.online) {
        const b = document.createElement('button'); b.textContent = 'Позвать';
        b.onclick = () => { Sound.click(); net.send({ t: 'invite', nick: f.nick }); };
        li.appendChild(b);
      } else li.insertAdjacentHTML('beforeend', '<span class="bot">не в сети</span>');
      ul.appendChild(li);
    }
  }

  // приглашения
  net.on('invited', (m) => {
    const pop = $('#invite-pop');
    const sizes = { 3: '3+1', 4: '4+1', 5: '5+1' };
    pop.innerHTML = `<div><b>${esc(m.from)}</b> зовёт вас в комнату <b class="code">${esc(m.code)}</b> (${sizes[m.type] || ''})</div>
      <div class="row"><button id="inv-yes">Принять</button><button id="inv-no" class="mini">Отклонить</button></div>`;
    pop.hidden = false;
    Sound.bonusShow();
    $('#inv-yes').onclick = () => {
      pop.hidden = true;
      if (session) { if (session.online) return toast('Сначала закончите матч'); endSession(); }
      net.send({ t: 'join', code: m.code });
    };
    $('#inv-no').onclick = () => { pop.hidden = true; };
    clearTimeout(pop.timer); pop.timer = setTimeout(() => { pop.hidden = true; }, 30000);
  });

  // ---------- друзья ----------
  let sortKey = 'kills';
  function requestFriends() { if (me) net.send({ t: 'friends', names: getFriends() }); }
  function openFriends() {
    $('#friend-err').textContent = '';
    if (ensureOnline()) requestFriends();
    renderFriends();
  }
  net.on('friends', (m) => {
    friendsData = m.list;
    renderFriends();
    renderInvites();
  });
  function renderFriends() {
    const tb = $('#friends-table tbody');
    const rows = friendsData.slice();
    const k = sortKey;
    rows.sort((a, b) => {
      if (k === 'nick') return a.nick.localeCompare(b.nick);
      return (Number(b[k]) || 0) - (Number(a[k]) || 0);
    });
    $$('#friends-table th').forEach(th => th.classList.toggle('sorted', th.dataset.k === k));
    tb.innerHTML = '';
    if (!rows.length) { tb.innerHTML = '<tr><td colspan="9">Загрузка…</td></tr>'; return; }
    for (const f of rows) {
      const tr = document.createElement('tr');
      const isMe = me && f.nick.toLowerCase() === me.toLowerCase();
      if (isMe) tr.className = 'me';
      if (f.unknown) {
        tr.innerHTML = `<td>${esc(f.nick)}</td><td colspan="7" class="dot-off">такого игрока пока нет</td><td></td>`;
      } else {
        const status = f.playing ? '<span class="dot-on">в игре</span>' : f.online ? '<span class="dot-on">в сети</span>' : '<span class="dot-off">не в сети</span>';
        tr.innerHTML = `<td>${esc(f.nick)}${isMe ? ' (вы)' : ''}</td><td>${status}</td><td>${f.kills}</td><td>${f.wins}</td><td>${f.games}</td><td>${f.deaths}</td><td>${f.score}</td><td>${f.best}</td><td></td>`;
      }
      if (!isMe) {
        const b = document.createElement('button'); b.textContent = '✕'; b.title = 'Убрать из друзей';
        b.onclick = () => {
          setFriends(getFriends().filter(n => n.toLowerCase() !== f.nick.toLowerCase()));
          friendsData = friendsData.filter(x => x !== f); renderFriends();
        };
        tr.lastChild.appendChild(b);
      }
      tb.appendChild(tr);
    }
  }
  $$('#friends-table th[data-k]').forEach(th => th.addEventListener('click', () => { sortKey = th.dataset.k; renderFriends(); }));
  function addFriend() {
    const n = $('#friend-nick').value.trim();
    if (!NICK_RE.test(n)) { $('#friend-err').textContent = 'Неверный ник'; return; }
    if (me && n.toLowerCase() === me.toLowerCase()) { $('#friend-err').textContent = 'Это ваш ник'; return; }
    const list = getFriends();
    if (!list.some(x => x.toLowerCase() === n.toLowerCase())) list.push(n);
    setFriends(list);
    $('#friend-nick').value = ''; $('#friend-err').textContent = '';
    requestFriends();
  }
  $('#btn-add-friend').addEventListener('click', addFriend);
  $('#friend-nick').addEventListener('keydown', (e) => { if (e.key === 'Enter') addFriend(); });
  setInterval(() => { if (me && (screen === 'friends' || screen === 'room')) requestFriends(); }, 15000);

  // ---------- настройки ----------
  $('#btn-save-server').addEventListener('click', () => {
    localStorage.setItem('cup.server', $('#server-url').value.trim());
    toast('Сохранено');
    net.reconnectNow();
    show('menu');
  });

  // ---------- игровая сессия ----------
  const canvas = $('#cv');
  const renderer = new Renderer(canvas);
  let session = null;

  const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (isTouch) document.body.classList.add('touch');

  function fitCanvas() {
    if (!renderer.W) return;
    const W = window.innerWidth, H = window.innerHeight;
    let sw = W - 20, sh = H - 90;
    if (isTouch) {
      const pad = 3 * 64 + 2 * 4 + 12; // экранный джойстик
      if (W > H) { sw = W - pad - 40; sh = H - 70; } else { sh = H - 80 - pad; }
    }
    let scale = Math.min(sw / canvas.width, sh / canvas.height);
    scale = scale >= 2 ? Math.floor(scale) : Math.max(1, scale);
    canvas.style.width = Math.round(canvas.width * scale) + 'px';
    canvas.style.height = Math.round(canvas.height * scale) + 'px';
  }
  window.addEventListener('resize', fitCanvas);

  function livesIcons(n) {
    const box = $('#hud-lives');
    if (box.childElementCount === n) return;
    box.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const cv = document.createElement('canvas'); cv.width = 10; cv.height = 10;
      cv.getContext('2d').drawImage(Sprites.cup(1, false), 0, 0);
      box.appendChild(cv);
    }
  }

  function legend(names, hunters, mine) {
    const el = $('#legend'); el.innerHTML = '';
    for (let i = 0; i <= hunters; i++) {
      const color = i === 0 ? '#ffd23f' : Sprites.HUNTER_COLORS[i - 1];
      const nm = names ? (names[i] || 'бот') : (i === mine ? 'вы' : 'бот');
      const span = document.createElement('span');
      if (i === mine) span.className = 'me';
      span.innerHTML = `<i style="background:${color}"></i>${i === 0 ? 'CUPMAN' : 'Охотник'}: ${esc(nm)}${names && i === mine ? ' (вы)' : ''}`;
      el.appendChild(span);
    }
  }

  function handleEvents(evs, s) {
    for (const e of evs) {
      switch (e.t) {
        case 'dot':
          if (s.dots[e.i]) Sound.chomp();
          s.dots[e.i] = 0; if (s.ghost) s.ghost.delete(e.i);
          break;
        case 'power': s.dots[e.i] = 0; if (s.ghost) s.ghost.delete(e.i); Sound.power(); break;
        case 'level':
          s.dots = Uint8Array.from(e.dots, Number);
          s.map = e.map; s.pe = null; if (s.ghost) s.ghost.clear();
          renderer.setMap(e.map); fitCanvas();
          if (e.n === 1) Sound.start();
          $('#hud-level').textContent = e.n + '/3';
          break;
        case 'eat': renderer.popup(e.pts, e.x, e.y); Sound.eat(); break;
        case 'die':
          if (s.me > 0 && e.by === s.me - 1) { Sound.catch(); renderer.popup('ПОЙМАЛ', 11.5, 12, '#ffe14d'); } else Sound.die();
          break;
        case 'bonus': Sound.bonusShow(); break;
        case 'bonusEat': renderer.popup(e.pts, e.x, e.y, '#ffb36b'); Sound.bonus(); break;
        case 'clear': Sound.clear(); break;
        case 'over': if (!s.online) offlineOver(e); break;
      }
    }
  }

  // Офлайн
  const offRole = choice('#off-role');
  const offCount = choice('#off-count');
  $('#btn-off-start').addEventListener('click', () => { Sound.unlock(); startOffline(offRole(), Number(offCount())); });

  function startOffline(role, hunters) {
    const mine = role === 'cup' ? 0 : 1;
    const bots = []; for (let i = 0; i <= hunters; i++) if (i !== mine) bots.push(i);
    const game = new Game({ hunters, bots });
    session = { online: false, game, me: mine, hunters, role, dots: null, acc: 0, last: performance.now(), paused: false, ended: false };
    $('#overlay').hidden = true;
    handleEvents(game.takeEvents(), session);
    legend(null, hunters, mine);
    show('game');
    fitCanvas();
  }

  function offlineOver(e) {
    const s = session;
    s.ended = true;
    const youWin = (e.win === 'cup') === (s.me === 0);
    const st = e.stats[s.me];
    if (s.me === 0) { const best = Number(localStorage.getItem('cup.best') || 0); if (e.score > best) localStorage.setItem('cup.best', e.score); }
    youWin ? Sound.win() : Sound.lose();
    overlay(`<h3 class="${youWin ? 'win' : 'lose'}">${youWin ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ'}</h3>
      <div>${e.win === 'cup' ? 'CUPMAN прошёл все уровни' : 'Охотники поймали CUPMAN'}</div>
      <div>Счёт CUPMAN: <b>${e.score}</b></div>
      <div>${s.me === 0 ? 'Съедено жуков' : 'Поймано раз'}: <b>${st.kills}</b></div>
      <button id="ov-again">Ещё раз</button><button id="ov-menu" class="alt">В меню</button>`);
    $('#ov-again').onclick = () => startOffline(s.role, s.hunters);
    $('#ov-menu').onclick = () => { endSession(); show('menu'); };
  }

  function overlay(html) {
    const o = $('#overlay');
    o.innerHTML = `<div class="box">${html}</div>`;
    o.hidden = false;
  }

  function endSession() {
    session = null;
    $('#overlay').hidden = true;
  }

  function pauseMenu() {
    const s = session; if (!s || s.ended) return;
    if (!s.online) {
      s.paused = true;
      overlay(`<h3>ПАУЗА</h3><button id="ov-go">Продолжить</button><button id="ov-menu" class="alt">Выйти в меню</button>`);
      $('#ov-go').onclick = () => { s.paused = false; s.last = performance.now(); $('#overlay').hidden = true; };
      $('#ov-menu').onclick = () => { endSession(); show('menu'); };
    } else {
      overlay(`<h3>МЕНЮ</h3><div class="hint">Матч продолжается. Если выйти, ваше место займёт бот.</div>
        <button id="ov-go">Вернуться в игру</button><button id="ov-menu" class="alt">Покинуть матч</button>`);
      $('#ov-go').onclick = () => { $('#overlay').hidden = true; };
      $('#ov-menu').onclick = () => { endSession(); net.send({ t: 'leave' }); };
    }
  }

  // Онлайн
  net.on('start', (m) => {
    $('#invite-pop').hidden = true;
    const full = m.full;
    session = {
      online: true, me: m.slot, hunters: full.hunters, names: m.names,
      dots: Uint8Array.from(full.dots, Number), snaps: [{ at: performance.now(), s: full.snap }], ended: false,
      map: full.map, pe: null, ghost: new Map(), lastFrame: performance.now(),
    };
    renderer.setMap(full.map);
    $('#overlay').hidden = true;
    legend(m.names, full.hunters, m.slot);
    $('#hud-level').textContent = full.snap.lv + '/3';
    show('game');
    fitCanvas();
    if (full.snap.ph === 'ready' && full.snap.lv === 1) Sound.start();
    if (m.slot < 0) toast('Вы зритель: матч уже идёт');
  });
  net.on('snap', (m) => {
    const s = session; if (!s || !s.online) return;
    s.snaps.push({ at: performance.now(), s: m.s });
    if (s.snaps.length > 30) s.snaps.splice(0, s.snaps.length - 30);
    handleEvents(m.e, s);
  });
  net.on('end', (m) => {
    const s = session;
    const r = m.result;
    const rows = r.players.map(p => `<tr class="${p.slot === (s ? s.me : -2) ? 'me' : ''}"><td>${p.slot === 0 ? 'CUPMAN' : 'Охотник'}</td><td>${p.nick ? esc(p.nick) : 'бот'}</td><td>${p.kills}</td><td>${p.score}</td></tr>`).join('');
    const table = `<table><thead><tr><th>Роль</th><th>Игрок</th><th>Убийства</th><th>Очки</th></tr></thead><tbody>${rows}</tbody></table>`;
    $('#room-result').innerHTML = `<div class="label">Прошлый матч: ${r.winner === 'cup' ? 'победил CUPMAN' : 'победили охотники'}</div>` + table;
    if (!s || !s.online) return;
    s.ended = true;
    const youWin = s.me >= 0 && ((r.winner === 'cup') === (s.me === 0));
    if (s.me >= 0) (youWin ? Sound.win : Sound.lose)();
    overlay(`<h3 class="${s.me < 0 ? '' : youWin ? 'win' : 'lose'}">${s.me < 0 ? 'МАТЧ ОКОНЧЕН' : youWin ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ'}</h3>
      <div>${r.winner === 'cup' ? 'CUPMAN прошёл все уровни' : 'Охотники поймали CUPMAN'}</div>${table}
      <button id="ov-room">В комнату</button>`);
    $('#ov-room').onclick = () => { endSession(); show('room'); renderRoom(); };
  });

  function lerpSnap(a, b, t, W) {
    const lx = (x0, x1) => (Math.abs(x1 - x0) > W / 2 ? x1 : x0 + (x1 - x0) * t);
    const ly = (y0, y1) => (Math.abs(y1 - y0) > 2 ? y1 : y0 + (y1 - y0) * t);
    return {
      ...b,
      c: [lx(a.c[0], b.c[0]), ly(a.c[1], b.c[1]), b.c[2], b.c[3]],
      h: b.h.map((h, i) => {
        const p = a.h[i];
        if (!p || p[3] !== h[3] && (h[3] === 2 || p[3] === 2)) return h;
        return [lx(p[0], h[0]), ly(p[1], h[1]), h[2], h[3], h[4]];
      }),
    };
  }

  // ---------- сеть: пинг, интерполяция и предсказание своего персонажа ----------
  let rtt = 120;
  net.on('pong', (m) => { const v = performance.now() - m.ts; if (v >= 0 && v < 5000) rtt = rtt * 0.7 + v * 0.3; });
  setInterval(() => { if (session && session.online && net.ready) net.send({ t: 'ping', ts: performance.now() }); }, 2000);

  let predGame = null;
  function predictor(s) {
    if (!predGame || predGame.hunters !== s.hunters || predGame.mapIndex !== s.map) {
      predGame = new Game({ hunters: s.hunters });
      predGame.useMap(s.map);
    }
    return predGame;
  }

  // Своего персонажа двигаем сразу на клиенте (без ожидания сервера)
  // и мягко подтягиваем к позиции сервера.
  function predictMe(s, snap, now, dt) {
    const me = s.me;
    const last = s.snaps[s.snaps.length - 1].s;
    const srv = me === 0 ? last.c : last.h[me - 1];
    if (!srv || last.ph !== 'play' || (me > 0 && srv[3] !== 0)) { s.pe = null; return; }
    const g = predictor(s);
    const open = (x, y) => g.open(x, y);
    const speed = g.speedOf(me, last.lv, last.fr, me > 0 && !!srv[4]);
    if (!s.pe) s.pe = { x: srv[0], y: srv[1], dir: srv[2], want: s.lastInput != null ? s.lastInput : srv[2], moving: true };
    const pe = s.pe;
    g.moveGrid(pe, speed * dt, open, null, true);
    if (s.reconciled !== last) {
      s.reconciled = last;
      // где сервер окажется к моменту, когда до него дойдёт наш ввод
      const lat = Math.min(0.3, rtt / 2000 + 1 / 30);
      const t = { x: srv[0], y: srv[1], dir: srv[2], want: pe.want, moving: true };
      g.moveGrid(t, speed * lat, open, null, true);
      let dx = t.x - pe.x; if (Math.abs(dx) > g.W / 2) dx -= Math.sign(dx) * g.W;
      const dy = t.y - pe.y;
      if (Math.abs(dy) < 1e-3 && Math.abs(dx) < 1.5) pe.x += dx * 0.25;
      else if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1.5) pe.y += dy * 0.25;
      else { pe.x = t.x; pe.y = t.y; pe.dir = t.dir; }
      if (pe.x < -0.5) pe.x += g.W; if (pe.x >= g.W - 0.5) pe.x -= g.W;
    }
    if (me === 0) {
      snap.c = [pe.x, pe.y, pe.dir, pe.moving ? 1 : 0];
      // съедаем точку сразу; если сервер не подтвердит — вернём
      const cx = Math.round(pe.x), cy = Math.round(pe.y);
      if (Math.abs(pe.x - cx) < 0.3 && Math.abs(pe.y - cy) < 0.3) {
        const i = g.idx(cx, cy);
        if (s.dots[i]) { s.ghost.set(i, { v: s.dots[i], at: now }); if (s.dots[i] === 1) Sound.chomp(); s.dots[i] = 0; }
      }
      for (const [i, gd] of s.ghost) if (now - gd.at > 1500) { s.dots[i] = gd.v; s.ghost.delete(i); }
    } else {
      snap.h = snap.h.slice();
      snap.h[me - 1] = [pe.x, pe.y, pe.dir, 0, srv[4]];
    }
  }

  function onlineView(s, now) {
    const dt = Math.min(0.1, (now - s.lastFrame) / 1000);
    s.lastFrame = now;
    const delay = 50;
    const rt = now - delay;
    const sn = s.snaps;
    let snap = { ...sn[sn.length - 1].s };
    for (let i = sn.length - 1; i > 0; i--) {
      if (sn[i - 1].at <= rt) {
        const a = sn[i - 1], b = sn[i];
        const t = Math.max(0, Math.min(1, (rt - a.at) / Math.max(1, b.at - a.at)));
        snap = lerpSnap(a.s, b.s, t, renderer.W);
        break;
      }
    }
    if (s.me >= 0 && !s.ended) predictMe(s, snap, now, dt);
    return snap;
  }

  // ---------- управление ----------
  function sendDir(d) {
    const s = session; if (!s || s.ended) return;
    if (!s.online) { if (!s.paused) s.game.setInput(s.me, d); return; }
    if (s.me < 0) return;
    net.send({ t: 'in', d });
    s.lastInput = d;
    if (s.pe) {
      s.pe.want = d;
      if (predGame) predGame.graceTurn(s.pe, d);
    }
  }
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (screen === 'game' && session) {
      if (e.code in KEYS) { e.preventDefault(); if (!e.repeat) sendDir(KEYS[e.code]); return; }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (!$('#overlay').hidden && !session.ended) { const go = $('#ov-go'); if (go) go.click(); }
        else pauseMenu();
        return;
      }
    }
    if (e.code === 'KeyM') { Sound.toggle(); soundLabel(); toast(Sound.muted ? 'Звук выключен' : 'Звук включён'); }
  });
  // свайпы и экранный джойстик (телефоны)
  let touch0 = null;
  const gameScr = $('#scr-game');
  gameScr.addEventListener('touchstart', (e) => {
    if (e.target.closest('button, .overlay')) return;
    const t = e.touches[0]; touch0 = [t.clientX, t.clientY];
  }, { passive: true });
  gameScr.addEventListener('touchmove', (e) => {
    if (!touch0) return;
    const t = e.touches[0]; const dx = t.clientX - touch0[0], dy = t.clientY - touch0[1];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
    sendDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    touch0 = [t.clientX, t.clientY];
  }, { passive: true });
  gameScr.addEventListener('touchend', () => { touch0 = null; }, { passive: true });
  $$('#dpad button').forEach((b) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      Sound.unlock();
      sendDir(Number(b.dataset.d));
      if (navigator.vibrate) navigator.vibrate(8);
      b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 120);
    });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  $('#btn-pause').addEventListener('click', () => {
    if (!$('#overlay').hidden && session && !session.ended) { const go = $('#ov-go'); if (go) go.click(); } else pauseMenu();
  });

  // ---------- главный цикл ----------
  function frame(now) {
    requestAnimationFrame(frame);
    const s = session;
    if (!s || screen !== 'game') return;
    let snap;
    if (!s.online) {
      if (!s.paused && !s.ended) {
        s.acc += Math.min(0.25, (now - s.last) / 1000);
        while (s.acc >= TICK) { s.game.step(TICK); s.acc -= TICK; handleEvents(s.game.takeEvents(), s); if (!session || session !== s) return; }
      }
      s.last = now;
      snap = s.game.snapshot();
    } else {
      snap = onlineView(s, now);
    }
    renderer.draw({ snap, dots: s.dots, me: s.me, now, winner: s.ended && s.game ? s.game.winner : null });
    $('#hud-score').textContent = snap.sc;
    $('#hud-level').textContent = snap.lv + '/3';
    livesIcons(Math.max(0, snap.li));
  }
  requestAnimationFrame(frame);

  // ---------- установка как приложение ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#btn-install').hidden = false; });
  $('#btn-install').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null; $('#btn-install').hidden = true;
  });
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isIOS && !standalone) $('#ios-hint').hidden = false;
  window.addEventListener('appinstalled', () => { $('#btn-install').hidden = true; toast('CUPMAN установлен'); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // ---------- ссылка-приглашение ----------
  let pendingRoom = null;
  const q = new URLSearchParams(location.search).get('room');
  if (q && /^[A-Z0-9]{5}$/i.test(q)) {
    pendingRoom = q.toUpperCase();
    $('#join-code').value = pendingRoom;
    if (NICK_RE.test(getNick())) { show('online'); }
    else $('#nick-err').textContent = 'Введите ник и нажмите «Онлайн», чтобы войти в комнату ' + pendingRoom;
  }

  // шрифт для canvas
  if (document.fonts) document.fonts.load('8px "Press Start 2P"');
  window.__cup = { startOffline, net, get session() { return session; } };
})();
