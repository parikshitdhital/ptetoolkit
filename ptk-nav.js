/* Shared by every page except the Teacher Panel:
   1) login guard: a logged-out visitor is sent to the main login page, then returned to the page they wanted
   2) the top bar with the menu button, and the slide-out menu */
(function () {
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var root = document.documentElement;
  var page = location.pathname.split('/').pop() || 'index.html';
  var isHome = page === 'index.html';
  // tools that "Continue where you left off" can return to
  var TOOLS = { 'practice.html': 'Full essay practice', 'segments.html': 'Essay segment practice', 'summarize-text.html': 'Summarize Written Text', 'describe-image.html': 'Describe Image', 'collocations.html': 'Collocations', 'drills.html?topic=sva': 'Subject–Verb Agreement', 'drills.html?topic=pos': 'Parts of Speech' };
  var leaving = false;
  function show() { if (!leaving) root.style.visibility = ''; }
  function forget() { store.del('ptk_token'); store.del('ptk_name'); store.del('ptk_role'); try { sessionStorage.removeItem('ptk_in'); } catch (e) {} }
  function clearServerSession() {
    try {
      return fetch('/api/logout', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(function () {});
    } catch (e) { return Promise.resolve(); }
  }
  function toLogin() {
    leaving = true; root.style.visibility = 'hidden';
    clearServerSession();
    location.replace('index.html?next=' + encodeURIComponent(page + location.search + location.hash));
  }
  function logout() {
    forget(); store.del('ptk_last'); leaving = true;
    var done = false, go = function () { if (done) return; done = true; location.href = 'index.html'; };
    clearServerSession().then(go, go);
    setTimeout(go, 1500);
  }

  /* ── the guard (runs before the page is drawn, so nothing flashes) ── */
  if (!isHome) {
    var token = store.get('ptk_token');
    if (!token) { toLogin(); return; }
    root.style.visibility = 'hidden';
    var safety = setTimeout(show, 4000);   // never keep a student on a blank page if the server is slow
    window.fetch('/api/login', { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      clearTimeout(safety);
      if (r.status === 401) { forget(); toLogin(); return; }
      show();
    }).catch(function () { clearTimeout(safety); show(); });
    var here = TOOLS[page + location.search] ? page + location.search : page;
    if (TOOLS[here]) store.set('ptk_last', here);
    window.addEventListener('pageshow', function (e) { if (e.persisted && !store.get('ptk_token')) toLogin(); });   // "Back" after logging out

    // login expiring in the middle of a session
    var realFetch = window.fetch;
    window.fetch = function (url, opts) {
      var h = opts && opts.headers, isApi = String(url).indexOf('/api/') !== -1 && !!(h && h.Authorization);
      // always send the newest saved login (the student may have just logged in again in another tab)
      if (isApi && store.get('ptk_token')) opts = Object.assign({}, opts, { headers: Object.assign({}, h, { Authorization: 'Bearer ' + store.get('ptk_token') }) });
      return realFetch.call(window, url, opts).then(function (r) {
        if (r.status !== 401 || !isApi) return r;
        var typed = [].some.call(document.querySelectorAll('textarea, .fld input'), function (t) { return t.value.trim(); });
        if (!typed) { forget(); toLogin(); return r; }
        // never throw away what a student has typed: keep the page as it is and show how to log in again
        expiredNotice();
        return new Response(JSON.stringify({ error: 'Your login has expired. Log in again using the link at the bottom, then press the button again.' }), { status: 440, headers: { 'Content-Type': 'application/json' } });
      });
    };
  }
  function expiredNotice() {
    if (document.getElementById('ptk-expired')) return;
    var d = document.createElement('div'); d.id = 'ptk-expired';
    d.innerHTML = 'Your login has expired. Your text is still here: <a href="index.html" target="_blank" rel="noopener">log in in a new tab</a>, then come back and press the button again.';
    document.body.appendChild(d);
  }

  /* ── styles ── */
  var css = '.ptk-banner-spacer{display:block!important;height:58px}' +
    '.ptk-banner{position:fixed;top:0;left:0;right:0;height:58px;z-index:2147483000;display:flex!important;align-items:center;gap:8px;padding:0 12px;background:#fff;border-bottom:3px solid #0f5a96;box-shadow:0 2px 8px rgba(0,0,0,.08);transform:none!important}' +
    '.ptk-banner a{display:inline-flex;align-items:center}.ptk-banner img{height:46px;width:auto;display:block}.ptk-nobanner .ptk-banner img{display:none}' +
    '#ptk-menu-btn{width:42px;height:42px;flex:none;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:5px;background:none;border:0;border-radius:8px;cursor:pointer;padding:0}' +
    '#ptk-menu-btn:hover{background:#eef2ff}#ptk-menu-btn span{display:block;width:22px;height:2.5px;border-radius:2px;background:#1e2a78}' +
    '#ptk-drawer-layer{position:fixed;inset:0;z-index:2147483600;pointer-events:none;visibility:hidden;transition:visibility 0s linear .3s}' +
    '#ptk-drawer-layer.open{pointer-events:auto;visibility:visible;transition:none}' +
    '#ptk-drawer-back{position:absolute;inset:0;background:rgba(15,23,42,.45);opacity:0;transition:opacity .3s}#ptk-drawer-layer.open #ptk-drawer-back{opacity:1}' +
    '#ptk-drawer{position:absolute;top:0;bottom:0;left:0;width:min(290px,82vw);background:#fff;box-shadow:6px 0 24px rgba(0,0,0,.2);transform:translateX(-102%);transition:transform .3s ease;display:flex;flex-direction:column;overflow-y:auto;font-family:system-ui,-apple-system,sans-serif}' +
    '#ptk-drawer-layer.open #ptk-drawer{transform:translateX(0)}' +
    '#ptk-drawer .dh{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:16px 18px;background:#1e2a78;color:#fff;font-weight:700}' +
    '#ptk-drawer .dh button{background:none;border:0;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:0 4px}' +
    '#ptk-drawer .sec{padding:16px 18px 4px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8}' +
    '#ptk-drawer a,#ptk-drawer .lo{display:block;width:100%;box-sizing:border-box;text-align:left;padding:13px 18px;font:500 15px system-ui,-apple-system,sans-serif;color:#1f2937;text-decoration:none;background:none;border:0;border-left:4px solid transparent;cursor:pointer}' +
    '#ptk-drawer a:hover,#ptk-drawer .lo:hover{background:#f1f5f9}#ptk-drawer a.on{background:#eef2ff;border-left-color:#1e2a78;color:#1e2a78;font-weight:700}' +
    '#ptk-drawer .lo{margin-top:12px;border-top:1px solid #e5e7eb;color:#b91c1c}' +
    '#ptk-expired{position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483640;background:#fef3c7;color:#78350f;border:1px solid #f59e0b;border-radius:10px;padding:12px 16px;font:14px system-ui,sans-serif;text-align:center}' +
    '#rhs{top:58px!important}';   /* Describe Image keeps its builder pinned below the bar */
  var st = document.createElement('style'); st.textContent = css; (document.head || root).appendChild(st);

  /* ── top bar + slide-out menu ── */
  var mounted = false;
  function setOpen(open) {
    var l = document.getElementById('ptk-drawer-layer'); if (!l) return;
    l.classList.toggle('open', open);
    var b = document.getElementById('ptk-menu-btn'); if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function mount() {
    if (mounted || !document.body) return; mounted = true;
    var banner = document.querySelector('.ptk-banner');
    if (!banner) {
      var sp = document.createElement('div'); sp.className = 'ptk-banner-spacer';
      banner = document.createElement('div'); banner.className = 'ptk-banner';
      banner.innerHTML = '<a href="index.html" aria-label="Home"><img src="logo.jpg" alt="PTE Nepal" onerror="this.style.display=\'none\'"></a>';
      document.body.insertBefore(banner, document.body.firstChild); document.body.insertBefore(sp, banner);
    }
    var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'ptk-menu-btn';
    btn.setAttribute('aria-label', 'Open menu'); btn.setAttribute('aria-expanded', 'false'); btn.innerHTML = '<span></span><span></span><span></span>';
    banner.insertBefore(btn, banner.firstChild);
    var role = store.get('ptk_role'), staff = role === 'owner' || role === 'teacher';
    var home = staff ? 'index.html?home=1' : 'index.html';
    var logo = banner.querySelector('a'); if (logo) logo.setAttribute('href', home);
    var on = function (p) { return (page === p || page + location.search === p) ? ' class="on" aria-current="page"' : ''; };
    var layer = document.createElement('div'); layer.id = 'ptk-drawer-layer';
    layer.innerHTML = '<div id="ptk-drawer-back"></div><nav id="ptk-drawer" aria-label="Main menu"><div class="dh"><span id="ptk-drawer-name">Menu</span><button type="button" id="ptk-drawer-x" aria-label="Close menu">&times;</button></div>' +
      '<a href="' + home + '"' + on('index.html') + '>Home</a>' +
      (staff ? '<a href="teacher.html">Teacher Panel</a>' : '') +
      '<div class="sec">Guides</div><a href="essay-guide.html"' + on('essay-guide.html') + '>Essay Writing Guide</a>' +
      '<a href="guide.html?topic=sva"' + on('guide.html?topic=sva') + '>Subject–Verb Agreement Guide</a>' +
      '<a href="guide.html?topic=pos"' + on('guide.html?topic=pos') + '>Parts of Speech Guide</a>' +
      '<div class="sec">My account</div><a href="history.html"' + on('history.html') + '>My History</a>' +
      '<button type="button" class="lo" id="ptk-nav-logout">Log out</button></nav>';
    document.body.appendChild(layer);
    var name = store.get('ptk_name'); if (name) document.getElementById('ptk-drawer-name').textContent = name;
    btn.onclick = function () { setOpen(true); };
    document.getElementById('ptk-drawer-back').onclick = document.getElementById('ptk-drawer-x').onclick = function () { setOpen(false); };
    layer.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { setOpen(false); }); });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  // every "Log out" on the site goes to the main login page
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('#ptk-nav-logout, #ptk-logout, #logout, #home-out') : null;
    if (t) { e.preventDefault(); e.stopPropagation(); logout(); }
  }, true);

  window.PTKNav = { mount: mount, logout: logout, tools: TOOLS };
  if (!isHome) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount(); }
})();
