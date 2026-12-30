// Rüzgâr Gülü's page (docs/RUZGAR.md). It only shows: the server (server/api/wind.mjs) draws every turn, moves the coins and
// puts what is won into Çantam. The launch's token comes in the address after '#', so it is in no server's log. The app
// around it (api-game-view.tsx) lends window.sgame_inside and calls three functions of ours. No chance, rate or limit is
// written anywhere on this page (owners, 24 Dec 2026).
(async () => {
  'use strict';
  const V = window.Veri;
  const AY = window.AYAR;
  const { YOGUN, fmt, yukle, maden, disk, bulanik } = window.Cizim;
  const $ = (id) => document.getElementById(id);
  const oyun = $('oyun');
  const SIRA = ['kiyi', 'acik', 'okyanus'];
  const AD = { kiyi: 'Klasik', acik: 'Yüksek', okyanus: 'Zirve' };
  const HALE = { kiyi: '70 130 230', acik: '40 190 215', okyanus: '250 205 120' };
  const YAZI = { kiyi: 'altin', acik: 'sampanya', okyanus: 'altin' };
  const SAKIN = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const YEREL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const API = YEREL ? '' : 'https://api.similarclub.online';
  const token = new URLSearchParams(location.hash.slice(1)).get('token') || '';
  const bekle = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const kisit = (x, a, b) => Math.max(a, Math.min(b, x));
  /** Calls the app around the page (TingU's bridge); nothing outside it. */
  const uygulama = (ad, x) => { try { window.sgame_inside?.[ad]?.(x); } catch { /* opened outside the app */ } };
  const not = {
    oku: (k) => { try { return localStorage.getItem('ruzgar.' + k); } catch { return null; } },
    yaz: (k, v) => { try { localStorage.setItem('ruzgar.' + k, v); } catch { /* private window */ } },
    sil: (k) => { try { localStorage.removeItem('ruzgar.' + k); } catch { /* private window */ } },
  };
  /** What this phone remembers: sound, wheel, turns. yeni: things won since the bag was last opened. */
  const h = { ses: not.oku('ses') !== '0', alan: SIRA.includes(not.oku('alan')) ? not.oku('alan') : 'kiyi', adet: Number(not.oku('adet')) || 1, yeni: 0 };

  // --- The server --------------------------------------------------------------------------------------------------
  let ADET = [1, 10, 50];
  /** The balance and each wheel's JACKPOT as last told. */
  let bakiye = 0;
  let fon = {};
  let oldu = false;       // the session is over: nothing is asked any more
  let uzakta = false;     // the app is in the background
  async function post(yol, govde = {}) {
    const dur = new AbortController();
    const saat = setTimeout(() => dur.abort(), 12_000);
    let r;
    let j;
    try {
      r = await fetch(`${API}/api/wind/${yol}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...govde }), signal: dur.signal, credentials: 'omit' });
      j = await r.json();
    } catch {
      throw Object.assign(new Error('Bağlantı kurulamadı. Tekrar dene.'), { koptu: true });
    } finally {
      clearTimeout(saat);
    }
    if (r.ok) return j;
    const e = Object.assign(new Error(j.error || 'Olmadı. Tekrar dene.'), { neden: j.why, koptu: r.status >= 500 && !j.why });
    if (['token_invalid', 'token_expired', 'player_blocked'].includes(j.why)) { oldu = true; perde(e.message, true); }
    throw e;
  }
  function perde(yazi, bitti = false) {
    $('perde').hidden = !yazi;
    $('perdeSoz').textContent = yazi || '';
    $('perdeTus').hidden = !bitti;
    if (yazi) uygulama('closeChangeGameAni');
  }
  /** What the wheels are now, from `open`. */
  function veriAl(a) {
    ADET = a.counts;
    V.jackpot = a.jackpot;
    for (const t of SIRA) { const x = a.arenas[t]; V.arenas[t] = { price: x.price, open: x.open, slices: x.slices, prizes: x.prizes, odul: Object.fromEntries(x.prizes.map((p) => [p.slice, p])) }; }
    fon = a.funds;
    bakiye = a.balance ?? bakiye;
    V.ucretsiz = a.free === true;
    if (!ADET.includes(h.adet)) h.adet = ADET[0];
  }
  async function baglan() {
    for (let i = 0; !oldu; i++) {
      try { veriAl(await post('open')); return; } catch (e) {
        if (!oldu) perde(e.koptu ? 'Bağlantı bekleniyor…' : e.message);
        await bekle(Math.min(8_000, 1_000 * 2 ** i));
      }
    }
    await new Promise(() => {});
  }

  // --- Sound -------------------------------------------------------------------------------------------------------
  const Ses = (() => {
    let ctx, ana, ruz, ruzSes;
    const ham = {};
    const hazir = {};
    const ADLAR = ['tick', 'spin', 'stop', 'coin', 'coins', 'win', 'win-big', 'jackpot', 'riser', 'tap'];
    ADLAR.forEach((a) => { ham[a] = fetch(`ses/${a}.mp3`).then((r) => r.arrayBuffer()).catch(() => null); });
    async function ac() {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      ana = ctx.createGain();
      ana.gain.value = h.ses ? 1 : 0;
      ana.connect(ctx.destination);
      // The wind: filtered noise that rises with the wheel's speed.
      const n = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const d = n.getChannelData(0);
      let son = 0;
      for (let i = 0; i < d.length; i++) { son = son * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = son * 9; }
      const k = ctx.createBufferSource();
      k.buffer = n; k.loop = true;
      ruz = ctx.createBiquadFilter(); ruz.type = 'bandpass'; ruz.Q.value = 0.8; ruz.frequency.value = 240;
      ruzSes = ctx.createGain(); ruzSes.gain.value = 0;
      k.connect(ruz).connect(ruzSes).connect(ana); k.start();
      for (const a of ADLAR) { const b = await ham[a]; if (b) hazir[a] = await ctx.decodeAudioData(b.slice(0)).catch(() => null); }
    }
    function cal(ad, ses = 1, hiz = 1) {
      if (!ctx || !h.ses || !hazir[ad] || document.hidden || uzakta) return;
      const k = ctx.createBufferSource(); k.buffer = hazir[ad]; k.playbackRate.value = hiz;
      const g = ctx.createGain(); g.gain.value = ses;
      k.connect(g).connect(ana); k.start();
    }
    const ruzgar = (v) => { if (ctx) { ruzSes.gain.setTargetAtTime(v * 0.34, ctx.currentTime, 0.12); ruz.frequency.setTargetAtTime(200 + v * 760, ctx.currentTime, 0.12); } };
    const sesAyar = () => { if (ctx) ana.gain.setTargetAtTime(h.ses ? 1 : 0, ctx.currentTime, 0.03); };
    /** Silent while the app is in the background. */
    const sus = (evet) => { if (ctx) (evet ? ctx.suspend() : ctx.resume()).catch(() => {}); };
    return { ac, cal, ruzgar, sesAyar, sus };
  })();
  /** A short shake of the phone, through the app (10 ms at least); a pattern outside it. */
  const titre = (x) => {
    if (!h.ses) return;
    if (window.sgame_inside) uygulama('eventVibrat', String(kisit(Array.isArray(x) ? Math.max(...x) : x, 10, 120)));
    else navigator.vibrate?.(x);
  };

  // --- The state ---------------------------------------------------------------------------------------------------
  let alan = h.alan;
  let adet = h.adet;
  let hal = 'bos';        // bos: ready; doner: a turn, till its last window is closed
  let W = 0, H = 0, D = 340, kisa = false;
  let aci = 0;            // the disc's angle, degrees clockwise
  let hiz = 0;            // degrees a second
  let tur = null;         // the plan of the turn
  let basladi = 0, bitti = 0;
  let ibreAci = 0, ibreHiz = 0, ibreYon = 1;
  const disk1 = {};       // wheel → { net, hizli (its motion blur), d }

  // --- Sizes ------------------------------------------------------------------------------------------------------
  function olc() {
    const k = oyun.getBoundingClientRect();
    W = k.width; H = k.height;
    kisa = H < 600;
    oyun.dataset.boy = kisa ? 'kisa' : 'uzun';
    const masa = document.querySelector('.masa').offsetHeight;
    const fon = kisa ? 40 : 54;
    const bos = H - masa - (kisa ? 6 : 52) - fon - (kisa ? 4 : 74);
    D = Math.floor(Math.min(W * (kisa ? 0.8 : 0.93), bos / (kisa ? 1.1 : 1.15), 470));
    oyun.style.setProperty('--d', `${D}px`);
    for (const id of ['hava', 'one']) { const c = $(id); c.width = Math.round(W * Math.min(YOGUN, 2)); c.height = Math.round(H * Math.min(YOGUN, 2)); }
    const i = $('isilti'); i.width = i.height = Math.round(D * YOGUN);
    const m = $('meydan').getBoundingClientRect();
    const c = $('cark').getBoundingClientRect();
    oyun.style.setProperty('--orta', `${c.top + c.height / 2 - m.top}px`);
    merkez = { x: c.left - k.left + c.width / 2, y: c.top - k.top + c.height / 2 };
  }
  let merkez = { x: 0, y: 0 };

  // --- A wheel's looks ---------------------------------------------------------------------------------------------
  async function diskHazirla(t) {
    const d = Math.min(1180, Math.round(D * YOGUN));
    if (disk1[t]?.d === d) return disk1[t];
    const net = await disk(t, d, AY[t].ic / AY[t].pay);
    return (disk1[t] = { d, net, hizli: bulanik(net) });
  }
  function bas(cv, kaynak) { cv.width = kaynak.width; cv.height = kaynak.height; cv.getContext('2d').drawImage(kaynak, 0, 0); }
  async function giydir() {
    const a = AY[alan];
    const n = a.no;
    const d = await diskHazirla(alan);
    bas($('diskNet'), d.net);
    bas($('diskHiz'), d.hizli);
    oyun.dataset.alan = alan;
    oyun.style.setProperty('--hale', HALE[alan]);
    oyun.style.setProperty('--ic', `${(50 * a.ic) / a.pay}%`);
    oyun.style.setProperty('--tusOran', a.tus);
    $('cerceve').style.backgroundImage = `url(img/cerceve-${n}.webp)`;
    $('gobek').style.backgroundImage = `url(img/gobek-${n}.webp)`;
    $('cevir').style.backgroundImage = `url(img/tus-${n}.webp)`;
    const i = $('ibre');
    const boy = n === 1 && !kisa ? 0.27 : kisa ? 0.17 : 0.2; // of the wheel's width
    const en = boy * a.ibre.oran;
    const uc = 0.5 - (0.5 * a.ic * 0.955) / a.pay + 0.03; // its tip at the pegs
    Object.assign(i.style, { backgroundImage: `url(img/ibre-${n}.webp)`, width: `${en * 100}%`, height: `${boy * 100}%`, left: `${50 - en * a.ibre.uc * 100}%`, top: `${(uc - boy) * 100}%`, transformOrigin: `${a.ibre.uc * 100}% ${n === 1 ? 24 : 12}%` });
    const ay = $('ayak');
    ay.hidden = !a.ayak;
    if (a.ayak) { ay.src = `img/ayak-${n}.webp`; ay.style.top = n === 1 ? '84%' : '71%'; ay.style.width = n === 1 ? '78%' : '88%'; }
    rafYaz();
    dugmeYaz();
  }
  /** A prize's picture. */
  const resim = (key) => {
    const s = document.createElement('span');
    s.className = 'resim';
    const im = new Image();
    im.src = `img/esya/${key}.webp`; im.alt = '';
    s.append(im);
    return s;
  };
  const TUR = { frame: 'Çerçeve', entry: 'Giriş efekti', gift: 'Hediye' };
  const odulAdi = (p) => p.name + (p.count > 1 ? ` ×${p.count}` : '');
  const odulTuru = (p) => (p.days ? `${TUR[p.kind]}, ${p.days} gün` : TUR[p.kind]);
  function rafYaz() {
    $('raf').replaceChildren(...V.arenas[alan].prizes.map((p) => {
      const d = document.createElement('div');
      const b = document.createElement('b');
      const s = document.createElement('small');
      b.textContent = p.name;
      s.textContent = TUR[p.kind];
      d.append(resim(p.key), b, s);
      return d;
    }));
  }

  // --- Choosing a wheel and turns ----------------------------------------------------------------------------------
  function masaKur() {
    $('alanlar').replaceChildren(...SIRA.map((t) => {
      const { price, open } = V.arenas[t];
      const b = document.createElement('button');
      const i = document.createElement('i');
      const ad = document.createElement('b');
      const s = document.createElement('span');
      b.className = `alan${open ? '' : ' kapali'}`;
      b.setAttribute('role', 'radio');
      b.dataset.t = t;
      i.style.backgroundImage = `url(img/kucuk-${AY[t].no}.webp)`;
      ad.textContent = AD[t];
      s.textContent = open ? fmt(price) : 'Kapalı';
      b.append(i, ad, s);
      b.setAttribute('aria-label', open ? `${AD[t]}, tur ${fmt(price)} jeton` : `${AD[t]}, şu an kapalı`);
      b.onclick = () => alanSec(t);
      return b;
    }));
    $('adetler').replaceChildren(...ADET.map((n) => {
      const b = document.createElement('button');
      b.className = 'adet';
      b.setAttribute('role', 'radio');
      b.dataset.n = n;
      b.textContent = `×${n}`;
      b.setAttribute('aria-label', `${n} tur`);
      b.onclick = () => { if (hal !== 'bos' || adet === n) return; Ses.ac(); Ses.cal('tap', 0.6); adet = h.adet = n; not.yaz('adet', n); secimYaz(); dugmeYaz(); };
      return b;
    }));
  }
  function secimYaz() {
    document.querySelectorAll('.alan').forEach((b) => b.setAttribute('aria-checked', b.dataset.t === alan));
    document.querySelectorAll('.adet').forEach((b) => b.setAttribute('aria-checked', +b.dataset.n === adet));
    oyun.style.setProperty('--adet', ADET.indexOf(adet));
    oyun.style.setProperty('--kat', 2 - SIRA.indexOf(alan));
  }
  let geciyor = false;
  async function alanSec(t) {
    if (hal !== 'bos' || t === alan || geciyor) return;
    if (!V.arenas[t].open) { Ses.ac(); Ses.cal('tap', 0.6, 0.7); sozYaz(`${AD[t]} çarkı şu an kapalı.`, true); return; }
    geciyor = true;
    Ses.ac(); Ses.cal('riser', 0.32, 1.25);
    const yukari = SIRA.indexOf(t) > SIRA.indexOf(alan);
    alan = h.alan = t;
    not.yaz('alan', t);
    secimYaz();
    sonucSil();
    Ses.ruzgar(0.5);
    esinti(yukari ? 1 : -1);
    const c = $('cark');
    const git = c.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${yukari ? 46 : -46}%) scale(.86)`, opacity: 0 }], { duration: SAKIN ? 80 : 340, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' });
    await Promise.all([git.finished, diskHazirla(t)]);
    await giydir();
    aci = 0;
    fonYaz(fon[alan]);
    const gel = c.animate([{ transform: `translateY(${yukari ? -46 : 46}%) scale(.86) rotate(${yukari ? -14 : 14}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: SAKIN ? 80 : 620, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
    git.cancel();
    await gel.finished;
    gel.cancel();
    Ses.ruzgar(0);
    geciyor = false;
  }

  // --- Numbers -----------------------------------------------------------------------------------------------------
  function say(ilk, son, ms, yaz) {
    if (SAKIN || ms <= 0 || ilk === son) { yaz(son); return Promise.resolve(); }
    const t0 = performance.now();
    return new Promise((ok) => {
      const adim = (t) => {
        const p = kisit((t - t0) / ms, 0, 1);
        yaz(p < 1 ? Math.floor(ilk + (son - ilk) * (1 - (1 - p) ** 3)) : son);
        if (p < 1) requestAnimationFrame(adim); else ok();
      };
      requestAnimationFrame(adim);
    });
  }
  let gosterilen = 0;
  const bakiyeYaz = (n) => { gosterilen = n; $('bakiye').textContent = fmt(n); };
  function fonYaz(n) { maden($('fonSayi'), fmt(Math.floor(n)), kisa ? 21 : 34, YAZI[alan], kisa ? W * 0.44 : W * 0.86); $('fon').setAttribute('aria-label', `JACKPOT ${fmt(Math.floor(n))} jeton`); }
  /** The day's free turn: only here, one turn of the first wheel. */
  const bedavaMi = () => V.ucretsiz === true && alan === SIRA[0] && adet === 1;
  const BEDAVA = 'Bugünkü ücretsiz turun hazır. Bu turda JACKPOT yok.';
  function dugmeYaz() {
    const doner = hal === 'doner';
    const bedava = bedavaMi();
    maden($('cevirYazi'), doner ? 'GEÇ' : 'ÇEVİR', kisa ? 23 : 26, YAZI[alan]);
    $('ucret').textContent = bedava ? 'Ücretsiz' : fmt(V.arenas[alan].price * adet);
    $('cevir').classList.toggle('bedava', bedava);
    $('cevir').setAttribute('aria-label', doner ? 'Sonuca geç' : bedava ? 'Çevir, 1 tur, ücretsiz' : `Çevir, ${adet} tur, ${fmt(V.arenas[alan].price * adet)} jeton`);
  }
  function cantaYaz() { const s = $('cantaSayi'); s.hidden = !h.yeni; s.textContent = h.yeni; $('cantaAc').setAttribute('aria-label', h.yeni ? `Çantam, ${h.yeni} yeni` : 'Çantam'); }
  function sozYaz(y = '', hata = false) { const s = $('soz'); s.textContent = y; s.classList.toggle('hata', hata); $('levha').classList.toggle('sus', !y && !$('taneler').childElementCount); }
  function toplamYaz(n, kar) {
    const t = $('toplam');
    if (n === null) { t.className = 'toplam'; t.replaceChildren(); return; }
    t.className = `toplam var${kar ? ' kar' : ''}`;
    if (!t.firstChild) { const im = new Image(); im.src = 'img/jeton.webp'; im.alt = ''; t.append(im, document.createElement('span')); }
    t.lastChild.textContent = fmt(n);
  }
  function sonucSil() {
    $('taneler').replaceChildren();
    $('taneler').className = 'taneler';
    toplamYaz(null);
    $('dilimIsik').className = '';
    $('kazanc').classList.remove('goster');
    $('raf').hidden = false;
    sozYaz();
  }

  // --- Mist and sparks ---------------------------------------------------------------------------------------------
  const bugu = (() => { // a soft trace of wind: no line, a mist fading at its ends
    const c = document.createElement('canvas'); c.width = 320; c.height = 96;
    const x = c.getContext('2d');
    for (let i = 0; i < 46; i++) {
      const u = i / 45;
      const r = 8 + 26 * Math.sin(Math.PI * u) ** 1.4;
      const y = 48 + Math.sin(u * 5.2) * 11;
      const g = x.createRadialGradient(20 + u * 280, y, 0, 20 + u * 280, y, r);
      g.addColorStop(0, `rgba(226,240,255,${0.085 * Math.sin(Math.PI * u)})`); g.addColorStop(1, 'rgba(226,240,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 320, 96);
    }
    return c;
  })();
  const kivilcim = (() => { const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'); const g = x.createRadialGradient(24, 24, 0, 24, 24, 24); g.addColorStop(0, '#fffdf0'); g.addColorStop(0.18, '#ffe59a'); g.addColorStop(0.5, 'rgba(255,190,80,.35)'); g.addColorStop(1, 'rgba(255,170,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 48, 48); return c; })();
  const parilti = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.translate(32, 32); for (const [a, b] of [[30, 1.6], [17, 1.2]]) for (let i = 0; i < 4; i++) { x.save(); x.rotate((i * Math.PI) / 2 + (a < 20 ? Math.PI / 4 : 0)); const g = x.createLinearGradient(0, 0, a, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,240,200,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(0, -b); x.lineTo(a, 0); x.lineTo(0, b); x.fill(); x.restore(); } const g = x.createRadialGradient(0, 0, 0, 0, 0, 11); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,240,200,0)'); x.fillStyle = g; x.fillRect(-12, -12, 24, 24); return c; })();
  const jeton = await yukle('jeton');
  /**
   * The wind around the wheel. It doesn't follow the wheel's speed at once: it fills slowly, in ARTIS seconds, and calms
   * softly as the wheel slows down (owners). The mists come one by one (sira: at what strength), never before the wheel.
   */
  const ARTIS = 3.4;
  let ruzgarGucu = 0;
  const ruzgarAdimi = (g, dt) => {
    const hedef = kisit(g * 2.5, 0, 1);
    ruzgarGucu = hedef > ruzgarGucu ? Math.min(hedef, ruzgarGucu + dt / ARTIS) : ruzgarGucu + (hedef - ruzgarGucu) * (1 - Math.exp(-dt / 0.6));
    if (ruzgarGucu < 0.002) ruzgarGucu = 0;
  };
  const yumusak = (x) => { const u = kisit(x, 0, 1); return u * u * (3 - 2 * u); };
  const izler = Array.from({ length: SAKIN ? 0 : 9 }, (_, i) => ({ a: (i * 137.5) % 360, r: 0.54 + ((i * 7) % 10) / 45, b: 0.42 + ((i * 3) % 7) / 16, h: 0.55 + ((i * 5) % 9) / 18, s: i % 2, sira: (i / 9) * 0.6 }));
  const esintiler = Array.from({ length: SAKIN ? 0 : 5 }, (_, i) => ({ x: Math.random(), y: 0.1 + i * 0.17, h: 0.012 + Math.random() * 0.016, b: 0.6 + Math.random() * 0.5 }));
  let dikey = 0;          // the mists slide up or down while the wheel changes
  const esinti = (yon) => { dikey = yon * 1.6; };
  let parcalar = [];
  function sac(x, y, n, guc = 1) {
    if (SAKIN) return;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283; const v = (70 + Math.random() * 270) * guc; parcalar.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80 * guc, g: 330, o: 0, s: 0.55 + Math.random() * 0.8, b: 5 + Math.random() * 11, i: Math.random() < 0.3 ? parilti : kivilcim, d: Math.random() * 3 }); }
  }
  function jetonYagdir(n) {
    if (SAKIN) return;
    for (let i = 0; i < n; i++) parcalar.push({ x: Math.random() * W, y: -30 - Math.random() * H * 0.7, vx: (Math.random() - 0.5) * 30, vy: 150 + Math.random() * 190, g: 170, o: 0, s: 3.4, b: 16 + Math.random() * 14, i: jeton, d: Math.random() * 6, don: 3 + Math.random() * 5 });
  }
  /** Coins fly from the wheel to the wallet; done when the last is there. */
  function jetonUcur(n, x0 = merkez.x, y0 = merkez.y) {
    const c = $('yukle').getBoundingClientRect();
    const k = oyun.getBoundingClientRect();
    const hx = c.left - k.left + 18;
    const hy = c.top - k.top + c.height / 2;
    if (SAKIN) return Promise.resolve();
    let kalan = n;
    return new Promise((ok) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283;
        const r = 26 + Math.random() * 60;
        parcalar.push({ yol: [x0, y0, x0 + Math.cos(a) * r * 1.6, y0 + Math.sin(a) * r * 1.6, hx, hy], o: -i * 0.035, s: 0.72 + Math.random() * 0.16, b: 20, i: jeton, d: Math.random() * 6, don: 7, son: () => { if (kalan % 3 === 0) Ses.cal('coin', 0.28, 1 + Math.random() * 0.25); if (!--kalan) { tak($('yukle'), 'artti'); ok(); } } });
      }
      setTimeout(ok, 2200);
    });
  }
  const tak = (e, s) => { e.classList.remove(s); void e.offsetWidth; e.classList.add(s); };

  // --- A frame -----------------------------------------------------------------------------------------------------
  let oncekiKare = performance.now();
  let sonTik = 0;
  let canli = true;
  const sivriler = [];
  function kare(t) {
    if (!canli) return;
    const dt = Math.min(0.05, (t - oncekiKare) / 1000);
    oncekiKare = t;
    donusAdimi(t, dt);
    const g = kisit(Math.abs(hiz) / 900, 0, 1);
    // The disc.
    $('disk').style.transform = `rotate(${aci}deg)`;
    $('gobek').style.transform = `rotate(${aci}deg)`;
    $('diskHiz').style.opacity = kisit((Math.abs(hiz) - 170) / 330, 0, 1).toFixed(3);
    // The pointer: a spring.
    ibreHiz += (-ibreAci * 900 - ibreHiz * 26) * dt;
    ibreAci += ibreHiz * dt;
    $('ibre').style.transform = `rotate(${ibreAci.toFixed(2)}deg)`;
    ruzgarAdimi(g, dt);
    havaCiz(t, dt, ruzgarGucu);
    isiltiCiz(t, g);
    oneCiz(dt);
    requestAnimationFrame(kare);
  }
  function havaCiz(t, dt, g) {
    const cv = $('hava');
    const c = cv.getContext('2d');
    const y = Math.min(YOGUN, 2);
    c.setTransform(y, 0, 0, y, 0, 0);
    c.clearRect(0, 0, W, H);
    for (const e of esintiler) {
      e.x += e.h * dt * (1 + g * 2);
      e.y += dikey * dt * 0.9;
      if (e.x > 1.5) e.x = -0.6;
      if (e.y > 1.2) e.y = -0.2; if (e.y < -0.2) e.y = 1.2;
      c.globalAlpha = 0.3 + Math.min(0.5, Math.abs(dikey) * 0.5);
      const w = W * e.b;
      c.drawImage(bugu, e.x * W - w / 2, e.y * H, w, w * (0.3 + Math.abs(dikey) * 0.3));
    }
    dikey *= Math.exp(-dt * 2.4);
    if (g > 0) {
      for (const z of izler) {
        z.a += (24 + 150 * g) * z.h * dt;
        const gor = yumusak((g - z.sira) / 0.4);
        if (!gor) continue;
        c.save();
        c.translate(merkez.x, merkez.y);
        c.rotate((z.a * Math.PI) / 180);
        c.globalAlpha = gor * 0.8;
        const w = D * z.b;
        c.translate(0, -D * z.r);
        c.scale(z.s ? 1 : -1, 1);
        c.drawImage(bugu, -w / 2, -w * 0.13, w, w * 0.27);
        c.restore();
      }
    }
  }
  function isiltiCiz(t, g) {
    const cv = $('isilti');
    const c = cv.getContext('2d');
    c.setTransform(YOGUN, 0, 0, YOGUN, 0, 0);
    c.clearRect(0, 0, D, D);
    const r = (D / 2) * (AY[alan].ic / AY[alan].pay);
    c.globalCompositeOperation = 'lighter';
    c.translate(D / 2, D / 2);
    // The golden dividers shine as they pass the light.
    for (let i = 0; i < 12; i++) {
      const a = (((aci + i * 30 + 15) % 360) + 360) % 360;
      for (const isik of [318, 128]) {
        const f = Math.abs(((a - isik + 540) % 360) - 180);
        const k = Math.exp(-((f / 11) ** 2)) * (isik === 318 ? 0.85 : 0.35) * (1 - g * 0.5);
        if (k < 0.03) continue;
        c.save();
        c.rotate((a * Math.PI) / 180);
        const l = c.createLinearGradient(0, -r * 0.3, 0, -r);
        l.addColorStop(0, 'rgba(255,240,190,0)'); l.addColorStop(0.7, `rgba(255,246,214,${k})`); l.addColorStop(1, 'rgba(255,240,190,0)');
        c.fillStyle = l;
        c.fillRect(-D * 0.004, -r, D * 0.008, r * 0.7);
        c.restore();
      }
    }
    // Lights wandering on the frame.
    const n = 3 + Math.round(g * 5);
    for (let i = 0; i < n; i++) {
      const a = (t / (g > 0.1 ? 900 : 5200) + i / n) * 6.283;
      const p = Math.max(0, Math.sin(t / 700 + i * 2.1)) ** 3;
      const b = D * (0.05 + 0.05 * p);
      c.globalAlpha = (0.25 + 0.75 * p) * (g > 0.1 ? 0.8 : 0.6);
      c.drawImage(parilti, Math.cos(a) * D * 0.447 - b / 2, Math.sin(a) * D * 0.447 - b / 2, b, b);
    }
    for (const s of sivriler) { s.o += 0.03; const b = D * 0.16 * (1 - s.o); if (b > 0) { c.globalAlpha = 1 - s.o; c.drawImage(kivilcim, s.x - b / 2, s.y - b / 2, b, b); } }
    while (sivriler.length && sivriler[0].o >= 1) sivriler.shift();
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }
  function oneCiz(dt) {
    const cv = $('one');
    const c = cv.getContext('2d');
    const y = Math.min(YOGUN, 2);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (!parcalar.length) { if (cv.dolu) { c.clearRect(0, 0, cv.width, cv.height); cv.dolu = false; } return; }
    cv.dolu = true;
    c.clearRect(0, 0, cv.width, cv.height);
    const biten = [];
    for (const p of parcalar) {
      p.o += dt;
      if (p.o < 0) continue;
      const u = p.o / p.s;
      if (u >= 1) { biten.push(p); continue; }
      let b = p.b;
      let s = 1;
      if (p.yol) {
        const e = u < 0.32 ? 0 : ((u - 0.32) / 0.68) ** 2.2;
        const q = 1 - (1 - Math.min(1, u / 0.32)) ** 3;
        const [x0, y0, x1, y1, x2, y2] = p.yol;
        p.x = x0 + (x1 - x0) * q + (x2 - x1) * e;
        p.y = y0 + (y1 - y0) * q + (y2 - y1) * e - Math.sin(e * Math.PI) * 30;
        b *= 1 - e * 0.25;
      } else {
        p.vy += p.g * dt; p.vx *= 1 - dt * 0.9; p.x += p.vx * dt; p.y += p.vy * dt;
        s = p.i === jeton ? Math.min(1, (1 - u) * 6) : 1 - u;
        if (p.i !== jeton) b *= 0.6 + s * 0.7;
      }
      p.d += (p.don ?? 0) * dt;
      c.setTransform(y, 0, 0, y, p.x * y, p.y * y);
      if (p.don) c.scale(0.35 + 0.65 * Math.abs(Math.cos(p.d)), 1); else c.rotate(p.d);
      c.globalAlpha = s;
      c.globalCompositeOperation = p.i === jeton ? 'source-over' : 'lighter';
      c.drawImage(p.i, -b / 2, -b / 2, b, b);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    if (biten.length) { parcalar = parcalar.filter((p) => !biten.includes(p)); biten.forEach((p) => p.son?.()); }
  }

  // --- The turn: a small pull back, then it speeds up and slows down for long ------------------------------------------
  const GERI = 0.36;
  const HIZLAN = 0.11;
  const US = 2.35;
  const alanHiz = HIZLAN / 2 + (1 - HIZLAN) / (US + 1);
  const yolu = (u) => (u < HIZLAN ? (u * u) / (2 * HIZLAN) : HIZLAN / 2 + ((1 - HIZLAN) / (US + 1)) * (1 - ((1 - u) / (1 - HIZLAN)) ** (US + 1))) / alanHiz;
  /** While the answer is late the wheel speeds up by itself, up to this many degrees a second. */
  const SERBEST = 820;
  const IVME = 1_250;
  const cevre = (x) => ((x % 360) + 360) % 360;
  /** Stops anywhere in the slice; never near an edge on purpose. */
  const durak = (s) => -s * 30 + (Math.random() - 0.5) * 18;
  /** The key was pressed: the wheel is drawn back while the server decides. */
  const kurul = () => { tur = { t0: performance.now(), a0: aci, cek: SAKIN ? 0 : 9, v: 0 }; };
  /** The answer is here: stops on slice `s`. */
  function don(s, sure, turSay) {
    return new Promise((ok) => {
      const t = performance.now();
      tur.ok = ok;
      tur.hedef = durak(s);
      if (!tur.v) {
        // Still drawn back: the whole turn from there.
        const a1 = tur.a0 - tur.cek;
        Object.assign(tur, { a1, sure, yol: turSay * 360 + cevre(tur.hedef - a1), t1: Math.max(t, tur.t0 + (tur.cek ? GERI * 1000 : 0)) });
      } else {
        // On its way already: to full speed, then slowly down to the slice.
        const V1 = Math.max(900, tur.v);
        const Ti = (V1 - tur.v) / IVME;
        const orta = aci + ((tur.v + V1) / 2) * Ti;
        const T = sure * 0.86;
        const yol = (V1 * T) / 3.35;
        const D2 = cevre(tur.hedef - orta - yol) + yol;
        tur.iv = { t0: t, a0: aci, v0: tur.v, T: Ti };
        tur.kes = { t0: t + Ti * 1000, a0: orta, D: D2, T, q: (V1 * T) / D2 };
      }
      if (tur.acele) hizlan();
    });
  }
  /** No turn came of it: the wheel goes back to where it was, or runs out. */
  const birak = () => new Promise((ok) => {
    const t0 = performance.now();
    const D2 = tur.v ? (tur.v * 1.3) / 3 : tur.a0 - aci;
    Object.assign(tur, { ok, gecildi: true, iv: null, kes: { t0, a0: aci, D: D2, T: tur.v ? 1.3 : 0.45, q: 3 } });
  });
  /** A second press: straight to the result. */
  function hizlan() {
    if (!tur || tur.gecildi) return;
    if (!tur.ok) { tur.acele = true; return; }
    tur.gecildi = true;
    const v = Math.max(300, Math.abs(hiz));
    const T = 0.95;
    const yol = Math.max(200, (v * T) / 3.2);
    const D2 = cevre(tur.hedef - aci - yol) + yol;
    tur.iv = null;
    tur.kes = { t0: performance.now(), a0: aci, D: D2, T, q: kisit((v * T) / D2, 1.6, 5) };
  }
  function donusAdimi(t, dt) {
    if (!tur) { hiz = 0; Ses.ruzgar(ruzgarGucu); return; }
    const once = aci;
    let son = false;
    if (tur.iv && t < tur.iv.t0 + tur.iv.T * 1000) {
      const s = Math.max(0, t - tur.iv.t0) / 1000;
      aci = tur.iv.a0 + tur.iv.v0 * s + (IVME / 2) * s * s;
    } else if (tur.kes) {
      const u = kisit((t - tur.kes.t0) / 1000 / tur.kes.T, 0, 1);
      aci = tur.kes.a0 + tur.kes.D * (1 - (1 - u) ** tur.kes.q);
      son = u >= 1;
    } else {
      const s = (t - tur.t0) / 1000;
      if (tur.cek && s < GERI) aci = tur.a0 - tur.cek * (1 - Math.cos((s / GERI) * Math.PI)) / 2;
      else if (tur.ok) {
        const u = kisit((t - tur.t1) / 1000 / tur.sure, 0, 1);
        aci = tur.a1 + tur.yol * yolu(u);
        son = u >= 1;
      } else if (!SAKIN) {
        tur.v = Math.min(SERBEST, tur.v + IVME * dt);
        aci += tur.v * dt;
      }
    }
    hiz = (aci - once) / Math.max(dt, 0.001);
    Ses.ruzgar(ruzgarGucu * 0.8);
    // The pegs touch the pointer whenever the angle + 15 passes a multiple of 30.
    const gec = Math.floor((aci - 15 + 4.5) / 30) - Math.floor((once - 15 + 4.5) / 30);
    if (gec) {
      ibreYon = Math.sign(aci - once);
      const guc = kisit(Math.abs(hiz) / 260, 0.35, 1);
      ibreAci = -ibreYon * (n1() ? 11 : 15) * guc;
      ibreHiz = 0;
      if (t - sonTik > 46) {
        const ara = t - sonTik;
        sonTik = t;
        Ses.cal('tick', 0.35 + 0.35 * (1 - kisit(Math.abs(hiz) / 900, 0, 1)), 0.92 + Math.random() * 0.12);
        if (ara > 110) titre(10);
        sivriler.push({ x: 0, y: -(D / 2) * (AY[alan].ic / AY[alan].pay) * 0.96, o: 0.25 });
      }
    }
    if (son) { aci = cevre(aci); hiz = 0; const ok = tur.ok; tur = null; ok(); }
  }
  const n1 = () => AY[alan].no === 1;

  // --- A spin ------------------------------------------------------------------------------------------------------
  const SOZ = [[100, 'EFSANE'], [25, 'MUHTEŞEM'], [10, 'HARİKA'], [5, 'SÜPER'], [1.0001, 'GÜZEL']];
  const yeniRef = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
  /**
   * Asks for a spin. An answer that got lost is asked for again with the same `ref`, which never takes a second turn; it is
   * kept on the phone till its result has been shown (bekleyenSor), in case the page is closed meanwhile.
   */
  async function iste(arena, count, stake, free) {
    const ref = yeniRef();
    not.yaz('bekleyen', ref);
    for (let i = 0; ; i++) {
      try { return await post('spin', { arena, count, stake, ref, ...(free && { free }) }); } catch (e) {
        if (e.koptu && i < 2) { await bekle(700 * (i + 1)); continue; }
        if (!e.koptu) not.sil('bekleyen');
        throw e;
      }
    }
  }
  /** The balance and the funds an answer brought. The coins of a spin still on their way to the wallet count as here. */
  function paraAl(r) {
    if (r.balance !== null && r.balance !== undefined) bakiye = r.balance + (r.spin && !r.spin.paid ? r.spin.coins : 0);
    fon = r.funds;
    if (r.free !== undefined) V.ucretsiz = r.free;
  }
  function yetmez() {
    Ses.cal('tap', 0.6, 0.7);
    titre(30);
    sozYaz('Jetonun yetmiyor, + ile yükle.', true);
    $('yukle').animate([{ translate: '0' }, { translate: '-6px' }, { translate: '6px' }, { translate: '-3px' }, { translate: '0' }], 320);
  }
  async function cevir() {
    Ses.ac();
    if (hal === 'doner') { if (performance.now() - basladi > 500) hizlan(); return; }
    if (hal !== 'bos' || geciyor || oldu || performance.now() - bitti < 450) return;
    const t = alan;
    const n = adet;
    const ucret = V.arenas[t].price * n;
    if (!V.arenas[t].open) { sozYaz('Bu çark şu an kapalı.', true); return; }
    // One whose result never arrived comes first.
    if (not.oku('bekleyen')) { sozYaz('Önceki turunun sonucuna bakılıyor…'); void tazele(); return; }
    const bedava = bedavaMi();
    if (!bedava && bakiye < ucret) { yetmez(); return; }
    hal = 'doner';
    oyun.dataset.hal = 'doner';
    basladi = performance.now();
    sonucSil();
    $('raf').hidden = n > 1;
    dugmeYaz();
    tak($('cevir'), 'basili'); setTimeout(() => $('cevir').classList.remove('basili'), 160);
    Ses.cal('spin', 0.7);
    titre(14);
    kurul();
    const fonOnce = fon[t];
    try {
      const cevap = await iste(t, n, bedava ? 0 : ucret, bedava);
      paraAl(cevap);
      const r = cevap.spin;
      say(gosterilen, bakiye - r.coins, 380, bakiyeYaz);
      // A turn's share goes into the JACKPOT; one that was won shows only when the wheel says so.
      if (!r.jackpot) say(fonOnce, fon[t], 700, fonYaz);
      const sure = SAKIN ? 0.7 : n === 1 ? 5 : n === 10 ? 6.4 : 7.6;
      const dolum = taneDiz(t, r, sure);
      await don(r.slices[r.best], sure, n === 1 ? 5 : n === 10 ? 7 : 9);
      dolum.bitir();
      await sonuc(t, n, r, ucret);
      not.sil('bekleyen');
      uygulama('updateAppCoin');
    } catch (e) {
      if (tur) await birak();
      $('raf').hidden = false;
      if (e.neden === 'free_used') V.ucretsiz = false;
      if (e.neden === 'insufficient_funds') { yetmez(); void tazele(); } else sozYaz(e.koptu ? 'Bağlantı koptu. Tur alındıysa sonucu bağlanınca gelir.' : e.message, true);
      if (e.koptu) setTimeout(tazele, 3_000);
    } finally {
      hal = 'bos';
      oyun.dataset.hal = 'bos';
      bitti = performance.now();
      dugmeYaz();
    }
  }
  /** ×10 and ×50: the results fall one by one while the wheel turns, the best one when it stops. */
  function taneDiz(t, r, sure) {
    const n = r.slices.length;
    const kutu = $('taneler');
    if (n === 1) return { bitir() {} };
    kutu.className = `taneler${n > 10 ? ' cok' : ''}`;
    const { price, odul } = V.arenas[t];
    let toplam = 0;
    const sira = r.slices.map((_, i) => i).filter((i) => i !== r.best);
    const koy = (i) => {
      const s = r.slices[i];
      const o = odul[s];
      const jack = s === V.jackpot;
      const e = document.createElement('span');
      const x = r.wins[i] / price;
      e.className = `tane${jack ? ' fonlu' : o ? ' esya' : x >= 5 ? ' cokiyi' : x >= 1 ? ' iyi' : ''}`;
      if (n <= 10) { if (o) e.append(resim(o.key)); else e.textContent = jack ? 'JACKPOT' : fmt(r.wins[i]); }
      kutu.append(e);
      toplam += r.wins[i];
      toplamYaz(toplam, false);
    };
    let k = 0;
    const saatler = sira.map((i, j) => setTimeout(() => { if (k !== j) return; koy(i); k++; sozYaz(`${k} / ${n} tur`); if (n <= 10 || j % 4 === 0) Ses.cal('coin', 0.16, 0.9 + (j / n) * 0.35); }, 900 + ((sure * 1000 - 900) * (j + 0.4)) / n));
    return { bitir() { saatler.forEach(clearTimeout); while (k < sira.length) koy(sira[k++]); koy(r.best); } };
  }
  let isikSon = 0;
  async function sonuc(t, n, r, ucret) {
    const s = r.slices[r.best];
    const odeme = r.coins;
    const isik = $('dilimIsik');
    isik.style.setProperty('--dilim', s);
    tak(isik, 'yan');
    Ses.cal('stop', 0.8);
    titre(22);
    const jack = r.jackpot > 0;
    const oran = odeme / ucret;
    const tek = n === 1;
    if (jack) { await buyuk(r.jackpot); fonYaz(fon[t]); }
    const kar = odeme > ucret;
    if (!tek || (odeme && !r.prizes.length)) toplamYaz(odeme, kar);
    clearTimeout(isikSon);
    isikSon = setTimeout(() => { if (hal === 'bos') isik.className = ''; }, 6_500);
    // Praise only for a real win.
    if (!jack && kar) {
      const soz = SOZ.find(([x]) => oran >= x)[1];
      const buyukMu = oran >= 5;
      Ses.cal(buyukMu ? 'win-big' : 'win', 0.8);
      titre(buyukMu ? [20, 50, 20, 50, 40] : [16, 40, 20]);
      const ms = SAKIN ? 1200 : oran >= 25 ? 3000 : buyukMu ? 2400 : 1700;
      const k = $('kazanc');
      k.style.setProperty('--sure', `${ms}ms`);
      maden($('kazancSoz'), soz, kisa ? 26 : 34, YAZI[t], W * 0.9);
      maden($('kazancSayi'), '+' + fmt(0), kisa ? 40 : 54, YAZI[t], W * 0.94);
      tak(k, 'goster');
      sac(merkez.x, merkez.y, oran >= 25 ? 90 : buyukMu ? 60 : 26, buyukMu ? 1.3 : 0.9);
      if (oran >= 25) jetonYagdir(50);
      await say(0, odeme, ms * 0.42, (x) => maden($('kazancSayi'), '+' + fmt(x), kisa ? 40 : 54, YAZI[t], W * 0.94));
      const uc = jetonUcur(oran >= 25 ? 26 : buyukMu ? 18 : 11);
      say(gosterilen, bakiye, 900, bakiyeYaz);
      await Promise.all([uc, bekle(ms * 0.4)]);
    } else if (!jack) {
      if (odeme > 0) { if (oran >= 1) Ses.cal('coins', 0.5); else Ses.cal('coin', 0.45); if (odeme) jetonUcur(tek ? 3 : 6); }
      say(gosterilen, bakiye, 500, bakiyeYaz);
    } else await say(gosterilen, bakiye, 700, bakiyeYaz);
    sozYaz(tek ? '' : `${n} tur, ${fmt(ucret)} jeton`);
    if (r.prizes.length || r.turned) { await bekle(SAKIN ? 0 : kar || jack ? 100 : 520); await odulKarti(r.prizes, r.turned); }
  }

  // --- JACKPOT -----------------------------------------------------------------------------------------------------
  function buyuk(n) {
    const b = $('buyuk');
    b.hidden = false;
    Ses.cal('jackpot', 1);
    titre([40, 60, 40, 60, 120]);
    maden($('buyukSoz'), 'JACKPOT', kisa ? 40 : 58, 'altin', W * 0.92);
    maden($('buyukSayi'), fmt(0), kisa ? 42 : 60, 'altin', W * 0.94);
    jetonYagdir(120);
    sac(W / 2, H * 0.5, 100, 1.7);
    const acildi = performance.now();
    const yagmur = setInterval(() => jetonYagdir(26), 900);
    say(0, n, SAKIN ? 0 : 3200, (x) => maden($('buyukSayi'), fmt(x), kisa ? 42 : 60, 'altin', W * 0.94)).then(() => sac(W / 2, H * 0.68, 70, 1.4));
    return new Promise((ok) => {
      b.onclick = () => { if (performance.now() - acildi < (SAKIN ? 400 : 3500)) return; clearInterval(yagmur); b.onclick = null; b.hidden = true; ok(); };
    });
  }

  // --- A won prize -------------------------------------------------------------------------------------------------
  // Everything is in Çantam already. Whoever wins a frame or an effect they have is asked whether to give it to someone, a
  // prize marked `ask` always (owners, 24 Dec 2026); a gift is never asked about: it is sent from Çantam whenever they like.
  const kutula = (p, buyukMu) => {
    const f = document.createElement('figure');
    f.dataset.id = p.key;
    if (p.kind === 'frame') { const y = document.createElement('span'); y.className = 'yuz'; f.append(y); }
    const im = new Image();
    im.alt = '';
    im.src = `img/esya/${p.key}${p.kind === 'frame' && buyukMu && !SAKIN ? '-hareket' : ''}.webp`;
    f.append(im);
    if (p.count > 1) { const a = document.createElement('em'); a.textContent = `×${p.count}`; f.append(a); }
    return f;
  };
  const birlestir = (d) => (d.length < 2 ? d.join('') : `${d.slice(0, -1).join(', ')} ve ${d.at(-1)}`);
  function odulKarti(l, jetonla) {
    if (!l.length) { sozYaz(`Süren dolu olduğu için yerine ${fmt(jetonla)} jeton verildi.`); return Promise.resolve(); }
    const o = $('odul');
    const boy = (kisa ? 150 : 236) * (l.length === 1 ? 1 : l.length === 2 ? 0.72 : 0.5);
    $('odulEsya').style.setProperty('--esya', `${Math.round(Math.min(boy, (W - 44) / l.length))}px`);
    $('odulEsya').replaceChildren(...l.map((p) => kutula(p, l.length < 3)));
    $('odulAd').textContent = birlestir(l.map(odulAdi));
    const zaten = l.filter((p) => p.had);
    const yeniSor = l.filter((p) => !p.had && p.ask);
    const sorulan = [...zaten, ...yeniSor];
    const soru = [
      zaten.length ? `${l.length === 1 ? 'Bu' : birlestir(zaten.map(odulAdi))} zaten sende var. ` : '',
      l.length > 1 && yeniSor.length ? `${birlestir([...(zaten.length ? [zaten.length > 1 ? 'Onları' : 'Onu'] : []), ...yeniSor.map((p) => `${p.name} ödülünü`)])} başkasına` : 'Başkasına',
      ' göndermek ister misin?'].join('');
    $('odulYazi').textContent = `${l.length === 1 ? `${odulTuru(l[0])}. ` : `${l.map((p) => (p.days ? `${p.days} gün ${TUR[p.kind].toLocaleLowerCase('tr')}` : `${p.count} hediye`)).join(', ')}. `}${sorulan.length
      ? soru
      : `Çantana eklendi.${l.length === 1 && l[0].kind === 'gift' ? ' İstediğin zaman, istediğin kişiye gönderebilirsin.' : ''}`}`;
    o.hidden = false;
    Ses.cal('win-big', 0.75, 1.06);
    titre([20, 40, 30]);
    setTimeout(() => sac(W / 2, H * 0.38, 54, 1.2), 180);
    return new Promise((ok) => {
      const kapat = async (gonder) => {
        Ses.cal('tap', 0.6);
        // Seen: closing the page from here on doesn't show it again.
        not.sil('bekleyen');
        o.hidden = true;
        h.yeni += l.length;
        cantaYaz();
        const kalan = gonder ? l.filter((p) => !sorulan.includes(p)) : l;
        if (kalan.length) cantayaUcur(kalan);
        if (gonder) for (const p of sorulan) if (!(await kimeAc(p))) cantayaUcur([p]);
        ok();
      };
      const tus = (yazi, sinif, is) => { const b = document.createElement('button'); b.textContent = yazi; b.className = sinif; b.onclick = is; return b; };
      $('odulTus').replaceChildren(...(sorulan.length
        ? [tus('Evet, gönder', 'altinTus', () => kapat(true)), tus('Çantamda kalsın', 'sadeTus', () => kapat(false))]
        : [tus('Tamam', 'altinTus', () => kapat(false))]));
    });
  }
  /** A won thing shrinks into the bag's key. */
  function cantayaUcur(l) {
    if (SAKIN) return;
    const k = oyun.getBoundingClientRect();
    const c = $('cantaAc').getBoundingClientRect();
    l.forEach((p, i) => {
      const im = new Image();
      im.src = `img/esya/${p.key}.webp`; im.className = 'ucan'; im.alt = '';
      const b = kisa ? 90 : 130;
      Object.assign(im.style, { width: `${b}px`, left: `${W / 2 - b / 2 + (i - (l.length - 1) / 2) * b * 0.8}px`, top: `${H * 0.38 - b / 2}px` });
      oyun.append(im);
      const dx = c.left - k.left + c.width / 2 - (parseFloat(im.style.left) + b / 2);
      const dy = c.top - k.top + c.height / 2 - (parseFloat(im.style.top) + b / 2);
      im.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * 0.35}px, ${dy * 0.2 + 30}px) scale(.8)`, opacity: 1, offset: 0.45 }, { transform: `translate(${dx}px, ${dy}px) scale(.12)`, opacity: 0.5 }], { duration: 620, delay: i * 90, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'both' }).finished.then(() => { im.remove(); Ses.cal('coin', 0.4, 1.3); tak($('cantaAc'), 'artti'); });
    });
  }

  // --- The bag, giving ----------------------------------------------------------------------------------------------
  const satir = (s) => { const p = document.createElement('p'); p.className = 'bosCanta'; p.textContent = s; return p; };
  let cantaSira = 0;
  async function cantaCiz() {
    const bu = ++cantaSira;
    $('cantaNot').hidden = true;
    $('cantaListe').replaceChildren(satir('Çantana bakılıyor…'));
    let l;
    try { l = (await post('bag')).items; } catch (e) { if (bu === cantaSira) $('cantaListe').replaceChildren(satir(e.message)); return; }
    if (bu !== cantaSira) return;
    if (!l.length) { $('cantaListe').replaceChildren(satir('Çarktan kazandığın çerçeve, giriş efekti ve hediyeler burada durur.')); return; }
    $('cantaNot').hidden = !l.some((p) => p.kind === 'gift');
    $('cantaListe').replaceChildren(...l.map((p) => {
      const d = document.createElement('div');
      d.className = 'cantaSatir';
      const y = document.createElement('div');
      const b = document.createElement('b');
      const s = document.createElement('small');
      b.textContent = p.name;
      s.textContent = p.kind === 'gift' ? `${p.count} hediye` : p.days ? `${TUR[p.kind]}, ${p.days} gün kaldı` : `${TUR[p.kind]}, süresiz`;
      y.append(b, s);
      d.append(resim(p.key), y);
      return d;
    }));
  }
  $('cantaAc').onclick = () => { if (hal !== 'bos') return; Ses.ac(); Ses.cal('tap', 0.6); h.yeni = 0; cantaYaz(); void cantaCiz(); pencere('canta'); };
  const RENK = [['#d9774f', '#8c2f3c'], ['#3a8fd0', '#173a7c'], ['#2fb39a', '#0c5661'], ['#d9a441', '#80501a'], ['#cf5d73', '#74213f'], ['#5f78cf', '#273479'], ['#4bb7d6', '#175a86'], ['#8d9ab4', '#3c4966']];
  /** Someone's round face: their photo over the first letter of their name. */
  function yuz(k) {
    const i = document.createElement('i');
    const [a, b] = RENK[[...String(k.no)].reduce((t, c) => t + c.charCodeAt(0), 0) % RENK.length];
    i.style.setProperty('--a', a);
    i.style.setProperty('--b', b);
    i.setAttribute('aria-hidden', 'true');
    i.textContent = ([...k.name.trim()][0] ?? '?').toLocaleUpperCase('tr');
    if (k.face) { const im = new Image(); im.alt = ''; im.onerror = () => im.remove(); im.src = `${API}/api/orbit/face/${k.face}`; i.append(im); }
    return i;
  }
  /** Gives the item just won to someone. True when it went; closing the window keeps it in the bag. */
  function kimeAc(p) {
    let kisi = null;
    let gitti = false;
    let gidiyor = false;
    const ad = document.createElement('b');
    const s = document.createElement('small');
    ad.textContent = p.name;
    s.textContent = odulTuru(p);
    ad.append(s);
    $('kimeEsya').replaceChildren(resim(p.key), ad);
    const gonder = $('gonder');
    gonder.disabled = true;
    gonder.textContent = 'Gönder';
    const hata = (x) => { $('araHata').textContent = x; if (x) titre(20); };
    const kisiler = $('kisiler');
    kisiler.replaceChildren();
    post('people').then(({ people }) => kisiler.replaceChildren(...people.map((k) => {
      const b = document.createElement('button');
      const a = document.createElement('span');
      b.className = 'kisi';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      a.textContent = k.name;
      b.append(yuz(k), a);
      b.onclick = () => { if (gidiyor) return; kisi = k; hata(''); Ses.cal('tap', 0.5); kisiler.querySelectorAll('.kisi').forEach((x) => x.setAttribute('aria-checked', x === b)); gonder.disabled = false; };
      return b;
    }))).catch(() => {});
    const birakKisi = () => { kisi = null; gonder.disabled = true; $('bulunan').hidden = true; kisiler.hidden = false; kisiler.querySelectorAll('.kisi').forEach((x) => x.setAttribute('aria-checked', 'false')); };
    const alanId = $('araId');
    const bul = $('ara').querySelector('button');
    let sira = 0;
    alanId.value = '';
    bul.textContent = 'Bul';
    hata('');
    birakKisi();
    alanId.oninput = () => { sira++; hata(''); bul.textContent = 'Bul'; if (!$('bulunan').hidden) birakKisi(); };
    $('ara').onsubmit = async (e) => {
      e.preventDefault();
      if (gidiyor) return;
      const no = alanId.value.replace(/[\s-]/g, '');
      if (!/^(\d{8}|\d{12})$/.test(no)) { hata('ID 8 ya da 12 haneli olmalı'); return; }
      const bu = ++sira;
      hata('');
      bul.textContent = 'Aranıyor';
      let k = null;
      let neden = '';
      try { k = (await post('find', { no })).person; } catch (x) { neden = x.message; }
      if (bu !== sira) return;
      bul.textContent = 'Bul';
      if (!k) { birakKisi(); hata(neden); return; }
      kisi = k;
      alanId.blur();
      Ses.cal('tap', 0.5);
      const d = document.createElement('div');
      const b = document.createElement('b');
      const kucuk = document.createElement('small');
      const x = document.createElement('button');
      b.textContent = k.name;
      kucuk.textContent = `ID ${k.no}`;
      d.append(b, kucuk);
      x.textContent = '×';
      x.type = 'button';
      x.setAttribute('aria-label', 'Seçimi kaldır');
      x.onclick = () => { if (gidiyor) return; alanId.value = ''; birakKisi(); };
      $('bulunan').replaceChildren(yuz(k), d, x);
      $('bulunan').hidden = false;
      kisiler.hidden = true;
      gonder.disabled = false;
    };
    gonder.onclick = async () => {
      if (!kisi || gidiyor) return;
      const k = kisi;
      gidiyor = true;
      gonder.disabled = true;
      gonder.textContent = 'Gönderiliyor';
      hata('');
      try {
        // Sent again after a lost answer it says the same: it went once.
        await post('give', { prize: p.id, to: k.no }).catch((e) => { if (!e.koptu) throw e; return post('give', { prize: p.id, to: k.no }); });
        gitti = true;
        h.yeni = Math.max(0, h.yeni - 1);
        cantaYaz();
        $('kime').close();
        vardi(p, k);
      } catch (e) {
        hata(e.message);
        gonder.disabled = !kisi;
      } finally {
        gidiyor = false;
        gonder.textContent = 'Gönder';
      }
    };
    pencere('kime');
    return new Promise((ok) => $('kime').addEventListener('close', () => ok(gitti), { once: true }));
  }
  /** It flies to whoever got it. */
  function vardi(p, k) {
    const v = document.createElement('div');
    const s = document.createElement('p');
    v.className = 'varan';
    v.setAttribute('role', 'status');
    s.textContent = `${k.name} hediyeni aldı`;
    v.append(yuz(k), s);
    oyun.append(v);
    setTimeout(() => v.remove(), 2700);
    Ses.cal('riser', 0.4, 1.4);
    const im = new Image();
    im.src = `img/esya/${p.key}.webp`; im.className = 'ucan'; im.alt = '';
    const b = kisa ? 110 : 150;
    Object.assign(im.style, { width: `${b}px`, left: `${W / 2 - b / 2}px`, top: `${H * 0.4 - b / 2}px` });
    oyun.append(im);
    im.animate([{ transform: `translateY(${H * 0.42}px) scale(.7) rotate(-10deg)`, opacity: 0 }, { transform: `translateY(${H * 0.16}px) scale(1.15) rotate(4deg)`, opacity: 1, offset: 0.55 }, { transform: 'translateY(-22px) scale(.3)', opacity: 0 }], { duration: SAKIN ? 10 : 900, easing: 'cubic-bezier(.3,0,.4,1)', fill: 'both' }).finished.then(() => { im.remove(); sac(W / 2, H * 0.4 - 20, 46, 1); Ses.cal('win', 0.7); titre([16, 40, 24]); });
  }
  function pencere(id) { const d = $(id); d.tabIndex = -1; d.showModal(); d.focus({ preventScroll: true }); d.scrollTop = 0; }
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-kapat]')) d.close(); }));

  // --- The other keys -----------------------------------------------------------------------------------------------
  $('cevir').onclick = cevir;
  $('carkTus').onclick = cevir;
  $('yukle').onclick = () => { if (hal !== 'bos') return; Ses.ac(); Ses.cal('tap', 0.6); uygulama('showRecharge', ''); };
  $('ses').onclick = () => { h.ses = !h.ses; not.yaz('ses', h.ses ? '1' : '0'); $('ses').setAttribute('aria-pressed', h.ses); Ses.ac(); Ses.sesAyar(); };
  $('nasil').onclick = () => { Ses.ac(); Ses.cal('tap', 0.6); pencere('bilgi'); };
  $('bilgiKapat').onclick = () => $('bilgi').close();
  $('perdeTus').onclick = () => uygulama('closeGame');
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => { canli = !document.hidden; if (canli) { oncekiKare = performance.now(); requestAnimationFrame(kare); void tazele(); } else Ses.ruzgar(0); });

  // --- Between the spins: the balance and the JACKPOT now, a spin whose result never arrived --------------------------
  let soruyor = false;
  async function tazele() {
    if (soruyor || oldu || uzakta || document.hidden || hal !== 'bos') return;
    soruyor = true;
    try {
      const ref = not.oku('bekleyen');
      const r = ref ? await post('result', { ref }) : await post('state');
      if (hal !== 'bos') return;
      const once = fon[alan];
      const vardi = V.ucretsiz;
      paraAl(r);
      if (vardi !== V.ucretsiz) dugmeYaz();
      if (gosterilen !== bakiye) say(gosterilen, bakiye, 500, bakiyeYaz);
      if (once !== fon[alan] && !geciyor) say(once, fon[alan], 700, fonYaz);
      if (!ref) return;
      if (r.spin) {
        hal = 'bekler';
        sozYaz(`Yarım kalan turun bitti: ${fmt(r.spin.coins)} jeton${r.spin.jackpot ? ', JACKPOT senin' : ''}`);
        if (r.spin.prizes.length) await odulKarti(r.spin.prizes, 0);
        hal = 'bos';
      } else sozYaz();
      not.sil('bekleyen');
    } catch { /* asked again at the next look */ } finally { soruyor = false; }
  }
  setInterval(tazele, 20_000);
  addEventListener('online', tazele);

  // --- What the app says --------------------------------------------------------------------------------------------
  window.recharge_end = () => { sozYaz(); void tazele(); };
  window.application_enter_background = () => { uzakta = true; Ses.sus(true); };
  window.application_enter_foreground = () => { uzakta = false; Ses.sus(false); void tazele(); };

  // --- The opening --------------------------------------------------------------------------------------------------
  $('ses').setAttribute('aria-pressed', h.ses);
  await Promise.all([baglan(), document.fonts.load('700 30px Cinzel', 'ÇEVİRŞ0123'), document.fonts.load('800 20px Jakarta', 'günşÇ'), document.fonts.load('600 14px Jakarta', 'gün')]);
  adet = h.adet;
  // The wheel of last time, unless it is shut and another turns.
  if (!V.arenas[alan].open) alan = h.alan = SIRA.find((t) => V.arenas[t].open) ?? alan;
  // The free turn waits on its own wheel, at one turn; what they chose last is kept for the next time.
  if (V.ucretsiz) { alan = SIRA[0]; adet = 1; }
  masaKur();
  secimYaz();
  oyun.style.setProperty('--tusOran', AY[alan].tus);
  dugmeYaz();
  rafYaz();
  olc();
  await giydir();
  olc();
  fonYaz(fon[alan]);
  bakiyeYaz(bakiye);
  cantaYaz();
  if (V.arenas[alan].open && bedavaMi()) sozYaz(BEDAVA);
  else sozYaz(V.arenas[alan].open ? '' : 'Çark şu an kapalı. Biraz sonra tekrar gel.', true);
  oyun.classList.add('hazir');
  perde('');
  uygulama('closeChangeGameAni');
  requestAnimationFrame(kare);
  if (not.oku('bekleyen')) void tazele();
  // The other wheels' discs are drawn when there is time, so changing doesn't wait.
  (window.requestIdleCallback ?? setTimeout)(async () => { for (const t of SIRA) await diskHazirla(t); });
  let bekleyen = 0;
  addEventListener('resize', () => { clearTimeout(bekleyen); bekleyen = setTimeout(async () => { olc(); await giydir(); olc(); fonYaz(fon[alan]); }, 120); });
  // Only on this computer (docs/RUZGAR.md, trying it): what the page thinks, for the checks.
  if (YEREL) window.__dene = { durum: () => ({ hal, alan, adet, bakiye, gosterilen, fon, aci, hiz, D, W, H, ruzgarGucu }), cevir, tazele };
})();
