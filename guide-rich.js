/* Study guides: safe display of edited guides, and the owner's editor (Teacher Panel → Guides). */
(function () {
  var TAGS = 'H1 H2 H3 H4 P BR B STRONG I EM U S STRIKE UL OL LI DETAILS SUMMARY SPAN DIV TABLE THEAD TBODY TR TH TD BLOCKQUOTE HR A IMG FONT SMALL SUP SUB MARK'.split(' ');
  var DROP = 'SCRIPT STYLE IFRAME OBJECT EMBED FORM INPUT BUTTON TEXTAREA SELECT LINK META SVG MATH TEMPLATE NOSCRIPT TITLE'.split(' ');
  function clean(html) {   // only formatting survives: no scripts, no event handlers
    var doc = new DOMParser().parseFromString('<body>' + String(html || ''), 'text/html');
    (function walk(node) {
      Array.from(node.childNodes).forEach(function (n) {
        if (n.nodeType === 8) return n.remove();
        if (n.nodeType !== 1) return;
        var tag = n.tagName.toUpperCase();
        if (DROP.indexOf(tag) >= 0) return n.remove();
        walk(n);
        if (TAGS.indexOf(tag) < 0) { while (n.firstChild) node.insertBefore(n.firstChild, n); return n.remove(); }
        Array.from(n.attributes).forEach(function (a) {
          var k = a.name.toLowerCase(), v = a.value, keep = k === 'class' || k === 'colspan' || k === 'rowspan' || k === 'alt' || (k === 'color' && tag === 'FONT');
          if (k === 'style') { v = v.split(';').filter(function (d) { return d.trim() && !/url\s*\(|expression|javascript:|@import|position\s*:|\\/i.test(d); }).join(';'); if (v) n.setAttribute('style', v); keep = !!v; }
          if (k === 'href' && tag === 'A') keep = /^(https?:\/\/|mailto:|#|[a-z0-9_\-]+\.html([?#].*)?$)/i.test(v.trim());
          if (k === 'src' && tag === 'IMG') keep = /^[a-z0-9_\-]+\.(jpg|jpeg|png|gif|webp)$/i.test(v.trim());
          if (!keep) n.removeAttribute(a.name);
        });
        if (tag === 'IMG' && !n.getAttribute('src')) n.remove();
      });
    })(doc.body);
    return doc.body.innerHTML;
  }
  var isHtml = function (t) { return /^\s*</.test(String(t || '')); };
  function toHtml(t) { return isHtml(t) ? clean(t) : (window.PTKDrill ? PTKDrill.guideHtml(t) : ''); }
  var css = 'details.gsec{border:1px solid #dbe1ee;border-radius:10px;margin:12px 0;background:#fff}' +
    'details.gsec>summary{cursor:pointer;padding:12px 16px;font-weight:700;color:#1e2a78;background:#f1f4fb;border-radius:10px}' +
    'details.gsec[open]>summary{border-radius:10px 10px 0 0}details.gsec>.gbody{padding:8px 16px 12px}' +
    '.ge-bar{position:sticky;top:0;z-index:5;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px 10px 0 0;padding:6px;display:flex;flex-wrap:wrap;gap:4px}' +
    '.ge-bar button{margin:0!important;background:#fff;color:#111;border:1px solid #cbd5e1;border-radius:6px;padding:7px 10px;font-size:13px;cursor:pointer;min-width:34px}' +
    '.ge-bar button:hover{background:#e0e7ff}.ge-bar .sw{width:30px;min-width:30px;font-weight:700}.ge-bar .gap{width:8px}' +
    '.ge-area{border:1px solid #cbd5e1;border-top:0;border-radius:0 0 10px 10px;background:#fff;padding:14px;max-height:65vh;overflow:auto;font-size:15px;line-height:1.6;outline:none}';
  css += '.fmt-bar{position:fixed;left:0;right:0;z-index:2147483640;background:#f8fafc;border-top:1px solid #cbd5e1;padding:4px;font-family:system-ui,sans-serif}' +
    '.fmt-bar>div{display:flex;justify-content:center;gap:4px;padding:2px}' +
    '.fmt-bar button{flex:1;max-width:44px;min-width:0;height:38px;margin:0!important;padding:0;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#111;font-size:15px;cursor:pointer}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* the text a student sees before any edit */
  function builtIn(topic) {
    if (topic === 'ess') return fetch('essay-guide.html').then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (t) { var m = new DOMParser().parseFromString(t, 'text/html').querySelector('main'); if (!m) throw 0; return clean(m.innerHTML); });
    return PTKDrill.load().then(function (b) { return PTKDrill.guideHtml(b.builtInGuides[topic]); });
  }
  function saved(topic) { return fetch('/api/content?tool=guide').then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) { return (d.items || []).filter(function (g) { return g.topic === topic; })[0] || null; }); }

  /* ── slim emphasis banner that sits just above the keyboard (editing only) ── */
  var SIZES = [12, 13, 15, 17, 20, 24, 28];
  function emphasisBar(area, changed) {
    var bar = document.createElement('div'); bar.className = 'fmt-bar'; bar.style.display = 'none';
    var row = document.createElement('div'), dots = document.createElement('div'); dots.style.display = 'none';
    bar.append(dots, row); document.body.appendChild(bar);
    var range = null, pending = null, busy = false;
    var inside = function (n) { return !!n && area.contains(n); };
    function place() { var v = window.visualViewport; bar.style.top = ((v ? v.offsetTop + v.height : window.innerHeight) - bar.offsetHeight) + 'px'; }
    function show() { bar.style.display = ''; place(); }
    function restore() { area.focus({ preventScroll: true }); if (range) { var s = getSelection(); s.removeAllRanges(); s.addRange(range); } }
    function run(c, v, css) { restore(); busy = true; document.execCommand('styleWithCSS', false, !!css); document.execCommand(c, false, v || null); busy = false; changed(); }
    function applySize() {   // turns the browser's temporary <font size> into a real size
      var made = [];
      area.querySelectorAll('font[size]').forEach(function (f) {
        var sp = document.createElement('span'); sp.style.fontSize = pending + 'px'; if (f.getAttribute('color')) sp.style.color = f.getAttribute('color');
        while (f.firstChild) sp.appendChild(f.firstChild);
        sp.querySelectorAll('[style]').forEach(function (n) { n.style.fontSize = ''; });
        f.replaceWith(sp); made.push(sp);
      });
      return made;
    }
    function size(step) {
      restore(); var sel = getSelection(); if (!sel.rangeCount) return;
      var n = sel.anchorNode, o = sel.anchorOffset;
      if (n.nodeType === 1 && n.childNodes[o]) n = n.childNodes[o];
      while (!sel.isCollapsed && n.firstChild) n = n.firstChild;
      var el = n.nodeType === 1 ? n : n.parentElement, now = pending && sel.isCollapsed ? pending : parseFloat(getComputedStyle(el).fontSize) || 15;
      var next = step > 0 ? SIZES.filter(function (x) { return x > now + 0.5; })[0] : SIZES.filter(function (x) { return x < now - 0.5; }).pop();
      if (!next) return;
      pending = next; run('fontSize', '7');
      var made = applySize();
      if (made.length) { var r = document.createRange(); r.setStartBefore(made[0]); r.setEndAfter(made[made.length - 1]); if (made.length === 1) r.selectNodeContents(made[0]); sel.removeAllRanges(); sel.addRange(r); range = r.cloneRange(); }
    }
    area.addEventListener('input', function () {   // size chosen first, then typed
      if (busy || !pending || !area.querySelector('font[size]')) return;
      var s = getSelection(), n = s.anchorNode, o = s.anchorOffset; applySize(); if (inside(n)) s.collapse(n, o);
    });
    function button(to, label, title, fn, style) {
      var b = document.createElement('button'); b.type = 'button'; b.innerHTML = label; b.title = title; b.setAttribute('aria-label', title); if (style) b.style.cssText = style;
      b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = fn; to.appendChild(b);
    }
    function palette(list, cmd) {
      var open = dots.style.display === 'none' || dots.dataset.cmd !== cmd;
      dots.innerHTML = ''; dots.dataset.cmd = cmd; dots.style.display = open ? '' : 'none';
      list.forEach(function (c) { button(dots, '', c[1], function () { run(cmd, c[0], true); dots.style.display = 'none'; place(); }, 'border-radius:50%;width:32px;height:32px;flex:none;background:' + (c[0] === 'transparent' ? '#fff' : c[0])); if (c[0] === 'transparent') dots.lastChild.textContent = '✕'; });
      place();
    }
    button(row, '<b>B</b>', 'Bold', function () { run('bold'); });
    button(row, '<i>I</i>', 'Italic', function () { run('italic'); });
    button(row, '<u>U</u>', 'Underline', function () { run('underline'); });
    button(row, 'A−', 'Smaller text', function () { size(-1); });
    button(row, 'A+', 'Bigger text', function () { size(1); });
    button(row, 'A', 'Text colour', function () { palette([['#111111', 'Black'], ['#1d4ed8', 'Blue'], ['#dc2626', 'Red'], ['#15803d', 'Green'], ['#c2410c', 'Orange']], 'foreColor'); }, 'color:#dc2626;font-weight:700');
    button(row, 'ab', 'Highlight', function () { palette([['#fef08a', 'Yellow'], ['#bbf7d0', 'Green'], ['#bfdbfe', 'Blue'], ['#fbcfe8', 'Pink'], ['transparent', 'No highlight']], 'hiliteColor'); }, 'background:#fef08a');
    button(row, '⌫', 'Clear formatting', function () { pending = null; run('removeFormat'); });
    document.addEventListener('selectionchange', function () {
      var s = getSelection(); if (!s.rangeCount || !inside(s.anchorNode)) return;
      var r = s.getRangeAt(0); if (range && r.collapsed && (r.startContainer !== range.startContainer || Math.abs(r.startOffset - range.startOffset) > 1)) pending = null;
      range = r.cloneRange(); if (document.activeElement === area) show();
    });
    area.addEventListener('focus', show);
    area.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== area) { bar.style.display = 'none'; dots.style.display = 'none'; } }, 200); });
    if (window.visualViewport) { visualViewport.addEventListener('resize', place); visualViewport.addEventListener('scroll', place); }
    window.addEventListener('scroll', place, { passive: true }); window.addEventListener('resize', place);
  }

  /* ── editor ── */
  function editor(root, api) {   // api(method, body, query) talks to /api/content with the owner's login
    var topic = 'ess', id = null, dirty = false, range = null, ready = false;
    root.innerHTML = '<h2>Study guides</h2><select class="ge-topic"><option value="ess">Essay Writing Guide</option><option value="sva">Subject–Verb Agreement Guide</option><option value="pos">Parts of Speech Guide</option></select>' +
      '<p class="hint">Click in the text to type or delete. Select words to format them. A “section” is a drop-down that students tap to open.</p>' +
      '<div class="ge-bar"></div><div class="ge-area gd"></div><button class="ge-save">Save guide</button> <button class="out ge-reset">Restore the built-in guide</button><div class="msg ge-msg"></div>';
    var q = function (s) { return root.querySelector(s); }, area = q('.ge-area'), bar = q('.ge-bar'), msg = q('.ge-msg');
    var note = function (t, good) { msg.textContent = t; msg.style.color = good ? '#15803d' : '#b91c1c'; };
    var inArea = function (n) { return n && area.contains(n); };
    document.addEventListener('selectionchange', function () { var s = getSelection(); if (s.rangeCount && inArea(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); });
    function restore() { area.focus({ preventScroll: true }); if (range) { var s = getSelection(); s.removeAllRanges(); s.addRange(range); } }
    function cmd(c, v) { restore(); document.execCommand('styleWithCSS', false, c === 'foreColor' || c === 'hiliteColor'); document.execCommand(c, false, v || null); dirty = true; }
    var current = function () { var n = range && range.startContainer; n = n && (n.nodeType === 1 ? n : n.parentElement); return inArea(n) ? n : null; };
    var section = function () { var n = current(); return n && area.contains(n.closest('details')) ? n.closest('details') : null; };
    function caret(el) { var r = document.createRange(); r.selectNodeContents(el); var s = getSelection(); s.removeAllRanges(); s.addRange(r); range = r.cloneRange(); }
    function addSection() {
      var d = document.createElement('details'); d.className = 'gsec'; d.open = true;
      d.innerHTML = '<summary>New section</summary><div class="gbody"></div>';
      var body = d.lastChild, n = current(), top = n;
      while (top && top.parentElement !== area) top = top.parentElement;
      var picked = [];   // selected blocks move into the new section
      if (range && !range.collapsed && inArea(range.commonAncestorContainer)) picked = Array.from(area.children).filter(function (c) { return range.intersectsNode(c) && c.tagName !== 'DETAILS'; });
      if (picked.length) { area.insertBefore(d, picked[0]); picked.forEach(function (c) { body.appendChild(c); }); }
      else { body.innerHTML = '<p>Write here.</p>'; area.insertBefore(d, top ? top.nextSibling : null); }
      if (!d.nextElementSibling) area.insertAdjacentHTML('beforeend', '<p><br></p>');
      dirty = true; area.focus({ preventScroll: true }); caret(d.firstChild); d.scrollIntoView({ block: 'nearest' });
    }
    function move(up) { var d = section(); if (!d) return note('Click inside a section first.'); var o = up ? d.previousElementSibling : d.nextElementSibling; if (o) { d.parentNode.insertBefore(d, up ? o : o.nextSibling); dirty = true; } }
    function removeSection() { var d = section(); if (!d) return note('Click inside a section first.'); if (confirm('Delete the whole section “' + d.querySelector('summary').textContent + '” and its text?')) { d.remove(); dirty = true; range = null; } }
    var btn = function (label, title, fn, cls, style) { var b = document.createElement('button'); b.type = 'button'; b.innerHTML = label; b.title = title; b.setAttribute('aria-label', title); if (cls) b.className = cls; if (style) b.style.cssText = style; b.onmousedown = function (e) { e.preventDefault(); }; b.onclick = function () { note('', true); fn(); }; bar.appendChild(b); };
    var gap = function () { var s = document.createElement('span'); s.className = 'gap'; bar.appendChild(s); };
    btn('<b>B</b>', 'Bold', function () { cmd('bold'); }); btn('<i>I</i>', 'Italic', function () { cmd('italic'); }); btn('<u>U</u>', 'Underline', function () { cmd('underline'); }); gap();
    btn('Heading', 'Heading', function () { cmd('formatBlock', '<h2>'); }); btn('Subheading', 'Subheading', function () { cmd('formatBlock', '<h3>'); }); btn('Normal', 'Normal text', function () { cmd('formatBlock', '<p>'); });
    btn('• List', 'Bullet list', function () { cmd('insertUnorderedList'); }); btn('1. List', 'Numbered list', function () { cmd('insertOrderedList'); }); gap();
    [['#111111', 'Black'], ['#1d4ed8', 'Blue'], ['#dc2626', 'Red'], ['#15803d', 'Green'], ['#c2410c', 'Orange']].forEach(function (c) { btn('A', c[1] + ' text', function () { cmd('foreColor', c[0]); }, 'sw', 'color:' + c[0]); });
    btn('A', 'Yellow highlight', function () { cmd('hiliteColor', '#fef08a'); }, 'sw', 'background:#fef08a'); btn('✕ Format', 'Clear formatting', function () { cmd('removeFormat'); }); gap();
    btn('↶', 'Undo', function () { cmd('undo'); }); btn('↷', 'Redo', function () { cmd('redo'); }); gap();
    btn('+ Section', 'Add a drop-down section', addSection); btn('Section ↑', 'Move section up', function () { move(true); }); btn('Section ↓', 'Move section down', function () { move(false); }); btn('Delete section', 'Delete section', removeSection);
    area.contentEditable = 'true';
    emphasisBar(area, function () { dirty = true; });
    area.addEventListener('input', function () { dirty = true; });
    area.addEventListener('click', function (e) { if (e.target.closest('summary,a')) e.preventDefault(); });   // sections stay open while editing
    area.addEventListener('keydown', function (e) {
      var s = current() && current().closest('summary'); if (!s) return;
      if (e.key === ' ') { e.preventDefault(); document.execCommand('insertText', false, ' '); }   // a space would otherwise fold the section
      if (e.key === 'Enter') { e.preventDefault(); var body = s.nextElementSibling; if (body) caret(body), getSelection().collapseToStart(); }
    });
    area.addEventListener('keyup', function (e) { if (e.key === ' ' && e.target.closest && current() && current().closest('summary')) e.preventDefault(); });
    area.addEventListener('paste', function (e) { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); });
    function show(html) { area.innerHTML = html; area.querySelectorAll('details').forEach(function (d) { d.open = true; }); range = null; dirty = false; }
    function open() {
      ready = false; area.textContent = 'Loading...';
      return saved(topic).then(function (g) { id = g ? g.id : null; return g ? toHtml(g.text) : builtIn(topic); })
        .then(function (h) { show(h); ready = true; }).catch(function () { area.textContent = ''; note('Could not load this guide. Reload the page before editing.'); });
    }
    q('.ge-topic').onchange = function () { if (dirty && !confirm('Leave without saving your changes?')) { this.value = topic; return; } topic = this.value; note('', true); open(); };
    q('.ge-save').onclick = function () {
      if (!ready) return note('Wait for the guide to load.');
      var copy = area.cloneNode(true); copy.querySelectorAll('details').forEach(function (d) { d.removeAttribute('open'); });
      var html = clean(copy.innerHTML);
      if (!copy.textContent.trim()) return note('The guide is empty. Use “Restore the built-in guide” if you want the original back.');
      if (!isHtml(html)) html = '<p>' + html + '</p>';
      if (html.length > 150000) return note('This guide is too long to save.');
      api(id ? 'PUT' : 'POST', { tool: 'guide', id: id || undefined, item: { topic: topic, text: html } })
        .then(function () { return saved(topic); }).then(function (g) { id = g && g.id; dirty = false; note('Saved. Students see it now.', true); }).catch(function (e) { note(e.message || 'Could not save.'); });
    };
    q('.ge-reset').onclick = function () {
      if (!id && !dirty) return note('This is already the built-in guide.', true);
      if (!confirm('Replace your edited guide with the built-in one?')) return;
      (id ? api('DELETE', null, '?tool=guide&id=' + encodeURIComponent(id)) : Promise.resolve()).then(open).then(function () { note('Built-in guide restored.', true); }).catch(function (e) { note(e.message || 'Could not restore.'); });
    };
    window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    open();
  }
  window.PTKGuide = { clean: clean, toHtml: toHtml, saved: saved, editor: editor };
})();
