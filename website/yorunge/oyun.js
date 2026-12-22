// Yörünge's page (docs/YORUNGE.md). It only shows: the server (server/api/orbit.mjs) decides the round, the crash
// point and the moment of an escape, and moves the coins. The launch's token comes in the address after '#', so it is in
// no server's log. The app around it (api-game-view.tsx) lends window.sgame_inside and calls three functions of ours.
// No limit, rate or chance is written anywhere on this page (owners, 22 Dec 2026).
(() => {
  'use strict';
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const API = LOCAL ? '' : 'https://api.similarclub.online';
  const token = new URLSearchParams(location.hash.slice(1)).get('token') || '';
  const $ = (id) => document.getElementById(id);
  const root = $('oyun');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coins = (n) => Number(n).toLocaleString('tr-TR');
  const times = (x) => (x / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×';
  /** A multiplier's colour, the same everywhere: blue under 2×, green under 5×, orange above. */
  const tier = (x) => (x >= 500 ? 'high' : x >= 200 ? 'mid' : 'low');
  const store = {
    get: (k) => { try { return localStorage.getItem('yorunge.' + k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem('yorunge.' + k, v); } catch { /* private window */ } },
  };
  const app = (name, arg) => { try { window.sgame_inside?.[name]?.(arg); } catch { /* opened outside the app */ } };
  const text = (el, s) => { if (el.textContent !== s) el.textContent = s; };

  // --- Sound -------------------------------------------------------------------------------------------------------
  let audio = null;
  const clips = {};
  let soundOn = store.get('ses') !== '0';
  function loadSound() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = new AC();
    for (const n of ['launch', 'boom', 'cashout', 'tick', 'coin', 'tap'])
      fetch(`ses/${n}.mp3`).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => audio.decodeAudioData(b, ok, no))).then((b) => (clips[n] = b)).catch(() => {});
  }
  function play(name, volume = 0.7) {
    if (!soundOn || !audio || !clips[name] || document.hidden || away) return;
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const s = audio.createBufferSource();
    const g = audio.createGain();
    g.gain.value = volume;
    s.buffer = clips[name];
    s.connect(g).connect(audio.destination);
    s.start();
  }

  // --- Music -------------------------------------------------------------------------------------------------------
  /** Two loops made for the game: calm on the ground, driving in the air. Quiet, for people talk over them. `from`–`to` is
   *  one turn of the loop; the file goes on a little past it, so an MP3's padding is never heard. */
  const SONGS = { bekle: { from: 0.2, to: 32.2, loud: 1 }, ucus: { from: 17.678, to: 49.1537, loud: 1.4 } };
  /** The music's own volume, 0–100; 0 is off. */
  let level = Math.min(100, Math.max(0, Number(store.get('muzik') ?? 60) || 0));
  let band = null;
  let playing = null;
  function loadSongs() {
    for (const [name, s] of Object.entries(SONGS)) {
      if (s.asked) continue;
      s.asked = true;
      fetch(`ses/${name}.mp3`).then((r) => { if (!r.ok) throw r; return r.arrayBuffer(); }).then((b) => new Promise((ok, no) => audio.decodeAudioData(b, ok, no))).then((b) => { s.clip = b; music(); }).catch(() => { s.asked = false; });
    }
  }
  /** Keeps the song of the moment on: the flight's from the engines' fire to the blast, where it stops dead. */
  function music() {
    if (!audio) return;
    const p = phase();
    if (!band) { band = audio.createGain(); band.connect(audio.destination); }
    // Squared: the ear hears half of the way as half as loud.
    band.gain.setTargetAtTime((level / 100) ** 2, audio.currentTime, 0.04);
    const name = !soundOn || !level || dead ? '' : p === 'ignite' || p === 'fly' ? 'ucus' : 'bekle';
    if (name) loadSongs();
    const t = audio.currentTime;
    if (playing && playing.name !== name) {
      const { src, g } = playing;
      const out = playing.name === 'ucus' ? 0.12 : 0.6;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + out);
      src.stop(t + out + 0.05);
      playing = null;
    }
    const s = SONGS[name];
    if (playing || !s?.clip) return;
    const src = audio.createBufferSource();
    const g = audio.createGain();
    src.buffer = s.clip;
    src.loop = true;
    src.loopStart = s.from;
    src.loopEnd = s.to;
    g.gain.setValueAtTime(0, t);
    if (name === 'ucus') {
      // It opens up with the climb: muffled at the ramp, bright and full about ten seconds later.
      const up = Math.max(0, (now() - view.round.launchAt) / 1000);
      const f = audio.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(Math.min(18_000, 700 * 1.4 ** up), t);
      f.frequency.exponentialRampToValueAtTime(18_000, t + Math.max(0.5, 10 - up));
      g.gain.linearRampToValueAtTime(s.loud, t + 0.5);
      src.connect(f).connect(g).connect(band);
      src.start(t, up < s.to ? up : s.from + ((up - s.from) % (s.to - s.from)));
    } else {
      // After a blast the calm comes back slowly.
      const rest = p === 'done' ? 1.2 : 0;
      g.gain.setValueAtTime(0, t + rest);
      g.gain.linearRampToValueAtTime(s.loud, t + rest + 2);
      src.connect(g).connect(band);
      src.start(t, s.from);
    }
    playing = { name, src, g };
  }

  // --- The server --------------------------------------------------------------------------------------------------
  /** The last word of the server, and how far its clock is ahead of this phone's (the least delayed message knows). */
  let view = null;
  let me = null;
  let ahead = -Infinity;
  const now = () => Date.now() + (Number.isFinite(ahead) ? ahead : 0);
  let cans = [];
  let line = null;
  let tries = 0;
  let dead = false;
  let away = false;

  async function post(path, body) {
    const stop = new AbortController();
    const t = setTimeout(() => stop.abort(), 12_000);
    let r;
    let j;
    try {
      r = await fetch(`${API}/api/orbit/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }), signal: stop.signal, credentials: 'omit' });
      j = await r.json();
    } catch {
      throw Object.assign(new Error('Bağlantı kurulamadı. Tekrar dene.'), { lost: true });
    } finally {
      clearTimeout(t);
    }
    if (!r.ok) throw Object.assign(new Error(j.error || 'Olmadı. Tekrar dene.'), { why: j.why, status: r.status });
    return j;
  }

  const over = (why) => why === 'token_invalid' || why === 'token_expired' || why === 'player_blocked';
  function finish(message) {
    dead = true;
    line?.close();
    music();
    veil(message, 'Oyunu kapat', () => app('closeGame'));
  }

  let opening = false;
  async function open() {
    if (opening || dead || away) return;
    opening = true;
    line?.close();
    line = null;
    try {
      const a = await post('open', {});
      cans = a.cans;
      canTwo = a.seats >= 2;
      ahead = -Infinity;
      drawCans();
      pastFrom(a);
      hear({ ...a.view, me: { ...a.me, balance: a.balance ?? a.me.balance } });
      tries = 0;
      line = new EventSource(`${API}/api/orbit/line?k=${encodeURIComponent(a.line)}`);
      line.onmessage = (e) => hear(JSON.parse(e.data));
      line.onerror = () => {
        // It comes back by itself unless the server turned it away (it restarted): then a new line.
        if (line && line.readyState === 2) again();
      };
    } catch (e) {
      if (over(e.why)) finish(e.message);
      else {
        if (!view) veil(e.lost ? 'Bağlantı bekleniyor…' : e.message);
        again();
      }
    } finally {
      opening = false;
    }
  }
  function again() {
    line?.close();
    line = null;
    tries += 1;
    setTimeout(open, Math.min(10_000, 700 * 2 ** Math.min(tries, 4)) * (0.7 + Math.random() * 0.6));
  }

  /** Taps waiting for their answer. */
  /** What the player set for each of the two fuels of a round, and what is on its way to the server. */
  const seats = ['', '2'].map((n) => ({
    n,
    can: Number(store.get(`bidon${n}`)) || 0,
    on: store.get(`oto${n}`) === '1',
    at: Math.min(10_000, Math.max(110, Math.round(Number(store.get(`oto-at${n}`))) || 200)),
    asking: 0,
    escaping: 0,
  }));
  /** My first or second fuel, as the server told it; null while it is not in this round. */
  const mySeat = (i) => {
    const m = i ? me?.two : me;
    return m && m.fuel > 0 && m.round === view?.round?.id ? m : null;
  };
  const mySeats = () => [mySeat(0), mySeat(1)].filter(Boolean);
  const own = (k) => mySeats().some((m) => m.k === k);
  /** Two fuels on the desk: chosen, or the second one is flying (chosen on another phone). A server from before Çift: never. */
  let canTwo = false;
  let two = store.get('cift') === '1';
  const pair = () => canTwo && (two || !!mySeat(1));
  let told = null;
  let toldAt = 0;
  function mine(m) {
    if (!m) return;
    me = m;
    if (m.balance !== null && m.balance !== undefined && m.balance !== told) {
      const first = told === null;
      told = m.balance;
      if (!first) {
        clearTimeout(toldAt);
        toldAt = setTimeout(() => app('updateAppCoin'), 900);
      }
    }
  }

  function hear(v) {
    const before = view;
    const was = mySeats().filter((m) => m.cashed > 0).map((m) => m.k);
    ahead = Math.max(ahead, v.now - Date.now());
    view = v;
    mine(v.me);
    const r = v.round;
    const old = before?.round;
    if (r && r.id !== old?.id) {
      for (const s of seats) s.escaping = 0;
      seen.clear();
      chutes.length = 0;
      blast = null;
      warned = 9;
      for (const p of v.players) if (p.c > 0) seen.add(p.k);
    }
    if (r && (r.phase === 'fly' || r.phase === 'done' || r.phase === 'ignite')) {
      for (const p of v.players) {
        if (!(p.c > 0) || seen.has(p.k)) continue;
        seen.add(p.k);
        if (!own(p.k)) drop(p.c, `${p.n} ${times(p.c)}`, false);
      }
    }
    for (const i of [0, 1]) {
      const m = mySeat(i);
      if (m?.cashed > 0 && !was.includes(m.k) && old?.id === r.id) won(m, i);
    }
    if (r?.phase === 'done' && old?.id === r.id && old.phase !== 'done') boom(r.crash);
    if (v.closed) veil('Yörünge şu an kapalı. Açılınca burada devam eder.');
    else if (!dead) veil(null);
    draw();
  }

  const cheered = [0, 0];
  function won(m, i) {
    if (cheered[i] === m.k) return;
    cheered[i] = m.k;
    drop(m.cashed, `Sen ${times(m.cashed)}`, true);
    play('cashout', 0.8);
    app('eventVibrat', '40');
    pour(i);
  }

  /** The win flies from the button into the wallet; its number starts counting when the first coin is there. */
  const FLY = 620;
  const COUNT = 800;
  let landAt = 0;
  for (const n of ['jeton', 'al', 'kac', 'bekle', 'isik', 'sampiyon', 'ikinci', 'ucuncu', 'basamak-1', 'basamak-2', 'basamak-3']) new Image().src = `img/${n}.webp`;
  function pour(i) {
    if (still || !root.animate) return;
    landAt = performance.now() + FLY;
    const o = root.getBoundingClientRect();
    const from = (faces.find((f) => f.i === i && f.main.offsetWidth) ?? faces[0]).main.getBoundingClientRect();
    const to = $('yukle').getBoundingClientRect();
    const bx = to.left - o.left + 16;
    const by = to.top - o.top + to.height / 2;
    for (let i = 0; i < 14; i++) {
      const ax = from.left - o.left + from.width / 2 + (Math.random() - 0.5) * 56;
      const ay = from.top - o.top + 14 + Math.random() * 14;
      // Bent towards the middle of the stage, as poured.
      const mx = Math.min(ax, bx) - 96 + Math.random() * 26;
      const my = (ay + by) / 2;
      const path = [];
      for (let n = 0; n <= 10; n++) {
        const q = n / 10;
        const x = (1 - q) * (1 - q) * ax + 2 * (1 - q) * q * mx + q * q * bx;
        const y = (1 - q) * (1 - q) * ay + 2 * (1 - q) * q * my + q * q * by;
        path.push({ transform: `translate(${x - 13}px, ${y - 13}px) scale(${0.6 + 0.55 * Math.sin(Math.PI * q)})`, opacity: n ? 1 : 0 });
      }
      const c = document.createElement('img');
      c.src = 'img/jeton.webp';
      c.alt = '';
      c.className = 'coin';
      root.append(c);
      setTimeout(() => c.remove(), FLY + i * 42 + 1_500);
      c.animate(path, { duration: FLY, delay: i * 42, easing: 'cubic-bezier(.4, .1, .5, .95)', fill: 'both' }).onfinish = () => {
        c.remove();
        if (!i) play('coin', 0.45);
        if (i % 3 === 0) $('yukle').animate([{ transform: 'none' }, { transform: 'scale(1.08)' }, { transform: 'none' }], { duration: 130 });
      };
    }
  }
  /** The wallet's number: what is spent goes at once, what comes in is counted up. */
  let held = null;
  let count = null;
  function purse() {
    const b = me?.balance ?? null;
    const goal = count ? count.to : held;
    if (b !== goal) {
      if (b === null || held === null || b < goal || still) {
        count = null;
        held = b;
      } else count = { from: held, to: b, at: Math.max(performance.now(), landAt) };
    }
    if (count) {
      const q = Math.max(0, (performance.now() - count.at) / COUNT);
      held = q >= 1 ? count.to : Math.round(count.from + (count.to - count.from) * (1 - (1 - q) ** 3));
      if (q >= 1) count = null;
    }
    text($('balance'), held === null ? '–' : coins(held));
  }
  function boom(crash) {
    const g = geo();
    const at = pathAt(g, climb(crash));
    blast = { x: at.x, y: at.y, t: performance.now() };
    play('boom', 0.75);
    if (mySeats().some((m) => m.cashed === 0)) app('eventVibrat', '180');
    if (!still) {
      $('stage').classList.remove('shake');
      void $('stage').offsetWidth;
      $('stage').classList.add('shake');
    }
  }

  // --- What the player does ----------------------------------------------------------------------------------------
  const ref = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

  async function buy(i) {
    const r = view?.round;
    const s = seats[i];
    if (!r || s.asking || !s.can) return;
    if (me && me.balance !== null && me.balance < s.can) return toast('Jetonun yetmiyor', true);
    s.asking += 1;
    draw();
    const body = { round: r.id, amount: s.can, auto: s.on ? s.at : null, ref: ref(), seat: i };
    try {
      let a;
      try {
        a = await post('fuel', body);
      } catch (e) {
        // The answer was lost: the same request again takes nothing twice.
        if (!e.lost) throw e;
        a = await post('fuel', body);
      }
      play('coin', 0.7);
      if (view?.round?.id === r.id) mine(a.me);
    } catch (e) {
      if (over(e.why)) finish(e.message);
      else toast(e.message, e.why === 'insufficient_funds');
    } finally {
      s.asking -= 1;
      draw();
    }
  }
  async function escape(i) {
    const r = view?.round;
    const s = seats[i];
    if (!r || s.escaping === r.id) return;
    s.escaping = r.id;
    draw();
    try {
      const a = await post('escape', { round: r.id, seat: i });
      if (view?.round?.id !== r.id) return;
      mine(a.me);
      const m = mySeat(i);
      if (m?.cashed > 0) {
        seen.add(m.k);
        won(m, i);
      }
    } catch (e) {
      if (over(e.why)) finish(e.message);
      else if (view?.round?.id === r.id && !(mySeat(i)?.cashed > 0)) toast(e.message);
      // A tap that never reached the server may be tried again.
      if (e.lost && view?.round?.id === r.id) s.escaping = 0;
    } finally {
      draw();
    }
  }

  /** The three sets of controls: the one of Tek, the two of Çift. `i`: whose fuel it sets. */
  const faces = [$('one'), ...document.querySelectorAll('.half')].map((el, x) => ({
    i: x === 2 ? 1 : 0,
    auto: el.querySelector('.auto'),
    on: el.querySelector('.on'),
    at: el.querySelector('output'),
    can: el.querySelector('.can'),
    main: el.querySelector('.main'),
    word: el.querySelector('.main span'),
    sub: el.querySelector('.main small'),
    down: el.querySelector('.down'),
    up: el.querySelector('.up'),
    less: el.querySelector('.less'),
    extra: el.querySelector('.extra'),
  }));
  /** Steps that grow with the multiplier; held down it runs. */
  const stepOf = (x) => (x < 200 ? 10 : x < 500 ? 25 : x < 1_000 ? 50 : x < 2_000 ? 100 : 500);
  function nudge(i, dir) {
    const s = seats[i];
    s.at = Math.min(10_000, Math.max(110, s.at + dir * (dir > 0 ? stepOf(s.at) : stepOf(s.at - 1))));
    s.on = true;
    store.set(`oto${s.n}`, '1');
    store.set(`oto-at${s.n}`, String(s.at));
    draw();
  }
  function pick(i, n) {
    seats[i].can = n;
    store.set(`bidon${seats[i].n}`, String(n));
    play('tap', 0.5);
    draw();
  }
  const canBeside = (i, dir) => cans[cans.indexOf(seats[i].can) + dir];
  for (const f of faces) {
    f.main.onclick = () => what(f.i).act?.(f.i);
    f.on.onclick = () => {
      const s = seats[f.i];
      s.on = !s.on;
      store.set(`oto${s.n}`, s.on ? '1' : '0');
      play('tap', 0.5);
      draw();
    };
    for (const [e, dir] of [[f.down, -1], [f.up, 1]]) {
      let t = 0;
      const end = () => clearTimeout(t);
      const run = (ms) => { t = setTimeout(() => { nudge(f.i, dir); run(90); }, ms); };
      e.addEventListener('pointerdown', () => run(420));
      for (const n of ['pointerup', 'pointerleave', 'pointercancel']) e.addEventListener(n, end);
      e.onclick = () => { play('tap', 0.4); nudge(f.i, dir); };
    }
    if (f.can) for (const [e, dir] of [[f.less, -1], [f.extra, 1]]) e.onclick = () => { const n = canBeside(f.i, dir); if (n) pick(f.i, n); };
  }
  $('mode').onclick = () => {
    if (two && mySeat(1) && phase() !== 'done') return toast('İkinci yakıtın bu turda. Tur bitince Tek’e geçebilirsin.');
    two = !two;
    store.set('cift', two ? '1' : '0');
    play('tap', 0.5);
    draw();
  };
  $('yukle').onclick = $('toastGo').onclick = () => app('showRecharge', '');
  $('past').onclick = () => { play('tap', 0.4); $('turns').showModal?.(); };
  $('turnsClose').onclick = () => $('turns').close();
  // A tap beside a window closes it.
  for (const id of ['turns', 'how']) $(id).addEventListener('click', (e) => { if (e.target === $(id) && (e.clientX || e.clientY)) { const b = $(id).getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) $(id).close(); } });
  $('nasil').onclick = () => $('how').showModal?.();
  $('howClose').onclick = () => $('how').close();
  /** The speaker silences everything; the note opens the music's own volume. */
  function sounds() {
    store.set('ses', soundOn ? '1' : '0');
    store.set('muzik', String(level));
    $('ses').setAttribute('aria-pressed', String(soundOn));
    $('muzik').setAttribute('aria-pressed', String(soundOn && level > 0));
    $('duzey').value = String(level);
    $('duzey').style.setProperty('--v', `${level}%`);
    music();
  }
  $('ses').onclick = () => { soundOn = !soundOn; sounds(); play('tap', 0.5); };
  let mixerT = 0;
  function mixer(open) {
    $('kisma').hidden = !open;
    $('muzik').setAttribute('aria-expanded', String(open));
    clearTimeout(mixerT);
    if (open) mixerT = setTimeout(() => mixer(false), 6_000);
  }
  $('muzik').onclick = () => { play('tap', 0.5); mixer($('kisma').hidden); };
  // Turning the music up with all sound off wants to be heard.
  $('duzey').oninput = () => { level = Number($('duzey').value); if (level) soundOn = true; sounds(); mixer(true); };
  document.addEventListener('pointerdown', (e) => { if (!$('kisma').hidden && !e.target.closest('#kisma, #muzik')) mixer(false); });
  sounds();
  document.addEventListener('pointerdown', () => { if (audio?.state === 'suspended' && !away) audio.resume().catch(() => {}); });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // --- What the app says -------------------------------------------------------------------------------------------
  window.recharge_end = () => {
    hush();
    post('balance', {}).then((a) => { if (me) mine({ ...me, balance: a.balance }); draw(); }).catch(() => {});
  };
  window.application_enter_background = () => {
    away = true;
    audio?.suspend().catch(() => {});
    line?.close();
    line = null;
  };
  window.application_enter_foreground = () => {
    away = false;
    if (soundOn) audio?.resume().catch(() => {});
    void open();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio?.suspend().catch(() => {});
    else if (soundOn && !away) audio?.resume().catch(() => {});
    if (!document.hidden && !line && !opening) void open();
  });
  window.addEventListener('online', () => { if (!line) void open(); });

  // --- Words on the screen -----------------------------------------------------------------------------------------
  let toastT = 0;
  function toast(s, recharge = false) {
    text($('toastText'), s);
    $('toastGo').hidden = !recharge;
    $('toast').hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(hush, recharge ? 6_000 : 3_200);
  }
  function hush() {
    $('toast').hidden = true;
  }
  function veil(s, button, act) {
    $('veil').hidden = !s;
    if (!s) return;
    text($('veilText'), s);
    $('veilGo').hidden = !button;
    if (button) {
      text($('veilGo'), button);
      $('veilGo').onclick = act;
    }
  }
  const CAN_ART = { 10: 1, 50: 2, 100: 3, 500: 4, 1000: 5, 5000: 6 };
  /** An amount in metal numerals; one we have no picture of is written. */
  function amount(el, n) {
    if (el.dataset.amount === String(n)) return;
    el.dataset.amount = n;
    if (!CAN_ART[n]) return void el.replaceChildren(coins(n));
    const img = document.createElement('img');
    img.className = 'num';
    img.src = `img/sayi-${CAN_ART[n]}.webp`;
    img.alt = coins(n);
    el.replaceChildren(img);
  }
  function drawCans() {
    for (const s of seats) if (!cans.includes(s.can)) s.can = cans.includes(100) ? 100 : cans[0] || 0;
    $('cans').replaceChildren(
      ...cans.map((n) => {
        const b = document.createElement('button');
        b.type = 'button';
        amount(b, n);
        b.className = `can${CAN_ART[n] ?? 2}`;
        b.dataset.n = n;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', `${coins(n)} jetonluk bidon`);
        b.onclick = () => pick(0, n);
        return b;
      }),
    );
  }

  /** The phase by the clock: the countdown and the launch come on time even when a message is late. */
  function phase() {
    const r = view?.round;
    if (!r) return 'wait';
    if (r.phase === 'done') return 'done';
    const t = now();
    if (r.phase === 'bet') return t < r.betUntil ? 'bet' : 'ignite';
    // Once the engines are lit the clock alone launches: the server's next word may come only when someone leaves.
    return t < r.launchAt ? 'ignite' : 'fly';
  }
  const multNow = () => {
    const r = view?.round;
    if (!r) return 100;
    if (r.phase === 'done') return r.crash;
    return phase() === 'fly' ? Math.max(100, Math.floor(100 * Math.exp((view.rate * (now() - r.launchAt)) / 1000))) : 100;
  };

  /** What the button of a fuel is now. */
  function what(i) {
    const p = phase();
    const s = seats[i];
    const m = mySeat(i);
    if (p === 'bet') {
      if (s.asking) return { word: 'Alınıyor…', sub: '' };
      if (!s.can) return { word: 'Yakıt şu an yok', sub: '' };
      return { word: m ? 'Yakıt ekle' : 'Yakıt al', sub: `${coins(s.can)} jeton`, act: buy };
    }
    if (p === 'ignite') return { word: m ? 'Tutun, kalkıyoruz' : 'Kalkıyor…', sub: '' };
    if (p === 'fly') {
      if (!m) return { word: 'Sıradaki turu bekle', sub: '' };
      if (m.cashed > 0) return { word: 'İndin', sub: `+${coins(m.payout)} jeton` };
      if (s.escaping === view.round.id) return { word: 'Kaçıyorsun…', sub: '' };
      return { word: 'Kaç', sub: `${coins(Math.floor((m.fuel * multNow()) / 100))} jeton`, act: escape, escape: true };
    }
    if (p === 'done' && m && pair()) return m.cashed > 0 ? { word: 'İndin', sub: `+${coins(m.payout)} jeton` } : { word: 'Yandı', sub: `${coins(m.fuel)} jeton` };
    return { word: p === 'done' ? 'Yeni roket geliyor' : 'Bekle', sub: '' };
  }

  function drawButtons() {
    const both = pair();
    for (const [x, f] of faces.entries()) {
      if (both === !x) continue;
      const w = what(f.i);
      text(f.word, w.word);
      text(f.sub, w.sub);
      f.main.disabled = !w.act;
      f.main.classList.toggle('escape', !!w.escape);
      f.main.classList.toggle('won', w.word === 'İndin');
    }
  }
  /** The desk: one fuel or two, the cans, each one's automatic escape. */
  function drawDesk(p) {
    const both = pair();
    $('mode').hidden = !canTwo;
    $('mode').setAttribute('aria-checked', String(both));
    root.classList.toggle('two', both);
    for (const o of $('cans').children) o.setAttribute('aria-checked', String(Number(o.dataset.n) === seats[0].can));
    for (const f of faces) {
      const s = seats[f.i];
      const m = p === 'done' ? null : mySeat(f.i);
      const on = m ? !!m.auto : s.on;
      f.auto.classList.toggle('locked', !!m);
      f.auto.classList.toggle('idle', !on);
      f.on.setAttribute('aria-checked', String(on));
      text(f.at, times(m?.auto || s.at));
      if (!f.can) continue;
      f.can.className = `can can${CAN_ART[s.can] ?? 2}`;
      amount(f.can, s.can);
      f.less.disabled = !canBeside(f.i, -1);
      f.extra.disabled = !canBeside(f.i, 1);
    }
  }

  /** The dial, every frame: the countdown, the climb. */
  /** The big number, in its own span (its light is painted through the letters). */
  const big = $('mult').appendChild(document.createElement('span'));
  const digits = (s) => text(big, s);
  /** Passing one of these knocks in the hand and makes the number jump. */
  const MILESTONES = [200, 300, 500, 1_000, 2_000, 5_000, 10_000, 20_000];
  /** Words of praise on the way up, in the multiplier's colour, each coming in its own way. */
  const CHEER = {
    110: ['GÜZEL', 'gather'],
    150: ['SÜPER', 'rise'],
    250: ['HARİKA', 'focus'],
    400: ['MÜKEMMEL', 'type'],
    600: ['MÜTHİŞ', 'land'],
    1_000: ['İNANILMAZ', 'turn'],
    2_000: ['EFSANE', 'open'],
    5_000: ['EFSANE', 'open'],
    10_000: ['EFSANE', 'open'],
    20_000: ['EFSANE', 'open'],
  };
  const MIDDLE = (i, n) => i - (n - 1) / 2;
  /** How the i-th of n letters comes in: `gap` ms after the one before it, for `ms`. */
  const ENTER = {
    // Set wide apart, they close up.
    gather: { gap: 0, ms: 520, from: (i, n) => ({ transform: `translateX(${MIDDLE(i, n) * 14}px)`, opacity: 0 }) },
    // One by one from below.
    rise: { gap: 60, ms: 340, from: () => ({ transform: 'translateY(16px)', opacity: 0 }) },
    // One by one out of the blur.
    focus: { gap: 70, ms: 420, from: () => ({ filter: 'blur(9px)', transform: 'scale(1.5)', opacity: 0 }) },
    // Written letter by letter.
    type: { gap: 90, ms: 60, from: () => ({ opacity: 0 }) },
    // The whole word comes from the front and lands.
    land: { gap: 0, ms: 300, from: (i, n) => ({ transform: `translateX(${MIDDLE(i, n) * 24}px) scale(2.3)`, filter: 'blur(5px)', opacity: 0 }) },
    // One by one, each turning up to face us.
    turn: { gap: 65, ms: 420, from: () => ({ transform: 'perspective(200px) rotateX(-95deg)', opacity: 0 }) },
    // From the middle to both sides, slowly.
    open: { gap: 0, ms: 760, from: (i, n) => ({ transform: `translateX(${MIDDLE(i, n) * -13}px)`, filter: 'blur(6px)', opacity: 0 }) },
  };
  let cheerT = 0;
  function cheer(what) {
    clearTimeout(cheerT);
    const box = $('cheer');
    box.classList.remove('on');
    if (!what) return;
    const [word, how] = what;
    const e = ENTER[how];
    const w = document.createElement('span');
    const letters = [...word].map((c) => {
      const l = document.createElement('i');
      l.textContent = c;
      return l;
    });
    w.append(...letters);
    box.replaceChildren(w);
    box.classList.add('on');
    // The narrowest phones: the longest word a little smaller.
    w.style.fontSize = `${Math.min(1, box.offsetWidth / w.offsetWidth)}em`;
    const n = letters.length;
    const all = e.ms + e.gap * (n - 1);
    if (!still && w.animate) {
      letters.forEach((l, i) => {
        l.animate([e.from(i, n), { transform: 'none', filter: 'none', opacity: 1 }], { duration: e.ms, delay: i * e.gap, easing: 'cubic-bezier(.2, .75, .25, 1)', fill: 'backwards' });
        // A light runs over the metal once the word stands.
        l.animate([{ backgroundPosition: '130% 0, 0 0' }, { backgroundPosition: '-30% 0, 0 0' }], { duration: 420, delay: all + i * 45, easing: 'linear' });
      });
      w.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.8 }, { transform: 'scale(1.09)', opacity: 0 }], { duration: 1_800, delay: all, easing: 'ease-out', fill: 'forwards' });
    }
    cheerT = setTimeout(cheer, all + 1_800);
  }
  let passed = 100;
  let praised = 100;
  function milestone(x) {
    root.dataset.heat = tier(x);
    if (x < praised) praised = 100;
    const c = Object.keys(CHEER).map(Number).filter((n) => n <= x).pop() ?? 100;
    if (c > praised) {
      praised = c;
      if (x <= c * 1.05) cheer(CHEER[c]);
    }
    if (x < passed) passed = 100;
    const m = MILESTONES.filter((n) => n <= x).pop() ?? 100;
    if (m <= passed) return;
    passed = m;
    // Opened in the middle of a climb: no knock for what was passed before.
    if (x > m * 1.05) return;
    $('mult').classList.remove('pop');
    void $('mult').offsetWidth;
    $('mult').classList.add('pop');
    if (mySeats().some((m) => m.cashed === null)) app('eventVibrat', '20');
  }
  /** The countdown's ring: ten lights go out one by one, a comet goes round once in two seconds. */
  let second = -1;
  function countdown(left) {
    const lit = Math.min(10, left / 1000);
    const whole = Math.floor(lit);
    const dash = `${'9 1 '.repeat(whole)}${((lit - whole) * 9).toFixed(2)} 200`;
    $('ringLit').setAttribute('stroke-dasharray', dash);
    $('ringGlow').setAttribute('stroke-dasharray', dash);
    if (!still) $('comet').setAttribute('transform', `rotate(${((-left * 0.18) % 360).toFixed(1)} 60 60)`);
    const s = Math.max(0, Math.ceil(left / 1000));
    digits(String(s));
    if (s === second) return;
    second = s;
    root.classList.toggle('soon', s <= 3);
    $('mult').classList.remove('beat');
    void $('mult').offsetWidth;
    $('mult').classList.add('beat');
  }
  let warned = 9;
  function drawDial() {
    const p = phase();
    const r = view?.round;
    if (root.dataset.phase !== p) {
      if (p === 'fly' && root.dataset.phase === 'ignite') {
        play('launch', 0.7);
        if (mySeats().length) app('eventVibrat', '60');
      }
      root.dataset.phase = p;
      music();
      cheer();
      draw();
    }
    if (p === 'bet') {
      root.dataset.heat = 'low';
      const s = Math.max(0, Math.ceil((r.betUntil - now()) / 1000));
      if (s <= 3 && s > 0 && s < warned) play('tick', 0.6);
      warned = s;
      text($('note'), 'Kalkışa');
      countdown(Math.max(0, r.betUntil - now()));
      full = Math.max(full, r.betUntil - now());
      $('rail').style.clipPath = `inset(0 ${(100 * (1 - Math.min(1, (r.betUntil - now()) / full))).toFixed(1)}% 0 0)`;
    } else {
      $('rail').style.clipPath = p === 'fly' ? 'inset(0)' : 'inset(0 100% 0 0)';
      if (p === 'ignite') {
        text($('note'), 'Motorlar ateşlendi');
        digits('Kalkış!');
      } else if (p === 'fly') {
        text($('note'), 'Yükseliyor');
        digits(times(multNow()));
        milestone(multNow());
      } else if (p === 'done') {
        text($('note'), r.crash <= 100 ? 'Rampada patladı' : 'Patladı');
        digits(times(r.crash));
      } else {
        text($('note'), 'Yeni roket hazırlanıyor');
        digits('');
      }
    }
    if (p === 'fly') drawButtons();
    // The rocket is gone from under the table: over a room there is height for more rows.
    const lift = p === 'ignite' || (p === 'fly' && now() - r.launchAt < 2_600);
    if (lift !== root.classList.contains('lift')) {
      root.classList.toggle('lift', lift);
      wholeRows(true);
    }
  }
  let full = 1;

  let lastKey = '';
  /** The last 100 blasts, newest first: read when the page opens, then each round as it blows up (`pastId`: the newest). */
  let past = [];
  let pastId = null;
  function pastFrom(a) {
    past = a.history ?? [];
    pastId = a.view.round?.phase === 'done' ? a.view.round.id : null;
  }
  /** The numbers alone: a hundred small × signs would only be noise. */
  const chip = (tag, x) => {
    const e = document.createElement(tag);
    e.textContent = times(x).replace('×', '');
    e.className = tier(x);
    return e;
  };
  /** The last 50 flights side by side, newest first: how high each one got (log scale). Only the highest carries its number. */
  function drawPast() {
    if (!past.length) return;
    const some = past.slice(0, 50);
    const peak = Math.max(...some);
    const top = Math.log(Math.max(1000, peak) / 100) * 1.06;
    const high = (x) => Math.max(0.025, Math.log(x / 100) / top);
    const best = some.indexOf(peak);
    $('trails').replaceChildren(...some.map((x, i) => {
      const e = document.createElement('i');
      e.className = tier(x);
      e.style.height = `${(high(x) * 100).toFixed(1)}%`;
      if (i === best) {
        const b = document.createElement('b');
        b.textContent = times(x);
        // Its number stays inside the picture at both ends.
        b.className = i < some.length * 0.12 ? 'first' : i > some.length * 0.88 ? 'end' : '';
        e.append(b);
      }
      return e;
    }));
    let under = -1;
    $('heights').replaceChildren(...[200, 500, 1000, 5000, 10000, 50000].filter((x) => high(x) < 1 && high(x) - under > 0.2 && (under = high(x))).map((x) => {
      const e = document.createElement('i');
      e.style.bottom = `${(high(x) * 100).toFixed(1)}%`;
      e.textContent = `${x / 100}×`;
      return e;
    }));
  }
  let crewKey = '';
  let topKey = '';
  /** Everything that changes with a message or a tap. */
  /** Someone's profile photo; the first letter of their name while it loads and when there is none. */
  function face(x) {
    const el = document.createElement('i');
    const letter = [...x.n][0] ?? '';
    el.className = `face t${(letter.codePointAt(0) ?? 0) % 5}`;
    el.textContent = letter;
    if (x.f) {
      const img = new Image();
      img.alt = '';
      // In the browser's cache from the round before: painted with its row, not a moment after.
      img.decoding = 'sync';
      img.onerror = () => img.remove();
      img.src = `${API}/api/orbit/face/${x.f}`;
      el.append(img);
    }
    return el;
  }
  /** The table is written again on every change; a row keeps the photo it has, so none of them blinks. */
  let rowFaces = new Map();
  let facesOf = null;
  function rowFace(x) {
    if (facesOf !== view.round?.id) {
      facesOf = view.round?.id;
      rowFaces = new Map();
    }
    let el = rowFaces.get(x.k);
    if (!el) rowFaces.set(x.k, (el = face(x)));
    return el;
  }
  function draw() {
    if (!view) return;
    const r = view.round;
    const p = phase();
    text($('turn'), r ? `Tur ${coins(r.id)}` : '');
    purse();
    const m = $('mine');
    const mines = mySeats();
    const out = mines.filter((x) => x.cashed > 0);
    const sum = (list, of) => coins(list.reduce((n, x) => n + x[of], 0));
    m.className = 'mine';
    if (!mines.length) text(m, '');
    else if (out.length) {
      m.classList.add('won');
      text(m, `Kaçtın: ${out.map((x) => times(x.cashed)).join(' ve ')}\n+${sum(out, 'payout')} jeton`);
    } else if (p === 'done') {
      m.classList.add('lost');
      text(m, `${sum(mines, 'fuel')} jetonluk yakıtın yandı`);
    } else text(m, `Yakıtın ${mines.map((x) => coins(x.fuel)).join(' + ')}${mines.length === 1 && mines[0].auto ? `, otomatik kaçış ${times(mines[0].auto)}` : ''}`);
    drawDesk(p);

    if (r && p === 'done' && r.crash && r.id !== pastId) {
      pastId = r.id;
      past = [r.crash, ...past].slice(0, 100);
    }
    const lk = past.join();
    if (lk !== lastKey) {
      lastKey = lk;
      $('last').replaceChildren(...past.slice(0, 20).map((x) => chip('i', x)));
      $('grid').replaceChildren(...past.map((x) => chip('li', x)));
      drawPast();
    }

    text($('count'), r?.players ? `${coins(r.players)} kişi` : 'Roket boş');
    text($('fuel'), r?.players ? coins(r.fuel) : '');
    const ck = `${r?.id}|${p === 'done'}|${view.players.map((x) => `${x.k}:${x.b}:${x.c}`).join()}`;
    if (ck !== crewKey) {
      crewKey = ck;
      $('crew').replaceChildren(
        ...[...view.players].sort((a, b) => own(b.k) - own(a.k)).map((x) => {
          const li = document.createElement('li');
          const n = document.createElement('span');
          const b = document.createElement('b');
          const out = document.createElement('em');
          const self = own(x.k);
          n.textContent = self ? 'Sen' : x.n;
          b.textContent = coins(x.b);
          out.textContent = x.c > 0 ? times(x.c) : p === 'done' ? 'yandı' : '–';
          if (x.c > 0) out.className = tier(x.c);
          li.append(rowFace(x), n, b, out);
          li.className = `${x.c > 0 || p !== 'done' ? '' : 'burnt'}${self ? ' me' : ''}`;
          return li;
        }),
      );
      wholeRows();
    }

    const tk = p === 'done' ? `${r.id}:${view.top.map((x) => x.k).join()}` : '';
    if (tk !== topKey) {
      topKey = tk;
      clearTimeout(topT);
      $('top').hidden = true;
      root.classList.remove('podium');
      stoodAt = 0;
      if (tk && view.top.length) {
        const won = [];
        text($('topTitle'), own(view.top[0].k) ? 'ŞAMPİYON SENSİN' : 'KAZANANLAR');
        $('best').replaceChildren(
          ...view.top.map((x, i) => {
            const li = document.createElement('li');
            if (own(x.k)) li.className = 'me';
            const hero = document.createElement('img');
            hero.src = `img/${['sampiyon', 'ikinci', 'ucuncu'][i]}.webp`;
            hero.alt = '';
            const n = document.createElement('span');
            n.append(face(x), own(x.k) ? 'Sen' : x.n);
            const c = document.createElement('b');
            c.textContent = times(x.c);
            c.className = tier(x.c);
            const w = document.createElement('em');
            w.textContent = `+${coins(x.p)}`;
            won.push([w, x.p]);
            const card = document.createElement('div');
            card.append(n, c, w);
            li.append(hero, card);
            return li;
          }),
        );
        topT = setTimeout(() => {
          $('top').hidden = false;
          root.classList.add('podium');
          stoodAt = performance.now();
          // The third stands first, the champion last (oyun.css); each prize counts up once its step is there.
          won.forEach(([w, all], i) => countUp(w, all, (won.length - 1 - i) * 200 + 350));
        }, 900);
      }
    }
    drawButtons();
  }
  let topT = 0;
  /** Since when the winners stand: whoever still floats in the sky fades then, not to cross them. */
  let stoodAt = 0;
  function countUp(el, all, after) {
    if (still) return;
    const from = performance.now() + after;
    el.textContent = '+0';
    const step = (t) => {
      const q = Math.min(1, Math.max(0, (t - from) / 700));
      el.textContent = `+${coins(Math.round(all * (1 - (1 - q) ** 3)))}`;
      if (q < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /** The table ends with a whole row; the rest is a scroll away. */
  function wholeRows(slide = false) {
    const ul = $('crew');
    const row = ul.firstElementChild?.offsetHeight;
    const was = ul.clientHeight;
    ul.style.maxHeight = '';
    if (row && ul.scrollHeight > ul.clientHeight + 1) ul.style.maxHeight = `${Math.max(1, Math.floor(ul.clientHeight / row)) * row}px`;
    if (slide && !still && ul.clientHeight > was) ul.animate([{ maxHeight: `${was}px` }, { maxHeight: `${ul.clientHeight}px` }], { duration: 350, easing: 'ease-out' });
  }

  // --- The stage ---------------------------------------------------------------------------------------------------
  const cv = $('sky');
  const cx = cv.getContext('2d');
  const pic = {};
  for (const [k, f] of Object.entries({ sky1: 'gok-1', sky2: 'gok-2', sky3: 'gok-3', ground: 'us', moon: 'ay', station: 'istasyon', ringed: 'halkali', rock: 'goktasi', galaxy: 'galaksi', ramp: 'rampa', rocket: 'roket', roll: 'roket-don', fire0: 'alev-1', fire1: 'alev-2', fire2: 'alev-3', puff0: 'bulut-1', puff1: 'bulut-2', puff2: 'bulut-3', blast0: 'patlama-1', blast1: 'patlama-2', blast2: 'patlama-3', chute: 'parasut', mine: 'parasut-ben', diver: 'kacis' })) {
    const i = new Image();
    i.src = `img/${f}.webp`;
    // Decoded now, not at the launch or the blast.
    i.decode?.().catch(() => {});
    pic[k] = i;
  }
  const put = (i, ...a) => { if (i.complete && i.naturalWidth) cx.drawImage(i, ...a); };

  let W = 0;
  let H = 0;
  function size() {
    const b = $('stage').getBoundingClientRect();
    const d = Math.min(2.5, window.devicePixelRatio || 1);
    W = b.width;
    H = b.height;
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
    cx.setTransform(d, 0, 0, d, 0, 0);
    wholeRows();
  }
  new ResizeObserver(size).observe($('stage'));

  /** Over a room the stage is low (the same height as in oyun.css). */
  const low = matchMedia('(max-height: 600px)');
  const tableEnd = () => (low.matches ? 124 : 132);
  /** Over a room it starts just as it does on the full screen: near, at the left (owners, 22 Dec 2026). */
  const rocketSize = () => Math.min(112, Math.max(58, Math.min(H * 0.345, W * 0.28)));
  /** The launch site: the ramp's width and where its picture stands, so that the rocket lies on the rail. */
  const rampOf = (g, size) => {
    const w = Math.min(W * 0.48, 215, H * 0.8) * Math.max(1, size / 86);
    const h = (w * 494) / 600;
    return { w, h, x: g.ax + 0.899 * size * 0.17 - w * 0.448, y: g.ay + 0.439 * size * 0.17 - h * 0.569 };
  };
  const SLOPE = 0.488; // the rail's rise for one step to the right (img/rampa.webp)
  const RAIL = { x: 1 / Math.hypot(1, SLOPE), y: -SLOPE / Math.hypot(1, SLOPE), a: Math.atan2(1, SLOPE) };
  /** Seconds the rocket needs to run along the rail and be out over its end. */
  const RUN = 1;
  let made = null;
  /** Everything about the way up that depends only on the size of the screen: measured once. */
  function geo() {
    const rate = view?.rate ?? 0.075;
    const key = `${W}x${H}|${rate}`;
    if (made?.key === key) return made;
    const size = rocketSize();
    const g = { key, ax: W * 0.17, ay: H - Math.min(80, H * 0.27), bx: W * 0.8, by: Math.max(52 + size * 0.5, H * 0.32) };
    g.ramp = rampOf(g, size);
    // One flight for every screen (owners, 22 Dec 2026): it is worked out for a tall one. Over a room the angle, the speed
    // and the moment are the same; only the camera follows the rocket sooner, so it stays on the short stage.
    const tall = Math.max(H, W * 1.28);
    g.top = tall === H ? g.by : g.ay - (tall - 80 - Math.max(52 + size * 0.5, tall * 0.32));
    // Along the rail until the engine is past its end (and past the tower on it).
    g.run = Math.min(g.ramp.w * 0.342 + size * 0.5, (g.bx - g.ax) * 0.62);
    g.ex = g.ax + RAIL.x * g.run;
    g.ey = g.ay + RAIL.y * g.run;
    const rest = Math.hypot(g.bx - g.ex, g.top - g.ey) * 1.08;
    g.arm = rest / 3;
    g.u0 = g.run / (g.run + rest);
    g.q0 = (rate * RUN) / Math.log(topOf(100));
    // How the tall flight's height is fitted in: as it is up to the rail's end, then ever closer to the top.
    const more = Math.max(1, (g.ey - g.top) / Math.max(1, g.ey - g.by));
    g.fit = 0;
    if (more > 1.001) for (let i = 0; i < 60; i++) g.fit = more * (1 - Math.exp(-Math.max(1e-3, g.fit || more)));
    // Where the launch site has got to on the screen, in steps of 1/60 s: the rocket's own way is taken off, frame by frame.
    g.left = [{ x: 0, y: 0 }];
    let x = 0;
    let y = 0;
    for (let i = 1; i <= 360; i++) {
      const t = i / 60;
      const at = pathAt(g, way(g, (rate * t) / Math.log(topOf(100 * Math.exp(rate * t)))));
      const v = pace(g, t - 1 / 120) / 60;
      x += v * Math.sin(at.a);
      y -= v * Math.cos(at.a);
      g.left.push({ x: Math.min(0, at.x - g.ax - x), y: Math.max(0, at.y - g.ay - y) });
    }
    return (made = g);
  }
  /** Seconds of even acceleration. */
  const BURN = 5;
  /** Its speed, in pixels a second: full throttle from the first moment, evenly faster; later on it still gains. */
  const pace = (g, t) => ((2 * g.run) / RUN ** 2) * (t < BURN ? t : BURN * (1 + 0.25 * Math.log(1 + (t - BURN) / (0.25 * BURN))));
  /** How far it has come at that speed, in pixels. */
  const track = (g, t) => {
    const late = Math.max(0, t - BURN);
    const b = 0.25 * BURN;
    return ((2 * g.run) / RUN ** 2) * (Math.min(t, BURN) ** 2 / 2 + BURN * (late + 0.25 * ((late + b) * Math.log(1 + late / b) - late)));
  };
  /** The way up, one curve: dead straight along the rail, then it swings up and ends upright. */
  function pathAt(g, u) {
    if (u <= g.u0) {
      const d = (g.run * Math.max(0, u)) / g.u0;
      return { x: g.ax + RAIL.x * d, y: g.ay + RAIL.y * d, a: RAIL.a, up: (-RAIL.y * d) / (g.ay - g.top) };
    }
    const q = Math.min(1, (u - g.u0) / (1 - g.u0));
    const v = 1 - q;
    const p1 = { x: g.ex + RAIL.x * g.arm, y: g.ey + RAIL.y * g.arm };
    const p2 = { x: g.bx, y: g.top + g.arm };
    const mix = (a, b, c, d) => v * v * v * a + 3 * v * v * q * b + 3 * v * q * q * c + q * q * q * d;
    const run = (a, b, c, d) => v * v * (b - a) + 2 * v * q * (c - b) + q * q * (d - c);
    const y = mix(g.ey, p1.y, p2.y, g.top);
    const part = (g.ey - y) / (g.ey - g.top);
    return {
      x: mix(g.ex, p1.x, p2.x, g.bx),
      y: g.fit ? g.ey - ((g.ey - g.by) * (1 - Math.exp(-g.fit * part))) / (1 - Math.exp(-g.fit)) : y,
      a: Math.atan2(run(g.ex, p1.x, p2.x, g.bx), -run(g.ey, p1.y, p2.y, g.top)),
      // How much of the whole climb is done, 0…1: the same on every screen.
      up: (g.ay - y) / (g.ay - g.top),
    };
  }
  /** How much of the way a multiplier is: it always has some left, however high the rocket gets. */
  const topOf = (x) => Math.max(2, (x / 100) * 1.6);
  /** From that to the place on the curve. On the rail it is pure acceleration, against a screen that stands still; past
      its end the camera catches up with it, and what flies by shows the speed. */
  function way(g, q) {
    if (q <= 0) return 0;
    if (q < g.q0) return g.u0 * (q / g.q0) ** 2;
    const z = Math.min(1, (q - g.q0) / (1 - g.q0));
    const steep = (2 * g.u0 * (1 - g.q0)) / (g.q0 * (1 - g.u0));
    const k = Math.max(1, (steep - 0.55) / 0.45);
    return g.u0 + (1 - g.u0) * ((0.45 * (1 - Math.exp(-k * z))) / (1 - Math.exp(-k)) + 0.55 * z);
  }
  const climb = (x) => (x <= 100 ? 0 : way(geo(), Math.log(x / 100) / Math.log(topOf(x))));
  /** Where the launch site has got to `s` seconds after the launch. */
  function leftAt(g, s) {
    const i = Math.min(359.99, Math.max(0, s * 60));
    const n = Math.floor(i);
    const [a, b] = [g.left[n], g.left[n + 1]];
    return { x: a.x + (b.x - a.x) * (i - n), y: a.y + (b.y - a.y) * (i - n) };
  }

  /** The height scale on the right edge (the old game's): the multipliers at the heights the rocket passes them. Its
      top grows with the climb, so the marks sink as the rocket rises; the lit part is what has been climbed. It fills
      alike on every screen, also over a room, where the rocket itself is drawn a little higher than its mark. */
  const LADDER = [1, 1.5, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000];
  function scale(g, x, u, ended) {
    const sx = W - 12;
    // Over a room the bar reaches up to under the coins, so that it has the same marks as the full screen's.
    const high = Math.max(Math.min(g.by, 58), g.top);
    const part = (g.ay - high) / (g.ay - g.top);
    const level = (v) => g.ay - (g.ay - high) * pathAt(g, v).up;
    const here = level(u);
    const lit = ended ? '#ff6b57' : '#ffc53d';
    cx.lineCap = 'round';
    cx.lineWidth = 3;
    cx.strokeStyle = 'rgba(179,168,216,.35)';
    cx.beginPath();
    cx.moveTo(sx, g.ay);
    cx.lineTo(sx, high);
    cx.stroke();
    cx.strokeStyle = lit;
    cx.beginPath();
    cx.moveTo(sx, g.ay);
    cx.lineTo(sx, here);
    cx.stroke();
    cx.font = '700 11px system-ui, Roboto, sans-serif';
    cx.textAlign = 'right';
    cx.textBaseline = 'middle';
    cx.lineWidth = 2;
    let last = -Infinity;
    const top = topOf(x);
    for (const m of [...LADDER].reverse()) {
      if (m > top) continue;
      const y = level(way(g, Math.log(m) / Math.log(top)));
      if (y - last < 17 * part) continue;
      last = y;
      const past = m * 100 <= x && x > 100;
      cx.strokeStyle = cx.fillStyle = past ? lit : 'rgba(205,196,236,.8)';
      cx.beginPath();
      cx.moveTo(sx - 7, y);
      cx.lineTo(sx - 2, y);
      cx.stroke();
      if (Math.abs(y - here) > 9 * part || x <= 100) {
        const t = m.toLocaleString('tr-TR') + '×';
        cx.lineWidth = 3.5;
        cx.strokeStyle = 'rgba(7,5,26,.8)';
        cx.strokeText(t, sx - 11, y);
        cx.fillText(t, sx - 11, y);
        cx.lineWidth = 2;
      }
    }
    if (x > 100) {
      cx.fillStyle = lit;
      cx.beginPath();
      cx.moveTo(sx - 3, here);
      cx.lineTo(sx - 13, here - 7);
      cx.lineTo(sx - 13, here + 7);
      cx.fill();
    }
    cx.textBaseline = 'alphabetic';
  }

  const stars = Array.from({ length: 60 }, (_, i) => ({ x: Math.random(), y: Math.random(), d: [0.2, 0.45, 1][i % 3], p: Math.random() * 6 }));
  const seen = new Set();
  const chutes = [];
  let lane = 0;
  let blast = null;
  function drop(x, label, own) {
    if (chutes.length > 14 && !own) return;
    const at = pathAt(geo(), climb(x));
    const k = own ? 1 : 0.75 + Math.random() * 0.5;
    chutes.push({ x: at.x, y: at.y, t: performance.now(), vx: -95 * k, vy: -80 * k, spin: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 3), drift: -6 - Math.random() * 12, side: own ? 0 : [38, -30, 66][lane++ % 3], label, own });
    // One's own comes down in front of the others.
    chutes.sort((a, b) => b.own - a.own); // drawn from the last to the first
  }

  /** Light that adds to what is under it: the engine's, the jump's. */
  function glow(x, y, z, colour, alpha) {
    if (alpha <= 0) return;
    const gr = cx.createRadialGradient(x, y, 0, x, y, z);
    gr.addColorStop(0, `rgba(${colour},${alpha})`);
    gr.addColorStop(0.45, `rgba(${colour},${alpha * 0.28})`);
    gr.addColorStop(1, `rgba(${colour},0)`);
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    cx.fillStyle = gr;
    cx.fillRect(x - z, y - z, z * 2, z * 2);
    cx.restore();
  }

  /** Someone who got out: thrown clear of the rocket, tumbling, then the parachute bursts open and carries them down. */
  const FALL = still ? 0 : 0.5;
  function jumper(c, t) {
    const s = (t - c.t) / 1000;
    const life = c.own ? 5.6 : 4;
    if (s > life) return false;
    const f = Math.min(s, FALL);
    const o = Math.max(0, s - FALL);
    const h = c.own ? 92 : 58;
    // Thrown out against the climb; the open parachute brakes, then sinks slowly.
    const brake = 1 - Math.exp(-o * 5);
    // Clear of the table at the left (oyun.css .crew) and of the scale at the right.
    const clear = tableEnd() + 46;
    const least = c.x + (Math.max(c.x, clear) - c.x) * Math.min(1, s * 1.6);
    const px = Math.min(W - 58, Math.max(Math.min(least, clear), c.x + c.vx * f + c.vx * 0.12 * brake + c.drift * o) + c.side * Math.min(1, s * 1.2));
    const py = c.y + c.vy * f + 260 * f * f + 24 * brake + 20 * o + 3 * o * o;
    const seen = Math.min(1, (life - s) * 1.6) * (stoodAt ? Math.max(0, 1 - (performance.now() - stoodAt) / 350) : 1);
    if (s < 0.35 && !still) {
      glow(c.x, c.y, h * (0.35 + s * 2.4), c.own ? '103,232,249' : '255,220,150', 0.75 * (1 - s / 0.35));
    }
    cx.save();
    cx.globalAlpha = seen;
    cx.translate(px, py);
    if (s < FALL) {
      const z = h * 0.62 * Math.min(1, 0.45 + s * 3);
      cx.rotate(c.spin * s);
      put(pic.diver, -z / 2, -z / 2, z, z);
    } else {
      const i = c.own ? pic.mine : pic.chute;
      // Opens past its size, then settles; the canopy swings over the one who hangs.
      const open = still ? 1 : 1 - Math.exp(-o * 9) * Math.cos(o * 15);
      cx.translate(0, -h * 0.2);
      cx.rotate(still ? 0 : Math.sin(o * 2.4 + c.drift) * (0.09 + 0.16 * Math.exp(-o * 1.6)));
      const w = (h * (i.naturalWidth || 4)) / (i.naturalHeight || 5);
      const sx = 0.35 + 0.65 * open;
      put(i, (-w / 2) * sx, -h * 0.3, w * sx, h * (0.7 + 0.3 * open));
    }
    cx.restore();
    const ly = py + (s < FALL ? h * 0.32 : h * 0.5) + 13;
    cx.save();
    cx.globalAlpha = seen;
    cx.font = `800 ${c.own ? 15 : 11.5}px system-ui, Roboto, sans-serif`;
    cx.lineWidth = 3;
    cx.strokeStyle = 'rgba(7,5,26,.85)';
    cx.fillStyle = c.own ? '#6ff29a' : '#f6f2ff';
    cx.strokeText(c.label, px, ly);
    cx.fillText(c.label, px, ly);
    cx.restore();
    return true;
  }

  /** The engine's fire: three photographs of one plume, melting into each other. They are light on black, so they are
      added. It breathes slowly and starts under the bell: nothing flickers on the rocket itself (the owners' eyes). */
  function plume(size, t, power) {
    const wide = size * 0.72;
    const long = size * (0.7 + 1.25 * power) * (1 + 0.025 * Math.sin(t / 130));
    const k = (t / 210) % 3;
    const n = Math.floor(k);
    const mix = (1 - Math.cos(Math.PI * (k - n))) / 2;
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    for (const [i, a] of [[n, 1 - mix], [(n + 1) % 3, mix]]) {
      cx.globalAlpha = Math.min(1, power) * a;
      put(pic['fire' + i], -wide / 2, size * 0.455, wide, long);
    }
    cx.restore();
    glow(0, size * 0.54, size * 0.15, '255,244,220', 0.85 * Math.min(1, power));
  }

  /** When it is clear of the ramp and begins to roll, in seconds after the launch. */
  const CLEAR = 1.5;
  /** The roll about its own axis, in turns since the launch: it winds up as the rocket gathers speed. The pictures of half
   *  a turn stand in img/roket-don.webp, nine to a row; with four fins and a window on both sides the other half is alike. */
  const ROLL = 36;
  const turned = (s) => { const q = Math.max(0, s - CLEAR); return q - 3.3 * (1 - Math.exp(-q / 6)) - 0.6 * (1 - Math.exp(-q / 0.6)) + 0.3 * (1 - Math.exp(-q / 0.545)); };
  function hull(size, turns) {
    const i = pic.roll;
    if (!turns || !i.complete || !i.naturalWidth) return put(pic.rocket, -size / 2, -size / 2, size, size);
    const n = Math.floor(((turns * 2) % 1) * ROLL);
    cx.drawImage(i, (n % 9) * 130, Math.floor(n / 9) * 312, 130, 312, -0.203 * size, -0.4875 * size, 0.406 * size, 0.975 * size);
  }
  /** Vapour, painted once: a soft streak (stamped along each thread of air) and the cone of cloud the nose presses together. */
  const paint = (w, h, at) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const q = c.getContext('2d');
    const d = q.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.data.set([222, 236, 255, Math.round(255 * Math.min(1, Math.max(0, at((x + 0.5) / w, (y + 0.5) / h))))], (y * w + x) * 4);
    q.putImageData(d, 0, 0);
    return c;
  };
  const wisp = paint(96, 32, (x, y) => Math.sin(Math.PI * x) ** 2 * Math.exp(-(((y - 0.5) / 0.17) ** 2)) * (0.75 + 0.25 * Math.sin(y * 31 + x * 5)));
  const cone = paint(180, 220, (x, y) => {
    // Across the middle -1…1, down 0…1; the shell opens like a bow wave and thins out along the sides.
    const o = Math.abs(x * 2 - 1);
    const shell = 0.1 + 0.86 * o ** 1.9;
    const d = y - shell;
    const body = d < 0 ? Math.exp(-((d / 0.035) ** 2)) : Math.exp(-((d / (0.09 + 0.12 * o)) ** 2));
    const run = 0.9 + 0.1 * Math.sin(o * 17 + Math.sin(y * 7) * 2);
    return 0.8 * body * run * Math.exp(-((o / 0.62) ** 2) * 1.5);
  });
  function stamp(x, y, a, long, wide, alpha) {
    if (alpha < 0.02) return;
    cx.save();
    cx.translate(x, y);
    cx.rotate(a);
    cx.globalAlpha = Math.min(1, alpha);
    cx.drawImage(wisp, -long / 2, -wide / 2, long, wide);
    cx.restore();
  }
  /** The air it cuts: it is pressed into cloud at the nose, winds round the hull with the roll, leaves the fins and
   *  corkscrews away behind, and streams past at both sides. `near`: the half this side of the hull. It begins
   *  well after the launch site is out of sight, small and close to the hull, and grows with the speed; from the seventh
   *  second on it stays as it is (owners, 22 Dec 2026). */
  const gale = (s) => { const q = Math.min(1, Math.max(0, (s - 3) / 4)); return q * q; };
  const AIR = 18;
  const GUSTS = Array.from({ length: 12 }, (_, i) => ({ side: i % 2 ? 1 : -1, off: 0.26 + ((i * 7) % 12) * 0.052, lag: (i * 0.618) % 1, pace: 430 + ((i * 5) % 12) * 26 }));
  function wind(size, turns, t, grown, near) {
    const z = 0.22 + 0.78 * grown;
    const k = Math.min(1, grown * 1.25);
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    for (let j = 0; j < 6; j++) {
      // Four threads from the fins, two thin ones from the nose.
      const fin = j < 4;
      let last = null;
      for (let i = 0; i <= AIR; i++) {
        const q = i / AIR;
        const y = fin ? 0.39 - 0.51 * z + q * 2.3 * z : -0.5 + q * 1.5 * z;
        // Hugs the hull down to the fins' tips, then opens slowly.
        const r = Math.min(fin ? 0.2 : 0.15, 0.05 + (y + 0.52) * 0.24) + Math.max(0, y - 0.39) * 0.085;
        const a = Math.PI * 2 * ((fin ? j / 4 : j / 2 + 0.12) - turns + (y - 0.39) / 1.5);
        const here = { x: r * Math.sin(a) * size, y: y * size, z: Math.cos(a) };
        if (last && (here.z + last.z >= 0) === near) {
          const gust = 0.5 + 0.5 * Math.cos(Math.PI * 2 * (y * 0.7 - t / 460 + j * 0.37));
          const lit = k * Math.min(1, q * 5) * (1 - q) ** 1.1 * (0.3 + 0.7 * gust) * (near ? 1 : 0.55);
          const long = Math.hypot(here.x - last.x, here.y - last.y);
          stamp((here.x + last.x) / 2, (here.y + last.y) / 2, Math.atan2(here.y - last.y, here.x - last.x), long * 2.1 + size * 0.12, size * ((fin ? 0.1 : 0.075) + q * 0.14) * (0.5 + 0.5 * z), lit * (fin ? 0.62 : 0.44));
        }
        last = here;
      }
    }
    if (near) {
      for (const g of GUSTS) {
        const q = (t / g.pace + g.lag) % 1;
        const y = 0.1 + (3 * q - 1.15) * z;
        // Parted by the nose: pushed out beside the hull, then drawn in again behind it.
        const x = g.side * (0.2 + (g.off - 0.2) * z + 0.13 * z * Math.exp(-(((y - 0.1) / 0.55) ** 2)));
        const lean = g.side * 0.13 * z * ((y - 0.1) / 0.3) * Math.exp(-(((y - 0.1) / 0.55) ** 2));
        stamp(x * size, y * size, Math.PI / 2 + lean, size * (0.55 + g.off * 0.4) * z, size * 0.075 * (0.5 + 0.5 * z), k * Math.sin(Math.PI * q) * (0.5 - g.off * 0.36));
      }
      const w = size * (0.54 + 0.012 * Math.sin(t / 70)) * (0.35 + 0.65 * z);
      cx.globalAlpha = k * (0.62 + 0.08 * Math.sin(t / 110));
      cx.drawImage(cone, -w / 2, -0.575 * size, w, w * 1.22);
    }
    cx.restore();
  }
  /** Breaking through: at 2×, 5×, 10× … the cloud at its nose bursts wide and is swept back over it. `s`: seconds since. */
  function burstThrough(size, s) {
    if (s < 0 || s > 0.9) return;
    const q = s / 0.9;
    const w = size * (0.5 + 1.15 * (1 - (1 - q) ** 2.2));
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    cx.globalAlpha = Math.min(1, q * 9) * (1 - q) ** 1.3;
    cx.drawImage(cone, -w / 2, (-0.6 + 0.85 * q * q) * size, w, w * (1.15 - 0.5 * q));
    cx.restore();
  }
  /** `s`: seconds in the air (0 on the ramp). */
  function rocket(at, size, t, power, s = 0) {
    const turns = still ? 0 : turned(s);
    const k = still ? 0 : gale(s);
    const broke = still || s <= 0 ? -1 : Math.min(...[2, 5, 10, 20, 50, 100].map((m) => s - (Math.log(m) / view.rate)).filter((v) => v >= 0), 9);
    cx.save();
    cx.translate(at.x, at.y);
    cx.rotate(at.a);
    if (k > 0) wind(size, turns, t, k, false);
    if (power > 0) {
      glow(0, size * 1.05, size * 1.15, '255,128,44', 0.42 * Math.min(1, power));
      plume(size, t, power);
    }
    // Over its own fire: the bell and the fins stay clean.
    hull(size, turns);
    if (k > 0) {
      wind(size, turns, t, k, true);
      burstThrough(size, broke);
    }
    cx.restore();
  }

  /** Smoke and sparks. A puff is born hot from the engine, swells, slows down and thins out; the ground turns it aside. */
  const puffs = [];
  const sparks = [];
  const warm = [];
  function hot(i) {
    const p = pic['puff' + i];
    if (!warm[i] && p.complete && p.naturalWidth) {
      const c = (warm[i] = document.createElement('canvas'));
      c.width = c.height = 128;
      const q = c.getContext('2d');
      q.drawImage(p, 0, 0, 128, 128);
      q.globalCompositeOperation = 'source-atop';
      q.fillStyle = 'rgba(255,122,38,.86)';
      q.fillRect(0, 0, 128, 128);
    }
    return warm[i];
  }
  const between = (a, b) => a + Math.random() * (b - a);
  function puff(x, y, vx, vy, from, to, life, alpha, heat) {
    if (still || puffs.length > 90) return;
    puffs.push({ x, y, vx, vy, from, to, life, alpha, heat, s: 0, r: Math.random() * 6.3, w: between(-0.5, 0.5), i: Math.floor(Math.random() * 3) });
  }
  function spark(x, y, vx, vy, life, size) {
    if (still || sparks.length > 80) return;
    sparks.push({ x, y, vx, vy, life, size, s: 0 });
  }
  /** Gold leaf for the champion: thrown up from behind the podium, it turns in the light as it falls. */
  const leaves = Array.from({ length: 64 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    vx: 0.12 + Math.random() * 0.75,
    vy: 0.75 + Math.random() * 0.75,
    late: Math.random() * 0.45,
    spin: 3 + Math.random() * 6,
    p: Math.random() * 6.3,
    z: 3 + Math.random() * 3.5,
    c: ['255,214,120', '255,190,72', '255,240,200', '226,232,245'][i % 4],
  }));
  function confetti(s) {
    for (const l of leaves) {
      const o = s - l.late;
      if (o < 0 || o > 4) continue;
      const drag = (1 - Math.exp(-o * 1.7)) / 1.7;
      const x = W / 2 + l.side * W * (0.1 + l.vx * drag * 0.9) + Math.sin(o * 2.2 + l.p) * 7;
      const y = H * 0.72 - H * 1.5 * l.vy * drag + 46 * o * o * 0.5 + 34 * o;
      const lit = Math.cos(o * l.spin + l.p);
      cx.save();
      cx.translate(x, y);
      cx.rotate(l.p + o * 1.3 * l.side);
      cx.scale(1, 0.15 + 0.85 * Math.abs(lit));
      cx.globalAlpha = Math.min(1, (4 - o) * 1.2) * (0.55 + 0.45 * Math.abs(lit));
      cx.fillStyle = `rgb(${l.c})`;
      cx.fillRect(-l.z / 2, -l.z * 0.8, l.z, l.z * 1.6);
      cx.restore();
    }
  }
  /** What the engine throws out in this frame: `k` how hard, `air` how much air there still is to make smoke in. */
  let owed = 0;
  function exhaust(at, size, dt, k, air, floor) {
    const dx = -Math.sin(at.a);
    const dy = Math.cos(at.a);
    const x = at.x + dx * size * 0.62;
    const y = at.y + dy * size * 0.62;
    owed = Math.min(6, owed + dt * 46 * k * air);
    for (; owed >= 1; owed--) {
      const v = between(1.3, 3.2) * size;
      const turn = between(-0.4, 0.4);
      puff(x + dx * size * 0.4, Math.min(y + dy * size * 0.4, floor), (dx - dy * turn) * v, (dy + dx * turn) * v, size * between(0.24, 0.4), size * between(1, 1.9), between(1.1, 2.3), 0.62 * air, 1);
    }
    if (Math.random() < dt * 34 * k) {
      const v = between(3, 6.5) * size;
      const turn = between(-0.3, 0.3);
      spark(x, y, (dx - dy * turn) * v, (dy + dx * turn) * v, between(0.25, 0.7), between(0.8, 1.8));
    }
  }
  function drawSmoke(dt, down, floor, back = 0) {
    for (let n = puffs.length - 1; n >= 0; n--) {
      const c = puffs[n];
      c.s += dt;
      const q = c.s / c.life;
      if (q >= 1) {
        puffs.splice(n, 1);
        continue;
      }
      const drag = Math.exp(-dt * 2.3);
      c.vx *= drag;
      c.vy = c.vy * drag - 9 * dt;
      c.x += c.vx * dt;
      c.x += back;
      c.y += c.vy * dt + down;
      if (c.y > floor + down && c.vy > 0) {
        // Down on the ground it rolls away to both sides.
        c.vx += (c.vx < 0 || Math.random() < 0.6 ? -1 : 1) * c.vy * 0.75;
        c.vy *= -0.12;
      }
      const z = c.from + (c.to - c.from) * (1 - (1 - q) * (1 - q));
      cx.save();
      cx.translate(c.x, c.y);
      cx.rotate(c.r + c.w * c.s);
      cx.globalAlpha = c.alpha * Math.min(1, q * 9) * (1 - q) ** 1.3;
      put(pic['puff' + c.i], -z / 2, -z / 2, z, z);
      const heat = c.heat * Math.max(0, 1 - c.s * 1.9);
      if (heat > 0 && hot(c.i)) {
        cx.globalCompositeOperation = 'lighter';
        cx.globalAlpha *= heat;
        cx.drawImage(warm[c.i], -z / 2, -z / 2, z, z);
      }
      cx.restore();
    }
  }
  function drawSparks(dt, down, back = 0) {
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    cx.lineCap = 'round';
    for (let n = sparks.length - 1; n >= 0; n--) {
      const c = sparks[n];
      c.s += dt;
      const q = c.s / c.life;
      if (q >= 1) {
        sparks.splice(n, 1);
        continue;
      }
      c.vx *= Math.exp(-dt * 1.4);
      c.vy = c.vy * Math.exp(-dt * 1.4) + 70 * dt;
      c.x += c.vx * dt + back;
      c.y += c.vy * dt + down;
      cx.strokeStyle = `rgba(255,${Math.round(225 - 130 * q)},${Math.round(150 - 130 * q)},${(1 - q) ** 0.7})`;
      cx.lineWidth = c.size * (1 - q * 0.5);
      cx.beginPath();
      cx.moveTo(c.x, c.y);
      cx.lineTo(c.x - c.vx * 0.032, c.y - c.vy * 0.032);
      cx.stroke();
    }
    cx.restore();
  }

  /** The way behind the rocket: white-hot at the engine, it widens, cools to orange and is grey haze at its foot. */
  function trail(g, u, foot, size, t, fade, loose) {
    const N = 90;
    const pts = [];
    // It begins under the bell, not at the rocket's middle: no light beside its body.
    const tip = pathAt(g, u);
    let to = u;
    while (to > 0) {
      const q = pathAt(g, to);
      if (Math.hypot(q.x - tip.x, q.y - tip.y) >= size * 0.5) break;
      to -= u / 80;
    }
    if (to <= 0) return;
    for (let i = 0; i <= N; i++) {
      const q = pathAt(g, (to * i) / N);
      pts.push({ x: q.x, y: q.y + foot * (1 - i / N), q: i / N });
    }
    // The first part lies on the engine's own line, as the fire does, and only then bends into the way flown: one tail, not two.
    for (const p of pts) {
      const d = Math.hypot(p.x - tip.x, p.y - tip.y);
      const k = Math.min(1, Math.max(0, (d / size - 1.6 - 8 * loose) / 3));
      const w = 1 - k * k * (3 - 2 * k);
      p.x += (tip.x - Math.sin(tip.a) * d - p.x) * w;
      p.y += (tip.y + Math.cos(tip.a) * d - p.y) * w;
    }
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(N, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      p.nx = -(b.y - a.y) / l;
      p.ny = (b.x - a.x) / l;
    });
    const end = pts[N];
    const start = pts[0];
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    cx.globalAlpha = fade;
    for (const [near, far, live, stops] of [
      [size * 0.2, size * 0.46, 0.09, [[0, '90,110,150', 0], [0.3, '150,96,70', 0.1], [0.75, '255,110,36', 0.26], [1, '255,150,70', 0.42]]],
      [size * 0.09, size * 0.17, 0.06, [[0, '150,110,90', 0], [0.35, '255,120,40', 0.2], [0.8, '255,160,70', 0.62], [1, '255,214,150', 0.9]]],
      [size * 0.036, size * 0.03, 0, [[0, '255,190,120', 0], [0.4, '255,200,130', 0.35], [0.85, '255,240,214', 0.95], [1, '255,255,255', 1]]],
    ]) {
      const half = (p) => (far + (near - far) * p.q ** 0.7) * (1 + live * Math.sin(p.q * 26 + t / 190) + live * Math.sin(p.q * 41 + t / 130)) * 0.5 * Math.min(1, (1 - p.q) / 0.14) ** 0.6;
      const gr = cx.createLinearGradient(start.x, start.y, end.x, end.y);
      for (const [at, c, a] of stops) gr.addColorStop(at, `rgba(${c},${a})`);
      cx.fillStyle = gr;
      cx.beginPath();
      for (const p of pts) cx.lineTo(p.x - p.nx * half(p), p.y - p.ny * half(p));
      for (let i = N; i >= 0; i--) cx.lineTo(pts[i].x + pts[i].nx * half(pts[i]), pts[i].y + pts[i].ny * half(pts[i]));
      cx.fill();
    }
    cx.restore();
  }

  /** The blast: a flash, the fireball, its smoke, a ring of pushed air and burning pieces. */
  const BLAST = 2_300;
  function burst(b, t) {
    const s = (t - b.t) / 1000;
    const z = Math.min(380, Math.max(240, H * 1.05));
    if (!b.lit) {
      b.lit = true;
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * 6.3;
        const v = between(0.35, 1.9) * z;
        spark(b.x, b.y, Math.cos(a) * v, Math.sin(a) * v - 30, between(0.6, 1.6), between(1.2, 2.8));
      }
    }
    glow(b.x, b.y, z * 1.5, '255,214,160', Math.max(0, 0.95 * (1 - s / 0.4)));
    cx.save();
    cx.globalCompositeOperation = 'lighter';
    // Each picture: from when, until when, and how it grows. The fireball and its smoke also hide what is behind them.
    for (const [i, from, till, a, c] of [[2, 0.5, 2.3, 0.85, 1.35], [1, 0.08, 1.15, 0.55, 1.12], [0, 0, 0.5, 0.3, 1]]) {
      const q = (s - from) / (till - from);
      if (q <= 0 || q >= 1) continue;
      const w = z * (a + (c - a) * (1 - (1 - q) ** 3));
      const seen = Math.min(1, q * 7) * Math.min(1, (1 - q) * 1.9);
      const box = [b.x - w / 2, b.y - w / 2 - (i === 2 ? s * 8 : 0), w, w];
      if (i) {
        cx.globalCompositeOperation = 'source-over';
        cx.globalAlpha = seen;
        put(pic['blast' + i], ...box);
        cx.globalCompositeOperation = 'lighter';
      }
      cx.globalAlpha = seen * (i ? 0.3 : 1);
      put(pic['blast' + i], ...box);
    }
    if (s < 0.6) {
      cx.globalAlpha = 0.16 * (1 - s / 0.6);
      cx.strokeStyle = '#ffe2bd';
      cx.lineWidth = 3 + 14 * (s / 0.6);
      cx.beginPath();
      cx.arc(b.x, b.y, z * (0.15 + 0.75 * Math.sqrt(s / 0.6)), 0, 6.3);
      cx.stroke();
    }
    cx.restore();
  }

  /** How far below the ground picture's top its horizon's crown stands, as a part of its width. */
  const GROUND = 0.33;
  const cover = (i, alpha, shift) => {
    if (!i.naturalWidth || alpha <= 0) return;
    const k = Math.max(W / i.naturalWidth, (H * 1.12) / i.naturalHeight);
    const w = i.naturalWidth * k;
    const h = i.naturalHeight * k;
    cx.globalAlpha = Math.min(1, alpha);
    put(i, (W - w) / 2, (H - h) * (1 - shift), w, h);
    cx.globalAlpha = 1;
  };
  /** The sky by height: over the planet, then deep space (from about 2,5×), then the galaxy's core (from about 9×). */
  const rise = (x, a, b) => Math.min(1, Math.max(0, (Math.log(x / 100) - Math.log(a)) / (Math.log(b) - Math.log(a))));
  /** What the rocket passes: from which multiplier, on which side (part of the width), how big (part of the width). */
  const PASS = [
    ['moon', 1.35, 0.86, 0.34],
    ['station', 2.3, 0.14, 0.32],
    ['rock', 3.6, 0.88, 0.2],
    ['ringed', 5, 0.12, 0.46],
    ['rock', 8.5, 0.1, 0.24],
    ['galaxy', 11, 0.86, 0.5],
    ['moon', 20, 0.12, 0.26],
    ['ringed', 30, 0.88, 0.4],
    ['station', 48, 0.14, 0.34],
    ['galaxy', 75, 0.14, 0.52],
    ['rock', 110, 0.88, 0.26],
    ['ringed', 160, 0.12, 0.44],
    ['galaxy', 260, 0.86, 0.5],
  ];
  function drawSky(x) {
    const mid = rise(x, 1.8, 3.2);
    const deep = rise(x, 8, 14);
    const shift = still ? 0.5 : Math.min(1, Math.log(x / 100) / 4);
    if (mid < 1) cover(pic.sky1, 1, shift);
    if (deep < 1) cover(pic.sky2, mid, shift);
    cover(pic.sky3, deep, shift);
    const l = Math.log(x / 100);
    for (const [k, from, side, part] of PASS) {
      const q = (l - Math.log(from)) / 0.95;
      const i = pic[k];
      if (q <= 0 || q >= 1 || !i.naturalWidth) continue;
      const w = Math.min(part * W, H * 0.4);
      const h = (w * i.naturalHeight) / i.naturalWidth;
      // The table stands at the left: what passes on that side goes by the middle, faint while it is behind the number.
      cx.globalAlpha = side < 0.5 ? Math.min(1, 0.25 + 1.3 * q * q) : 1;
      put(i, (side < 0.5 ? (low.matches ? 0.55 : 0.44) : side) * W - w / 2, -h + q * (H + h), w, h);
      cx.globalAlpha = 1;
    }
  }

  let lastT = 0;
  let speed = 0;
  let site = { x: 0, y: 0 };
  let gone = null;
  /** Thin cloud it climbs through. It hangs in the air, so it passes at the camera's own speed: slowly at first, then
      faster and faster. When it is at the rocket's height (in screens), where across, how wide, how near. */
  const CLOUDS = [
    [0.9, 0.8, 1.5, 0.8],
    [1.8, 0.2, 1.7, 1.1],
    [2.8, 0.95, 1.5, 1.4],
    [3.9, 0.4, 1.9, 1],
    [5.1, 0.1, 1.6, 1.5],
    [6.4, 0.9, 1.8, 1.2],
    [7.9, 0.35, 1.7, 1.6],
    [9.6, 0.85, 1.9, 1.3],
    [11.5, 0.15, 1.8, 1.6],
    [13.6, 0.7, 1.9, 1.4],
  ];
  /** A smoke picture made tiny: drawn large it is haze without an edge. */
  const mist = [];
  function haze(i) {
    const p = pic['puff' + i];
    if (!mist[i] && p.complete && p.naturalWidth) {
      const c = (mist[i] = document.createElement('canvas'));
      c.width = c.height = 14;
      const q = c.getContext('2d');
      q.imageSmoothingQuality = 'high';
      q.drawImage(p, 2, 2, 10, 10);
      q.globalCompositeOperation = 'source-atop';
      q.fillStyle = 'rgba(176,186,214,.75)';
      q.fillRect(0, 0, 14, 14);
    }
    return mist[i];
  }
  function clouds(c) {
    if (still || c <= 0 || c > 17) return;
    // The air gets thin.
    const thin = Math.min(1, c / 0.3) * Math.max(0, 1 - c / 17);
    CLOUDS.forEach(([at, side, wide, near], n) => {
      const w = wide * Math.min(W, 520);
      const h = w * (0.38 + 0.06 * Math.min(7, c));
      const y = H * 0.4 + (c - at) * H * near;
      if (y < -h / 2 || y > H + h / 2 || !haze(n % 3)) return;
      const x = side * W - (c - at) * H * near * 0.2;
      cx.globalAlpha = 0.36 * thin;
      cx.drawImage(mist[n % 3], x - w / 2, y - h / 2, w, h);
      cx.globalAlpha = 0.12 * thin;
      put(pic['puff' + (n % 3)], x - w * 0.42, y - h * 0.36, w * 0.84, h * 0.72);
    });
    cx.globalAlpha = 1;
  }
  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden || away || !W) return;
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    drawDial();
    if (count) purse();
    const p = phase();
    const r = view?.round;
    // The number goes up in hundredths, the picture must not: it is drawn from the clock itself.
    const aloft = p === 'fly' ? Math.max(0, (now() - r.launchAt) / 1000) : p === 'done' ? Math.log(r.crash / 100) / view.rate : 0;
    const x = p === 'fly' ? 100 * Math.exp(view.rate * aloft) : multNow();
    const g = geo();
    cx.clearRect(0, 0, W, H);

    drawSky(x);

    // Stars stream against the rocket, as fast as the camera goes: they stand still while it is on the rail.
    let eye = 0;
    if (p === 'fly' && !still) {
      const [a, b] = [leftAt(g, aloft - 0.03), leftAt(g, aloft + 0.03)];
      eye = aloft > 5.9 ? pace(g, aloft) : Math.min(pace(g, aloft), Math.hypot(b.x - a.x, b.y - a.y) / 0.06);
    }
    speed += (eye * 0.8 - speed) * Math.min(1, dt * (p === 'fly' ? 12 : 3));
    const u = climb(x);
    const head = p === 'fly' || p === 'done' ? pathAt(g, u).a : 0.3;
    const lx = Math.sin(head);
    const ly = Math.cos(head);
    cx.fillStyle = '#fff';
    for (const s of stars) {
      s.y += (speed * s.d * dt * ly) / H;
      s.x -= (speed * s.d * dt * lx) / W;
      if (s.y > 1) { s.y -= 1; s.x = Math.random() * 1.2; }
      if (s.x < -0.08) s.x += 1.2;
      cx.globalAlpha = (0.35 + 0.5 * s.d) * (still ? 1 : 0.75 + 0.25 * Math.sin(t / 700 + s.p));
      // A point of light at rest; at speed a streak that runs out to nothing behind.
      const l = Math.min(80, speed * 0.055 * Math.min(1, speed / 1100)) * s.d;
      const w = ((1 + s.d * 1.3) / 2) * (1 - 0.45 * Math.min(1, l / 24));
      const sx = s.x * W;
      const sy = s.y * H;
      cx.beginPath();
      cx.arc(sx, sy, w, head, head + Math.PI);
      cx.lineTo(sx + (l + w) * lx, sy - (l + w) * ly);
      cx.fill();
    }
    cx.globalAlpha = 1;

    // The planet and the ramp fall behind as the rocket gets away.
    const gw = Math.max(W * 1.25, 480);
    const gi = pic.ground;
    const a0 = pathAt(g, 0);
    const size0 = rocketSize();
    const { w: rw, h: rh } = g.ramp;
    const unit = H - Math.min(g.ramp.y, H - gw * GROUND);
    const was = site;
    if (p === 'fly' || p === 'done') site = leftAt(g, aloft);
    else {
      // The next rocket: the ramp comes up into its place again.
      const k = still ? 0 : Math.exp(-dt * 7);
      const far = site.y > unit * 1.1;
      site = { x: far ? 0 : site.x * k, y: (far ? unit * 1.1 : site.y) * k };
      if (site.y < 0.3) site = { x: 0, y: 0 };
      a0.x += site.x;
      a0.y += site.y;
    }
    const sink = site.y;
    const loose = p === 'fly' || p === 'done' ? Math.min(1, sink / unit) : 0;
    if (sink < unit * 1.2) {
      // The ground is farther off than the ramp: it moves less.
      if (gi.naturalWidth) put(gi, (W - gw) / 2 + Math.max((W - gw) / 2, site.x * 0.3), H - gw * GROUND + sink * 0.9, gw, (gw * gi.naturalHeight) / gi.naturalWidth);
      put(pic.ramp, g.ramp.x + site.x, g.ramp.y + sink, rw, rh);
    }
    if (p === 'fly' || p === 'done') clouds((track(g, aloft) * 0.62) / H - 0.15);

    if (p === 'fly' || (p === 'done' && blast)) {
      const fade = p === 'done' ? Math.max(0, 1 - (t - blast.t) / 700) : 1;
      if (u > 0.01 && fade > 0) trail(g, u, Math.min(sink, H - g.ay + size0 * 0.6), size0, t, fade, loose);
    }

    // The engine, its smoke and its light on the ground.
    const floor = H - Math.min(26, H * 0.09);
    // Smoke hangs in the air: it stays with the ground and is left behind along the way flown. In the air for longer than
    // the site is followed, the speed itself says how far.
    const flown = p === 'fly' && aloft > 5.9;
    const back = flown ? -pace(g, aloft) * Math.sin(head) * dt : p === 'fly' ? site.x - was.x : 0;
    const down = flown ? pace(g, aloft) * Math.cos(head) * dt : p === 'fly' ? Math.max(0, site.y - was.y) : 0;
    if (p === 'ignite') {
      const k = Math.min(1, Math.max(0, 1 - (r.launchAt - now()) / 1200));
      const power = 0.35 + 0.75 * k;
      exhaust(a0, size0, dt, 0.6 + k, 1, floor);
      // What hits the ground comes out on both sides of the ramp.
      if (Math.random() < dt * 26 * (0.3 + k)) puff(a0.x + between(-0.5, 0.9) * size0, floor, between(-2.4, 3.4) * size0, between(-0.5, 0) * size0, size0 * between(0.25, 0.45), size0 * between(1, 1.9), between(1.6, 2.8), 0.6, 0.9);
      drawSmoke(dt, down, floor);
      glow(a0.x - size0 * 0.5, floor, size0 * (2 + k), '255,132,50', (0.32 + 0.03 * Math.sin(t / 140)) * power);
      rocket({ ...a0, x: a0.x + (still ? 0 : Math.sin(t / 22) * 0.7 * k), y: a0.y + (still ? 0 : Math.cos(t / 19) * 0.5 * k) }, size0, t, power);
    } else if (p === 'fly') {
      const since = aloft;
      const at = pathAt(g, u);
      const air = 1 - rise(x, 1.25, 2.4);
      // It goes off with a bang: a flash, and a wall of smoke that rolls out from under the ramp.
      if (since >= 0 && since < 0.4 && gone !== r.id) {
        gone = r.id;
        for (let i = 0; i < 34; i++) puff(a0.x + between(-0.9, 0.9) * size0, floor - between(0, 0.25) * size0, between(-3.4, 4.6) * size0, between(-0.7, 0.1) * size0, size0 * between(0.4, 0.7), size0 * between(1.4, 2.6), between(1.8, 3.4), 0.7, 1);
      }
      if (since < 2.4) glow(a0.x + site.x, floor + sink * 0.6, size0 * 3.2, '255,140,56', 0.5 * Math.max(0, 1 - since / 2.4));
      if (since < 0.35) glow(at.x, at.y, W * 0.9, '255,210,160', 0.55 * (1 - since / 0.35));
      // The fire only ever grows: a flame that gets shorter looks like a rocket that slows down.
      const power = 1.05 + 0.4 * Math.min(1, since / BURN) + 0.12 * Math.min(1, Math.log(x / 100) / 2.3);
      exhaust(at, size0, dt, 1, air, floor + sink);
      drawSmoke(dt, down, floor + sink, back);
      rocket(still ? at : { ...at, a: at.a + Math.sin(t / 330) * 0.018 }, size0, t, power, since);
    } else {
      if (p === 'bet' || p === 'wait') rocket(a0, size0, t, 0);
      drawSmoke(dt, 0, floor + sink);
      if (blast && t - blast.t < BLAST) burst(blast, t);
    }
    drawSparks(dt, down, back);

    // The height scale belongs to the flight: during the countdown the ring has that corner to itself.
    if (p === 'fly' || p === 'done') scale(g, x, u, p === 'done');

    // Everyone who got out comes down under a parachute.
    cx.textAlign = 'center';
    for (let i = chutes.length - 1; i >= 0; i--) if (!jumper(chutes[i], t)) chutes.splice(i, 1);
    if (stoodAt && !still) confetti((t - stoodAt) / 1000 - 0.6);
  }

  if (!token) finish('Oyunu uygulamadan aç: Profil › Oyun merkezi › Yörünge.');
  else {
    loadSound();
    void open();
  }
  size();
  requestAnimationFrame(frame);
})();
