// Drawings of Rüzgâr Gülü's page: metal letters, a wheel's disc (slices, numbers, the prizes' pictures), its motion blur.
(function () {
  /** The wheels as the server told them (oyun.js fills it): arena → { price, open, slices (coins), odul: { slice: prize } }. */
  const V = (window.Veri = { jackpot: -1, arenas: {} });
  const YOGUN = Math.min(window.devicePixelRatio || 1, 2.5);
  const fmt = (n) => Math.round(n).toLocaleString('tr-TR');

  // --- Pictures
  const resimler = {};
  const yukle = (ad) => (resimler[ad] ??= new Promise((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    im.src = `img/${ad}.webp`;
  }));

  // --- Metal letters
  const MADEN = {
    altin: { dolgu: [[0, '#fffbe6'], [0.34, '#fbdc8a'], [0.5, '#d8962f'], [0.53, '#fff1bd'], [0.78, '#e3a945'], [1, '#8f5a16']], cizgi: '#3a1e04', dip: '#5c340a' },
    sampanya: { dolgu: [[0, '#ffffff'], [0.34, '#f6e8c6'], [0.5, '#c4a267'], [0.53, '#fffaeb'], [0.78, '#dcc28d'], [1, '#86703f']], cizgi: '#06283f', dip: '#0a3a55' },
    mercan: { dolgu: [[0, '#fff3ec'], [0.36, '#ffb8a4'], [0.52, '#e8604f'], [0.55, '#ffd6c8'], [1, '#a62f24']], cizgi: '#4a0c08', dip: '#6d1610' },
  };
  const olcu = document.createElement('canvas').getContext('2d');
  /** Writes `yazi` on a canvas in metal letters; digits are all as wide, so a counter doesn't shake. */
  function maden(cv, yazi, boy, renk = 'altin', enCok = 0) {
    const m = MADEN[renk];
    const font = (b) => `700 ${b}px Cinzel, serif`;
    const genis = (b) => {
      olcu.font = font(b);
      const hane = Math.max(...'0123456789'.split('').map((c) => olcu.measureText(c).width));
      const g = [...yazi].map((c) => (/\d/.test(c) ? hane : olcu.measureText(c).width + b * 0.03));
      return { g, t: g.reduce((a, b2) => a + b2, 0) };
    };
    let o = genis(boy);
    if (enCok && o.t + boy * 0.4 > enCok) { boy = Math.floor((boy * enCok) / (o.t + boy * 0.4)); o = genis(boy); }
    const pay = boy * 0.2;
    const w = Math.ceil(o.t + pay * 2);
    const h = Math.ceil(boy * 1.32);
    const pw = Math.round(w * YOGUN);
    const ph = Math.round(h * YOGUN);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; cv.style.width = `${w}px`; cv.style.height = `${h}px`; }
    const c = cv.getContext('2d');
    c.setTransform(YOGUN, 0, 0, YOGUN, 0, 0);
    c.clearRect(0, 0, w, h);
    c.font = font(boy);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.lineJoin = 'round';
    const y = boy * 0.98;
    const her = (is) => { let x = pay; [...yazi].forEach((k, i) => { is(k, x + o.g[i] / 2); x += o.g[i]; }); };
    const dip = Math.max(1, boy * 0.055);
    c.lineWidth = boy * 0.1;
    c.strokeStyle = m.cizgi;
    her((k, x) => { c.strokeText(k, x, y + dip); c.strokeText(k, x, y); });
    c.fillStyle = m.dip;
    for (let i = dip; i > 0; i -= 0.7) her((k, x) => c.fillText(k, x, y + i));
    const g = c.createLinearGradient(0, y - boy * 0.74, 0, y + boy * 0.02);
    m.dolgu.forEach(([d, r]) => g.addColorStop(d, r));
    c.fillStyle = g;
    her((k, x) => c.fillText(k, x, y));
    c.lineWidth = Math.max(0.5, boy * 0.016);
    c.strokeStyle = 'rgba(255,255,255,.55)';
    her((k, x) => c.strokeText(k, x, y - 0.4));
    return { w, h };
  }

  // --- The disc
  const RENK = {
    kiyi: { A: ['#2a4fae', '#0b1a4c'], B: ['#17a5a2', '#064a53'], P: ['#ffefc2', '#cf9434'], doku: 'overlay' },
    acik: { A: ['#0d5b98', '#041d3b'], B: ['#23b6c9', '#075268'], P: ['#fbf3da', '#bda269'], doku: 'overlay' },
    okyanus: { A: ['#ffffff', '#cfd4e4'], B: ['#3167d6', '#10286b'], P: ['#ffe48f', '#c3821e'], doku: 'multiply' },
  };
  const JACK = ['#f0503f', '#7d0d17'];
  const PI = Math.PI;
  const ACI = PI / 6;

  /** A slice's words: dark gold on a light ground, bright gold on a dark one. */
  function yaziBas(c, yazi, y, boy, acik, enCok, font = 'Cinzel') {
    c.font = `${font === 'Cinzel' ? 700 : 800} ${boy}px ${font}`;
    const w = c.measureText(yazi).width;
    if (w > enCok) { boy *= enCok / w; c.font = `${font === 'Cinzel' ? 700 : 800} ${boy}px ${font}`; }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const g = c.createLinearGradient(0, y - boy * 0.42, 0, y + boy * 0.42);
    if (acik) {
      c.fillStyle = 'rgba(255,255,255,.75)';
      c.fillText(yazi, 0, y + boy * 0.05);
      g.addColorStop(0, '#8a4f0c'); g.addColorStop(0.5, '#4d2a04'); g.addColorStop(1, '#7a4710');
    } else {
      c.lineWidth = boy * 0.2;
      c.strokeStyle = 'rgba(3,8,34,.78)';
      c.strokeText(yazi, 0, y + boy * 0.04);
      g.addColorStop(0, '#fffdf0'); g.addColorStop(0.46, '#ffe08e'); g.addColorStop(0.54, '#e8a840'); g.addColorStop(1, '#ffdf94');
    }
    c.fillStyle = g;
    c.fillText(yazi, 0, y);
    return boy;
  }

  /** `alan`'s disc on a canvas `px` pixels wide. ic: the radius inside the frame (of half the canvas). */
  async function disk(alan, px, ic) {
    const R0 = RENK[alan];
    const no = window.AYAR[alan].no;
    const [kabart, doku, kirmizi, jeton, sandik] = await Promise.all([yukle(`kabart-${no}`), yukle(`doku-${no}`), yukle('kabart-kirmizi'), yukle('jeton'), yukle('sandik-kapali')]);
    const { price, slices, odul: oduller } = V.arenas[alan];
    const esya = {};
    for (const o of Object.values(oduller)) esya[o.key] = await yukle(`esya/${o.key}`);
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    const c = cv.getContext('2d');
    const r1 = (px / 2) * ic * 1.012;
    c.translate(px / 2, px / 2);
    const dilim = () => { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r1, -PI / 2 - ACI / 2, -PI / 2 + ACI / 2); c.closePath(); };
    for (let i = 0; i < 12; i++) {
      const jack = i === V.jackpot;
      const odul = oduller[i];
      const pahali = slices[i] >= price * 25;
      const tek = i % 2 === 1;
      const renk = jack ? JACK : pahali ? R0.P : tek || odul ? R0.B : R0.A;
      const acikZemin = pahali || (renk === R0.A && alan === 'okyanus');
      c.save();
      c.rotate(i * ACI);
      dilim();
      c.save();
      c.clip();
      const g = c.createRadialGradient(0, -r1 * 0.62, r1 * 0.05, 0, -r1 * 0.55, r1 * 0.62);
      g.addColorStop(0, renk[0]);
      g.addColorStop(1, renk[1]);
      c.fillStyle = g;
      c.fillRect(-r1, -r1, r1 * 2, r1 * 2);
      const mermer = acikZemin && alan === 'okyanus' && !pahali;
      const im = jack ? kirmizi : mermer ? doku : kabart;
      if (im) {
        c.globalCompositeOperation = mermer ? 'multiply' : 'overlay';
        c.globalAlpha = mermer ? 0.95 : jack ? 0.4 : 0.8;
        c.drawImage(im, -r1 * 0.55 + (i % 3) * r1 * 0.09, -r1 * 1.04, r1 * 1.1, r1 * 1.1);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
      // Its face: the light comes from the left, the right edge is in shade.
      const yuz = c.createLinearGradient(-r1 * 0.26, 0, r1 * 0.26, 0);
      yuz.addColorStop(0, 'rgba(255,255,255,.2)');
      yuz.addColorStop(0.28, 'rgba(255,255,255,0)');
      yuz.addColorStop(0.72, 'rgba(0,4,30,0)');
      yuz.addColorStop(1, 'rgba(0,4,30,.32)');
      c.fillStyle = yuz;
      c.fillRect(-r1, -r1, r1 * 2, r1);
      if (odul || jack) { // a prize and the chest stand in their own light
        const s = c.createRadialGradient(0, -r1 * 0.64, 0, 0, -r1 * 0.64, r1 * 0.3);
        s.addColorStop(0, jack ? 'rgba(255,214,110,.5)' : 'rgba(226,250,255,.5)');
        s.addColorStop(1, 'rgba(226,250,255,0)');
        c.fillStyle = s;
        c.fillRect(-r1, -r1, r1 * 2, r1);
      }
      c.restore();
      // What is on it.
      const en = r1 * 0.42;
      const koy = (im2, x, y, b) => { if (im2) { const o = Math.min(b / im2.width, b / im2.height); c.drawImage(im2, x - (im2.width * o) / 2, y - (im2.height * o) / 2, im2.width * o, im2.height * o); } };
      if (jack) {
        c.save(); c.shadowColor = 'rgba(40,4,2,.7)'; c.shadowBlur = r1 * 0.03; c.shadowOffsetY = r1 * 0.015;
        koy(sandik, 0, -r1 * 0.615, r1 * 0.27);
        c.restore();
        yaziBas(c, 'JACKPOT', -r1 * 0.84, r1 * 0.105, false, en * 0.94);
      } else if (odul) {
        c.save(); c.shadowColor = 'rgba(2,8,34,.65)'; c.shadowBlur = r1 * 0.03; c.shadowOffsetY = r1 * 0.015;
        koy(esya[odul.key], 0, -r1 * 0.61, r1 * (odul.kind === 'frame' ? 0.29 : 0.31));
        c.restore();
        yaziBas(c, odul.days ? `${odul.days} gün` : 'Hediye', -r1 * 0.85, r1 * 0.082, false, en * 0.95, 'Jakarta');
      } else if (slices[i]) {
        const n = slices[i];
        yaziBas(c, fmt(n), -r1 * 0.82, r1 * (pahali ? 0.135 : 0.125), acikZemin, en * 0.86);
        const adet = pahali ? 3 : tek ? 2 : 1; // more coins for more
        c.save(); c.shadowColor = 'rgba(2,8,34,.5)'; c.shadowBlur = r1 * 0.02; c.shadowOffsetY = r1 * 0.01;
        const y = -r1 * 0.64;
        const b = r1 * (pahali ? 0.125 : 0.115);
        if (adet === 3) koy(jeton, 0, y - b * 0.42, b);
        if (adet >= 2) { koy(jeton, -b * 0.42, y + (adet === 3 ? b * 0.25 : 0), b); koy(jeton, b * 0.42, y + (adet === 3 ? b * 0.3 : b * 0.08), b); } else koy(jeton, 0, y, b);
        c.restore();
      }
      c.restore();
    }
    // The golden dividers and the pegs.
    const cizgi = (r, w, renk) => { c.lineWidth = w; c.strokeStyle = renk; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -r); c.stroke(); };
    const s = alan === 'acik' ? ['#fffdf2', '#d8c08a', '#7c6636'] : ['#fff3c4', '#dda03c', '#7a4a10'];
    for (let i = 0; i < 12; i++) {
      c.save();
      c.rotate(i * ACI + ACI / 2);
      cizgi(r1, px * 0.0125, 'rgba(2,8,34,.55)');
      cizgi(r1, px * 0.0085, s[2]);
      cizgi(r1, px * 0.0058, s[1]);
      c.translate(-px * 0.0012, 0);
      cizgi(r1, px * 0.0018, s[0]);
      c.restore();
    }
    for (let i = 0; i < 12; i++) {
      const a = i * ACI + ACI / 2 - PI / 2;
      const x = Math.cos(a) * r1 * 0.955;
      const y = Math.sin(a) * r1 * 0.955;
      const b = px * 0.0145;
      c.fillStyle = 'rgba(2,8,34,.55)';
      c.beginPath(); c.arc(x, y + b * 0.35, b * 1.15, 0, 7); c.fill();
      const g = c.createRadialGradient(x - b * 0.35, y - b * 0.4, b * 0.1, x, y, b);
      g.addColorStop(0, '#fffdf0'); g.addColorStop(0.35, s[0]); g.addColorStop(0.7, s[1]); g.addColorStop(1, s[2]);
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, b, 0, 7); c.fill();
    }
    return cv;
  }

  /** How it looks while it turns: the disc laid on itself at small angles. */
  function bulanik(cv, yay = 13, kat = 18) {
    const px = Math.round(cv.width / 2);
    const b = document.createElement('canvas');
    b.width = b.height = px;
    const c = b.getContext('2d');
    for (let i = 0; i < kat; i++) {
      c.setTransform(1, 0, 0, 1, px / 2, px / 2);
      c.rotate((((i / (kat - 1)) - 0.5) * yay * PI) / 180);
      c.globalAlpha = 1 / (i + 1);
      c.drawImage(cv, -px / 2, -px / 2, px, px);
    }
    return b;
  }

  window.Cizim = { YOGUN, fmt, yukle, maden, disk, bulanik };
})();
