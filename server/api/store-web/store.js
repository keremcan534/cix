// SimilarClub Coins Bank: the buttons of the store's pages (web-store-pages.mjs renders them). Plain ES2017 for older
// in-app browsers (WhatsApp, Instagram on old Android): no optional chaining, no ?? and no modules.
(function () {
  'use strict';

  var data = {};
  try {
    data = JSON.parse(document.getElementById('sc-data').textContent);
  } catch (e) {
    data = {};
  }
  var W = data.t || {};
  // The store's root this page was opened under (/store, or /magaza through the website's proxy) and where its calls go.
  var ROOT = typeof data.root === 'string' && /^\/[a-z0-9-]+$/.test(data.root) ? data.root : '/store';
  var API = typeof data.api === 'string' && /^\/[a-z0-9/-]+$/.test(data.api) ? data.api : '/api/store';

  function t(key, vars) {
    var s = W[key] || key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.split('{' + k + '}').join(String(vars[k]));
      });
    }
    return s;
  }

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  /** A store API call as its own page sends it; resolves { status, body } (status 0 when offline). */
  function api(method, path, body) {
    return fetch(path, {
      method: method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(
      function (r) {
        return r
          .json()
          .catch(function () {
            return {};
          })
          .then(function (j) {
            return { status: r.status, body: j || {} };
          });
      },
      function () {
        return { status: 0, body: {} };
      }
    );
  }

  /** The refusal in the page's language: by its code, else the server's own (Turkish) sentence, else a general one. */
  function errorText(res) {
    if (res.status === 0) return t('offline');
    var b = res.body || {};
    if (b.code && W['err.' + b.code]) return W['err.' + b.code];
    if (data.lang === 'tr' && typeof b.error === 'string' && b.error) return b.error;
    return t('generic');
  }

  function show(el, text) {
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
  }

  function busy(btn, on, label) {
    if (!btn) return;
    if (on) {
      if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.innerHTML);
      btn.disabled = true;
      btn.textContent = label || t('working');
    } else {
      btn.disabled = false;
      if (btn.getAttribute('data-label')) btn.innerHTML = btn.getAttribute('data-label');
    }
  }

  function randomKey() {
    var bytes = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    return Array.prototype.map
      .call(bytes, function (b) {
        return ('0' + b.toString(16)).slice(-2);
      })
      .join('');
  }

  function goLogin() {
    location.href = ROOT + '/login?next=' + encodeURIComponent(location.pathname);
  }

  // --- Sign out (any page with the account card) -----------------------------------------------------------
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'logout') {
      busy(el, true);
      api('POST', API + '/logout').then(function () {
        location.href = ROOT;
      });
    } else if (act === 'print') {
      window.print();
    }
  });

  // --- Sign in -------------------------------------------------------------------------------------------
  function initLogin() {
    var box = $('.login');
    if (!box) return;
    var start = $('.login-start', box);
    var verify = $('.login-verify', box);
    var next = box.getAttribute('data-next') || ROOT;
    var challenge = null;
    var lastNo = '';

    function ask(no, btn) {
      var err = $('.form-error', start);
      show(err, '');
      busy(btn, true, t('sending'));
      return api('POST', API + '/login/start', { publicNo: no, lang: data.lang }).then(function (res) {
        busy(btn, false);
        if (res.status !== 200) {
          show(verify.hidden ? err : $('.form-error', verify), errorText(res));
          return;
        }
        challenge = res.body.challenge;
        lastNo = no;
        var acc = res.body.account || {};
        var preview = $('.acct-preview', verify);
        var ava = preview.firstElementChild;
        if (acc.avatarUrl && /^https:\/\//.test(acc.avatarUrl)) {
          var img = document.createElement('img');
          img.className = 'ava';
          img.alt = '';
          img.width = 48;
          img.height = 48;
          img.referrerPolicy = 'no-referrer';
          img.src = acc.avatarUrl;
          preview.replaceChild(img, ava);
        } else {
          ava.textContent = (acc.name || '?').trim().charAt(0);
        }
        $('.acct-name', preview).textContent = acc.name || '';
        $('.acct-id', preview).textContent = 'ID ' + String(acc.publicNo || no).replace(/(\d{4})(?=\d)/g, '$1 ');
        start.hidden = true;
        verify.hidden = false;
        show($('.form-error', verify), '');
        show($('.form-ok', verify), t('codeSent'));
        var code = verify.elements.code;
        code.value = '';
        code.focus();
      });
    }

    start.addEventListener('submit', function (e) {
      e.preventDefault();
      var no = String(start.elements.publicNo.value || '').replace(/[^0-9]/g, '');
      if (!no) {
        show($('.form-error', start), t('needId'));
        start.elements.publicNo.focus();
        return;
      }
      ask(no, $('button[type=submit]', start));
    });

    verify.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('.form-error', verify);
      var code = String(verify.elements.code.value || '').replace(/[^0-9]/g, '');
      show(err, '');
      show($('.form-ok', verify), '');
      if (code.length !== 6) {
        verify.elements.code.focus();
        return;
      }
      var btn = $('button[type=submit]', verify);
      busy(btn, true, t('checking'));
      api('POST', API + '/login/verify', { challenge: challenge, code: code }).then(function (res) {
        if (res.status === 200) {
          location.replace(next);
          return;
        }
        busy(btn, false);
        var text = errorText(res);
        if (res.status === 401 && typeof res.body.triesLeft === 'number') text += ' ' + t('triesLeft', { n: res.body.triesLeft });
        show(err, text);
        verify.elements.code.select();
      });
    });

    verify.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-act');
      if (act === 'other-id') {
        verify.hidden = true;
        start.hidden = false;
        start.elements.publicNo.focus();
      } else if (act === 'resend' && lastNo) {
        ask(lastNo, el);
      }
    });
  }

  // --- Order: what the page showed goes to the server; it decides --------------------------------------------
  function initBuy() {
    var form = $('form.buy');
    if (!form) return;
    var err = $('.form-error', form);
    var btn = $('button[type=submit]', form);
    var d = function (k) {
      return form.getAttribute('data-' + k);
    };
    // One key per thing ordered: a custom amount's coins and price change while the buyer types.
    var storeKey = null;
    var idem = null;
    function keyFor() {
      var k = 'sc-idem:' + d('package') + ':' + d('coins') + ':' + d('price');
      if (k === storeKey) return;
      storeKey = k;
      try {
        idem = sessionStorage.getItem(storeKey);
      } catch (e) {
        idem = null;
      }
    }

    function send(retried) {
      keyFor();
      if (!idem) {
        idem = randomKey();
        try {
          sessionStorage.setItem(storeKey, idem);
        } catch (e) {
          /* private mode: one key per page load is enough */
        }
      }
      var body = {
        package: d('package'),
        priceKurus: Number(d('price')),
        currency: d('currency'),
        coins: Number(d('coins')),
        bonusCoins: Number(d('bonus')),
        idem: idem,
        publicNo: d('no'),
        consent: { terms: form.elements.terms.checked, instant: form.elements.instant.checked, version: d('terms') },
        lang: data.lang,
      };
      return api('POST', API + '/orders', body).then(function (res) {
        if (res.status === 200) {
          var url = res.body.checkoutUrl;
          // The same tap of an order that can't be paid any more (failed, ran out): a new order instead.
          if (!url && res.body.replay && !retried) {
            idem = null;
            try {
              sessionStorage.removeItem(storeKey);
            } catch (e) {
              /* nothing kept */
            }
            return send(true);
          }
          if (url && (/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(url) || url.indexOf(ROOT + '/') === 0)) {
            location.assign(url);
            return;
          }
          if (res.body.order && res.body.order.no) {
            location.assign(ROOT + '/order/' + res.body.order.no);
            return;
          }
          busy(btn, false);
          show(err, t('generic'));
          return;
        }
        busy(btn, false);
        if (res.status === 401) return goLogin();
        show(err, errorText(res));
        var code = res.body && res.body.code;
        // Daha fazla satın al: the new rate goes into the calculator, the buyer checks the new amount and pays again.
        if ((code === 'price_changed' || code === 'custom_unavailable') && d('package') === 'custom' && onCustomChanged) {
          try {
            sessionStorage.removeItem(storeKey);
          } catch (e) {
            /* nothing kept */
          }
          idem = null;
          onCustomChanged(res.body.custom);
          show(err, code === 'price_changed' ? t('moreChanged') : errorText(res));
          return;
        }
        if (code === 'price_changed' || code === 'terms_changed' || code === 'account_changed') {
          try {
            sessionStorage.removeItem(storeKey);
          } catch (e) {
            /* nothing kept */
          }
          var again = document.createElement('button');
          again.type = 'button';
          again.className = 'btn btn-ghost';
          again.textContent = t('seeNewPrice');
          again.addEventListener('click', function () {
            location.reload();
          });
          err.appendChild(document.createElement('br'));
          err.appendChild(again);
        }
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      show(err, '');
      if (form.getAttribute('data-valid') === '0') {
        show(err, customProblem || t('moreNeed'));
        return;
      }
      if (!form.elements.terms.checked || !form.elements.instant.checked) {
        show(err, t('needConsent'));
        (form.elements.terms.checked ? form.elements.instant : form.elements.terms).focus();
        return;
      }
      busy(btn, true, t('preparing'));
      send(false);
    });
  }

  // --- Daha fazla satın al: coins or TL typed, the other worked out with the page's rate --------------------------
  // The same integers as the server (web-store-rules.mjs customQuote): price rounded up, coins for an amount rounded
  // down, gift = percent of the coins (floor) above the threshold. The server prices the order again and refuses any
  // difference, so this only shows the buyer what they will pay.
  var onCustomChanged = null;
  var customProblem = '';

  function groupDigits(n, sep) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  }
  function coinsText(n) {
    return groupDigits(n, data.lang === 'en' ? ',' : '.');
  }
  function moneyText(kurus) {
    var whole = Math.floor(kurus / 100);
    var cents = ('0' + (kurus % 100)).slice(-2);
    if (data.lang === 'en') return '\u20ba' + groupDigits(whole, ',') + '.' + cents;
    return groupDigits(whole, '.') + ',' + cents + ' TL';
  }
  /** TL as typed ("25.300,50", "25300.5", "25 300") in kuruş; NaN when it is not an amount. */
  function kurusOf(text) {
    var s = String(text || '').replace(/\s|TL|\u20ba/gi, '');
    if (!s) return NaN;
    if (data.lang === 'en') s = s.replace(/,/g, '');
    else if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
    var parts = s.split('.');
    return Number(parts[0]) * 100 + (parts[1] ? Number((parts[1] + '0').slice(0, 2)) : 0);
  }

  function initCustom() {
    var c = data.custom;
    if (!c) return;
    var box = $('.more');
    if (box) initCalc(box);
    var quick = $('.more-quick');
    if (quick) initQuick(quick);

    function priceOf(coins) {
      return Math.ceil((coins * c.per1000Kurus) / 1000);
    }
    function quote(coins) {
      return { coins: coins, bonus: coins > c.bonusOverCoins ? Math.floor((coins * c.bonusPercent) / 100) : 0, price: priceOf(coins) };
    }
    /** The problem with `coins` (too few, too many), '' when it can be bought. */
    function problemOf(coins) {
      if (coins < c.minCoins) return t('moreTooFew', { min: coinsText(c.minCoins) });
      if (coins > c.maxCoins) return t('moreTooMany', { max: coinsText(c.maxCoins) });
      return '';
    }
    function digitsOf(input) {
      var d = String(input.value || '').replace(/[^0-9]/g, '').slice(0, 12);
      return d ? Number(d) : 0;
    }
    /** Fills a box's [data-more=…] outputs with a quote, or dashes. */
    function fill(root, q) {
      var out = function (k) {
        return root.querySelector('[data-more=' + k + ']');
      };
      var set = function (k, v) {
        if (out(k)) out(k).textContent = v;
      };
      set('coins', q ? coinsText(q.coins) : '—');
      set('bonus', q && q.bonus ? '+' + coinsText(q.bonus) : '—');
      set('total', q ? coinsText(q.coins + q.bonus) + ' ' + (data.lang === 'en' ? 'coins' : 'jeton') : '—');
      set('price', q ? moneyText(q.price) : '—');
    }

    // The custom page: coins or TL, the other worked out, and the buy form's data-* for initBuy.
    function initCalc(box) {
      var coinsIn = box.querySelector('[name=moreCoins]');
      var tlIn = box.querySelector('[name=moreTl]');
      var note = $('.more-note', box);
      var form = $('form.buy', box);
      var bonusRow = box.querySelector('[data-more-row=bonus]');

      function render(q, problem, typedKurus) {
        customProblem = problem || '';
        fill(box, q);
        if (bonusRow) bonusRow.hidden = !(q && q.bonus);
        var noteText = problem || (q && typedKurus && typedKurus !== q.price ? t('moreRounded', { price: moneyText(q.price) }) : '');
        show(note, noteText);
        if (note) note.className = problem ? 'field-hint more-note form-error' : 'field-hint more-note';
        if (!form) return;
        var ok = !!q && !problem;
        form.setAttribute('data-valid', ok ? '1' : '0');
        form.setAttribute('data-coins', ok ? String(q.coins) : '');
        form.setAttribute('data-bonus', ok ? String(q.bonus) : '0');
        form.setAttribute('data-price', ok ? String(q.price) : '');
        var btn = $('button[type=submit]', form);
        // The button's resting label (busy() keeps a copy) changes with the amount.
        if (btn && !btn.disabled) btn.removeAttribute('data-label');
        var sum = $('.btn-sum', form);
        if (sum) sum.textContent = ok ? moneyText(q.price) : '';
        show($('.form-error', form), '');
      }

      function check(coins, typedKurus) {
        if (!(coins > 0)) return render(null, '', 0);
        var problem = problemOf(coins);
        if (problem) return render(null, problem, 0);
        render(quote(coins), '', typedKurus);
      }

      function fromCoins() {
        var coins = digitsOf(coinsIn);
        tlIn.value = coins > 0 ? moneyText(priceOf(coins)).replace(/\s?TL$/, '').replace('₺', '') : '';
        check(coins, 0);
      }
      coinsIn.addEventListener('input', fromCoins);
      tlIn.addEventListener('input', function () {
        var kurus = kurusOf(tlIn.value);
        if (!(kurus > 0) || kurus > 100000000000) {
          coinsIn.value = '';
          return check(0, 0);
        }
        var coins = Math.floor((kurus * 1000) / c.per1000Kurus);
        coinsIn.value = coins > 0 ? coinsText(coins) : '';
        check(coins, kurus);
      });

      onCustomChanged = function (fresh) {
        if (fresh && typeof fresh.per1000Kurus === 'number') c = fresh;
        else if (!fresh) {
          render(null, '', 0);
          return;
        }
        fromCoins();
      };
      // A count the home page's card sent (?coins=, filled in by the server).
      if (coinsIn.value) fromCoins();
      else render(null, '', 0);
    }

    // The home page's card: a coin count priced as it is typed; its form opens the custom page with the count.
    function initQuick(form) {
      var input = form.querySelector('[name=coins]');
      var note = $('.more-note', form);
      var rest = note ? note.textContent : '';
      function update() {
        var coins = digitsOf(input);
        var problem = coins > 0 ? problemOf(coins) : '';
        fill(form, coins > 0 && !problem ? quote(coins) : null);
        if (note) {
          note.textContent = problem || rest;
          note.className = problem ? 'field-hint more-note form-error' : 'field-hint more-note';
        }
        return { coins: coins, problem: problem };
      }
      input.addEventListener('input', update);
      form.addEventListener('submit', function (e) {
        var s = update();
        if (s.problem) {
          e.preventDefault();
          input.focus();
          return;
        }
        // The plain count in the address: /custom?coins=150000.
        input.value = s.coins > 0 ? String(s.coins) : '';
      });
      update();
    }
  }

  // --- Order page: wait for the provider's answer ------------------------------------------------------------
  function initOrder() {
    var o = data.order;
    if (!o || (o.status !== 'pending' && o.status !== 'created')) return;
    var delay = 2500;
    var started = Date.now();
    function poll() {
      if (Date.now() - started > 10 * 60 * 1000) return;
      api('GET', API + '/order?no=' + encodeURIComponent(o.no)).then(function (res) {
        if (res.status === 200 && res.body.order && res.body.order.status !== o.status) {
          location.reload();
          return;
        }
        if (res.status === 401) return goLogin();
        delay = Math.min(delay * 1.4, 10000);
        setTimeout(poll, delay);
      });
    }
    setTimeout(poll, delay);
  }

  // --- Test payment page (test servers only) -----------------------------------------------------------------
  function initMock() {
    var box = $('.mock');
    if (!box) return;
    var err = $('.form-error', box);
    box.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-outcome]') : null;
      if (!el) return;
      var get = function (name) {
        var f = box.querySelector('[name=' + name + ']');
        return f ? f : null;
      };
      var body = { id: box.getAttribute('data-id'), outcome: el.getAttribute('data-outcome') };
      if (get('webhook')) body.webhook = get('webhook').value;
      if (get('copies')) body.copies = Number(get('copies').value);
      if (get('country')) body.cardCountry = get('country').value;
      if (get('short') && get('short').checked && body.outcome === 'paid') body.amountKurus = Math.max(1, Number(data.priceKurus) - 100);
      Array.prototype.forEach.call(box.querySelectorAll('[data-outcome]'), function (b) {
        b.disabled = true;
      });
      api('POST', API + '/mock/settle', body).then(function (res) {
        if (res.status === 200) {
          location.assign(box.getAttribute('data-return'));
          return;
        }
        Array.prototype.forEach.call(box.querySelectorAll('[data-outcome]'), function (b) {
          b.disabled = false;
        });
        show(err, errorText(res));
      });
    });
  }

  initLogin();
  initCustom();
  initBuy();
  initOrder();
  initMock();
})();
