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
    var storeKey = 'sc-idem:' + d('package') + ':' + d('price');
    var idem = null;
    try {
      idem = sessionStorage.getItem(storeKey);
    } catch (e) {
      idem = null;
    }

    function send(retried) {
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
      if (!form.elements.terms.checked || !form.elements.instant.checked) {
        show(err, t('needConsent'));
        (form.elements.terms.checked ? form.elements.instant : form.elements.terms).focus();
        return;
      }
      busy(btn, true, t('preparing'));
      send(false);
    });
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
  initBuy();
  initOrder();
  initMock();
})();
