/* Question bank and guides for the Reading drills: the built-in set plus the owner's own changes. */
(function () {
  var json = function (u) { return fetch(u).then(function (r) { if (!r.ok) throw 0; return r.json(); }); };
  var none = function () { return { items: [] }; };
  function load() {
    return Promise.all([json('drill-seed.json'), json('/api/content?tool=drill').catch(none), json('/api/content?tool=guide').catch(none)]).then(function (a) {
      var seed = a[0], maps = { q: new Map(), p: new Map() };
      seed.items.forEach(function (x) { maps.q.set(x.id, x); });
      seed.passages.forEach(function (x) { maps.p.set(x.id, x); });
      (a[1].items || []).forEach(function (c) {
        var m = maps[c.kind]; if (!m) return;
        if (c.ref && c.off) { m.delete(c.ref); return; }
        var key = c.ref || c.id;
        m.set(key, Object.assign({}, c, { id: key, cid: c.id }));
      });
      var guides = Object.assign({}, seed.guides), own = {};
      (a[2].items || []).forEach(function (g) { if (g.text) { guides[g.topic] = g.text; own[g.topic] = g.id; } });
      return { cats: seed.cats, items: Array.from(maps.q.values()), passages: Array.from(maps.p.values()), guides: guides, builtInGuides: seed.guides, ownGuide: own };
    });
  }
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  // "## heading", "- bullet", "**bold**"; everything is escaped first
  function guideHtml(md) {
    var out = '', inList = false;
    String(md || '').split('\n').forEach(function (line) {
      var t = esc(line.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'), li = /^- /.test(t);
      if (inList && !li) { out += '</ul>'; inList = false; }
      if (!t) return;
      if (/^## /.test(t)) out += '<h2>' + t.slice(3) + '</h2>';
      else if (li) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + t.slice(2) + '</li>'; }
      else out += '<p>' + t + '</p>';
    });
    return out + (inList ? '</ul>' : '');
  }
  window.PTKDrill = { load: load, esc: esc, guideHtml: guideHtml, titles: { sva: 'Subject–Verb Agreement', pos: 'Parts of Speech' }, levels: ['Easy', 'Medium', 'Hard'] };
})();
