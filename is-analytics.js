/* IslamicStudies usage analytics.
   Asks the learner's first name once per device (kept in localStorage), then records
   for each page: name, level, page, time actually spent on it (only while the page is
   on screen), device type, and rough location from the device's time zone.
   No IP address, no cookies, no third-party trackers. Data goes to the site's own
   endpoint below; if ENDPOINT is empty nothing is sent. */
(function () {
  'use strict';
  var ENDPOINT = 'https://hei5yvujzgpen23nxvfrmq7tam0ueixw.lambda-url.us-east-1.on.aws/';
  var LS_NAME = 'is.learner', LS_DEV = 'is.device';
  var IDLE_LIMIT = 10 * 60;   // stop counting after 10 min with no touch/scroll/key
  var BEAT = 30;              // send progress every 30 s

  function ls(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function rid() {
    var a = new Uint8Array(9); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  var device = ls(LS_DEV) || (function () { var d = rid(); ls(LS_DEV, d); return d; })();

  function deviceType() {
    var ua = navigator.userAgent || '';
    if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Tablet';
    if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return 'Tablet';
    if (/Mobi|iPhone|Android/i.test(ua)) return 'Phone';
    return 'Computer';
  }
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }

  function pageInfo() {
    var p = location.pathname, h = (location.hash || '').replace('#', '');
    var m = p.match(/\/(l\d)\//i), level = m ? m[1].toUpperCase() : '';
    var kind = /\/surah\//.test(p) ? 'Surah' : /chapter\d+/.test(p) ? 'Chapter' : 'Home';
    var page = p.replace(/^.*\/islamic-studies\//, '').replace(/\.html$/, '') || 'home';
    if (kind === 'Home') {
      page = 'home' + (h ? '#' + h : '');
      var hm = h.match(/^(l\d)/i); if (hm) level = hm[1].toUpperCase();
    }
    return { page: page, level: level || '-', kind: kind, title: (document.title || '').slice(0, 80) };
  }

  var visit = null;
  function startVisit() {
    var i = pageInfo();
    visit = { id: rid(), info: i, secs: 0, idle: 0, sent: -1 };
    send(false);
  }
  function send(final) {
    var name = ls(LS_NAME);
    if (!ENDPOINT || !visit || !name) return;
    if (visit.secs === visit.sent) return;
    visit.sent = visit.secs;
    var body = JSON.stringify({
      a: 'hit', v: visit.id, d: device, n: name, p: visit.info.page, lv: visit.info.level,
      k: visit.info.kind, ti: visit.info.title, s: visit.secs, tz: tz(),
      lang: (navigator.language || '').slice(0, 12), dev: deviceType(),
      sw: screen.width + 'x' + screen.height
    });
    try {
      if (final && navigator.sendBeacon) { navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' })); return; }
      fetch(ENDPOINT, { method: 'POST', body: body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {});
    } catch (e) {}
  }

  setInterval(function () {
    if (!visit || document.visibilityState !== 'visible' || !ls(LS_NAME)) return;
    if (visit.idle >= IDLE_LIMIT) return;
    visit.secs++; visit.idle++;
    if (visit.secs % BEAT === 0) send(false);
  }, 1000);
  ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'].forEach(function (e) {
    addEventListener(e, function () { if (visit) visit.idle = 0; }, { passive: true, capture: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') send(true); else if (visit) visit.idle = 0;
  });
  addEventListener('pagehide', function () { send(true); });
  addEventListener('hashchange', function () {
    if (pageInfo().page === (visit && visit.info.page)) return;
    send(true); startVisit();
  });

  /* ---------- name prompt ---------- */
  var css = '.isa-back{position:fixed;inset:0;z-index:2147483000;background:rgba(14,40,44,.72);display:grid;place-items:center;padding:16px;font-family:"Baloo 2",system-ui,sans-serif}' +
    '.isa-box{background:#fff8ec;color:#1f2a2c;border-radius:24px;padding:26px 24px 22px;width:min(420px,100%);text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35)}' +
    '.isa-box h2{margin:0 0 4px;font-size:28px;line-height:1.2;color:#0e5a63}.isa-box p{margin:0 0 16px;font-size:18px;color:#5b6b6d}' +
    '.isa-box input{width:100%;box-sizing:border-box;font:inherit;font-size:24px;padding:12px 16px;border:3px solid #eadfc9;border-radius:16px;text-align:center;outline:none;background:#fff;color:#1f2a2c}' +
    '.isa-box input:focus{border-color:#2b8f8a}.isa-box button{margin-top:14px;width:100%;font:inherit;font-size:22px;font-weight:700;padding:12px;border:0;border-radius:16px;background:#f6b93b;color:#1f2a2c;cursor:pointer}' +
    '.isa-box button:disabled{opacity:.5;cursor:default}.isa-moon{font-size:44px;line-height:1}' +
    '.isa-chip{position:fixed;top:10px;right:10px;z-index:2147482000;font:600 15px/1 "Baloo 2",system-ui,sans-serif;background:rgba(255,248,236,.92);color:#0e5a63;border:2px solid #eadfc9;border-radius:999px;padding:7px 12px;cursor:pointer}';

  function addCss() { var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }

  function askName(cb) {
    var back = document.createElement('div'); back.className = 'isa-back';
    back.innerHTML = '<form class="isa-box" autocomplete="off"><div class="isa-moon" aria-hidden="true">\u{1F319}</div>' +
      '<h2>Assalamu alaikum!</h2><p>What is your name?</p>' +
      '<input name="n" maxlength="30" placeholder="Your first name" aria-label="Your first name" required>' +
      '<button type="submit" disabled>Let’s start</button></form>';
    var f = back.querySelector('form'), inp = f.n, btn = f.querySelector('button');
    inp.addEventListener('input', function () { btn.disabled = !inp.value.trim(); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = inp.value.replace(/\s+/g, ' ').trim().slice(0, 30);
      if (!v) return;
      ls(LS_NAME, v); back.remove(); cb && cb(v);
    });
    document.body.appendChild(back);
    setTimeout(function () { inp.focus(); }, 50);
  }

  function chip() {
    if (pageInfo().kind !== 'Home') return;
    var c = document.getElementById('isa-chip') || document.createElement('button');
    c.id = 'isa-chip'; c.className = 'isa-chip'; c.type = 'button';
    c.textContent = '\u{1F44B} ' + ls(LS_NAME) + ' · change';
    c.title = 'Not you? Change the name';
    c.onclick = function () {
      send(true);
      askName(function () { chip(); startVisit(); });
    };
    document.body.appendChild(c);
  }

  function init() {
    addCss();
    if (ls(LS_NAME)) { chip(); startVisit(); }
    else askName(function () { chip(); startVisit(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
