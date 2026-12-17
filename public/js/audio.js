// Синтезированные 8-битные звуки (без файлов).
(function () {
  let ctx = null, master = null;
  let muted = localStorage.getItem('cup.muted') === '1';
  let chompFlip = false, lastChomp = 0;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.18;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, type = 'square', vol = 1, endFreq) {
    const c = ensure(); if (!c) return;
    const t = c.currentTime + start;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI -> Гц

  const Sound = {
    unlock() { ensure(); },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('cup.muted', muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 0.18;
      return muted;
    },
    chomp() {
      const now = performance.now();
      if (now - lastChomp < 70) return;
      lastChomp = now;
      chompFlip = !chompFlip;
      tone(chompFlip ? 520 : 390, 0, 0.06, 'square', 0.5, chompFlip ? 380 : 520);
    },
    power() { [0, 4, 7, 12, 16].forEach((s, i) => tone(N(60 + s), i * 0.05, 0.09, 'square', 0.6)); },
    eat() { tone(300, 0, 0.25, 'square', 0.6, 1400); tone(600, 0.05, 0.2, 'triangle', 0.5, 1800); },
    die() {
      for (let i = 0; i < 8; i++) tone(700 - i * 70, i * 0.12, 0.13, 'square', 0.55, 600 - i * 70);
      tone(110, 1.0, 0.4, 'triangle', 0.7, 50);
    },
    catch() { tone(200, 0, 0.12, 'sawtooth', 0.5, 90); tone(880, 0.1, 0.25, 'square', 0.5, 1320); },
    bonus() { tone(N(76), 0, 0.08); tone(N(83), 0.08, 0.08); tone(N(88), 0.16, 0.16); },
    bonusShow() { tone(N(84), 0, 0.06, 'triangle', 0.5); tone(N(91), 0.07, 0.08, 'triangle', 0.5); },
    clear() { [0, 4, 7, 11, 12, 16, 19, 24].forEach((s, i) => tone(N(62 + s), i * 0.07, 0.12, 'square', 0.5)); },
    start() {
      // собственная короткая мелодия
      const mel = [[67, 1], [72, 1], [76, 1], [74, 2], [71, 1], [72, 1], [69, 1], [67, 2], [72, 1], [79, 1], [76, 1], [84, 3]];
      let t = 0;
      for (const [n, l] of mel) { tone(N(n), t, l * 0.11, 'square', 0.45); tone(N(n - 24), t, l * 0.11, 'triangle', 0.6); t += l * 0.12; }
    },
    win() { [72, 76, 79, 84, 79, 84, 88].forEach((n, i) => tone(N(n), i * 0.13, 0.14, 'square', 0.5)); },
    lose() { [72, 67, 64, 60, 55].forEach((n, i) => tone(N(n), i * 0.18, 0.2, 'triangle', 0.7)); },
    click() { tone(900, 0, 0.03, 'square', 0.3); },
  };
  window.Sound = Sound;
})();
