/* Shared feedback renderer: used by practice.html, history.html and teacher.html */
(function () {
  var css = '.fb .score{font-size:18px;margin-bottom:12px}.fb .score span{font-size:44px;font-weight:700;color:#1e2a78}' +
    '.fb table{border-collapse:collapse;width:100%;font-size:14px}.fb td{border-bottom:1px solid #e5e7eb;padding:8px;vertical-align:top}' +
    '.fb .para{border:1px solid #e5e7eb;border-radius:8px;padding:12px 16px;margin:10px 0;background:#fff}.fb h4{margin:0 0 6px}' +
    '.fb .g{color:#15803d;font-weight:700;margin:8px 0 2px}.fb .o{color:#b45309;font-weight:700;margin:8px 0 2px}.fb .b{color:#1e2a78;font-weight:700;margin:8px 0 2px}' +
    '.fb ul{margin:0 0 0 18px;padding:0}' +
    '.fb .mkhint{font-size:13px;color:#555;margin:0 0 8px}' +
    '.fb .essay-mk{white-space:pre-wrap;word-wrap:break-word;line-height:2.7;font-size:15px;border:1px solid #e5e7eb;border-radius:8px;padding:10px 14px;background:#fff}' +
    '.fb .mk{display:inline-block;text-align:center;cursor:pointer;white-space:normal;max-width:100%;border-radius:4px}' +
    '.fb .mk:hover,.fb .mk:focus{background:#eef2ff;outline:none}' +
    '.fb .mf{display:block;font-size:11px;line-height:1.2;color:#1d4ed8;font-weight:700}' +
    '.fb .mf.del{font-style:italic;font-weight:600;opacity:.8}' +
    '.fb .mw{display:block;line-height:1.3;color:#dc2626;text-decoration:line-through;text-decoration-thickness:2px}' +
    '.fb.seg .seg-praise{background:#f0fdf4;border:1px solid #86efac;color:#14532d;border-radius:8px;padding:10px 14px;margin:8px 0;font-weight:600}' +
    '.fb.seg .seg-works,.fb.seg .seg-tip{font-size:14px;margin:8px 0}' +
    '.fb.seg .seg-check{list-style:none;margin:0;padding:0}.fb.seg .seg-check li{padding:7px 0;border-bottom:1px solid #eee;font-size:14px}' +
    '.fb.seg .ok{color:#15803d;font-weight:700}.fb.seg .try{color:#1d4ed8;font-weight:700}' +
    '.fb.seg .seg-tier{border-left:4px solid #94a3b8;padding:6px 12px;margin:10px 0;background:#fff;border-radius:0 8px 8px 0}' +
    '.fb.seg .seg-tier.t-better{border-color:#6366f1}.fb.seg .seg-tier.t-ideal{border-color:#16a34a}' +
    '.fb.seg .seg-tier h4{margin:0 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#475569}' +
    '.fb.seg .seg-tier p{margin:6px 0;font-size:14px;white-space:pre-line}' +
    '.fb.seg .seg-mine{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:10px 14px;margin-bottom:8px;font-size:14px;white-space:pre-wrap}' +
    '.fb.seg .seg-mine b{display:block;font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em;margin-top:6px}.fb.seg .seg-mine b:first-child{margin-top:0}' +
    '#fb-pop{display:none;position:absolute;z-index:9999;box-sizing:border-box;max-width:260px;pointer-events:none;background:#111827;color:#f9fafb;border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.45;box-shadow:0 6px 18px rgba(0,0,0,.3)}' +
    '#fb-pop .pt{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#9ca3af;margin-bottom:2px}' +
    '#fb-pop del{color:#fca5a5}#fb-pop .pf{color:#93c5fd;font-weight:700}#fb-pop .py{margin-top:3px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var li = function (a) { return (a && a.length) ? '<ul>' + a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p><i>-</i></p>'; };
  var NAMES = { content: 'Content', form: 'Form', dsc: 'Development, Structure & Coherence', grammar: 'Grammar', glr: 'General Linguistic Range', vocab: 'Vocabulary Range', spelling: 'Spelling' };
  window.escHtml = esc;

  // Student text with every mistake in red strikethrough and the suggestion in blue above it (tap for the reason)
  function markedText(text, marks) {
    var t = String(text || ''), pos = 0, out = '', n = 0;
    (marks || []).slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (m) {
      if (!(m.s >= pos) || !(m.e > m.s) || m.e > t.length) return;
      var wrong = t.slice(m.s, m.e), fix = m.fix || '';
      out += esc(t.slice(pos, m.s)) +
        '<span class=\"mk\" tabindex=\"0\" role=\"button\" data-w=\"' + esc(wrong) + '\" data-f=\"' + esc(fix) + '\" data-y=\"' + esc(m.why) + '\" data-t=\"' + esc(m.type) + '\">' +
        '<span class=\"mf' + (fix ? '' : ' del') + '\">' + (fix ? esc(fix) : 'delete') + '</span><span class=\"mw\">' + esc(wrong) + '</span></span>';
      pos = m.e; n++;
    });
    return { html: out + esc(t.slice(pos)), n: n };
  }
  function markedEssay(f) {
    if (!f.essay_text || !Array.isArray(f.marks)) return '';   // older results were marked without this
    var r = markedText(f.essay_text, f.marks), n = r.n;
    return '<h3>Your essay with corrections</h3><p class=\"mkhint\">' + (n ? n + ' mistake' + (n > 1 ? 's' : '') + ' highlighted. <span style=\"color:#dc2626\">Red</span> = mistake, <span style=\"color:#1d4ed8\">blue</span> = suggestion. Tap one to see why.' : 'No mistakes were highlighted. Well done!') + '</p><div class=\"essay-mk\">' + r.html + '</div>';
  }

  window.renderFeedback = function (f) {
    var h = '<div class="score"><span>' + esc(f.overall) + '</span> / 90<br><small>Estimated score (not an official PTE result)</small></div>';
    h += '<p><b>Essay type:</b> ' + esc(f.essay_type) + '. ' + esc(f.type_comment) + '</p>';
    if (f.topic_phrase) h += '<p><b>Topic phrase:</b> you wrote "' + esc(f.topic_phrase.student_wrote) + '" (' + esc(f.topic_phrase.verdict) + '). Better: <i>' + esc(f.topic_phrase.better_version) + '</i></p>';
    h += markedEssay(f);
    h += '<h3>Scores by criteria</h3><table>';
    Object.keys(NAMES).forEach(function (k) { var c = (f.criteria || {})[k]; if (c) h += '<tr><td>' + NAMES[k] + '</td><td><b>' + c.score + '/' + c.max + '</b></td><td>' + esc(c.comment) + '</td></tr>'; });
    h += '</table><h3>Paragraph by paragraph</h3>';
    (f.paragraphs || []).forEach(function (p) {
      h += '<div class="para"><h4>' + esc(p.name) + ' <small>' + esc(p.score90) + ' / 90</small></h4><p class="g">What worked</p>' + li(p.worked) + '<p class="o">To improve</p>' + li(p.improve) + '<p class="b">Alternative sentences</p>' + li(p.alternatives) + '</div>';
    });
    h += '<h3>Summary</h3><p>' + esc(f.summary) + '</p><p><b>Fix these next time:</b></p>' + li(f.top_fixes);
    return '<div class="fb">' + h + '</div>';
  };

  /* ── Segment practice feedback (topic phrase, introduction, main points, conclusion) ── */
  var SEG_LABEL = { topic: 'Topic phrase', intro: 'Introduction', points: 'Main points & examples', conclusion: 'Conclusion' };
  var SEG_TEXT = { topic: 'answer', intro: 'answer', conclusion: 'answer' };
  function segMine(drill, f) {
    var row = function (l, v) { return '<b>' + l + '</b>' + esc(v); };
    if (drill === 'points') return row('Body 1 main point', f.p1) + row('Body 1 example', f.e1) + row('Body 2 main point', f.p2) + row('Body 2 example', f.e2);
    if (drill === 'conclusion') return row('Position', f.stance) + row('Body 1 main point', f.point1) + row('Body 2 main point', f.point2) + row('Your conclusion', f.answer);
    return row('Your ' + (SEG_LABEL[drill] || 'answer').toLowerCase(), f.answer);
  }
  window.segLabel = function (d) { return SEG_LABEL[d] || d; };
  window.renderSegment = function (rec) {
    var f = rec.feedback || {}, fl = rec.fields || {}, h = '<div class=\"seg-mine\">' + segMine(rec.drill, fl) + '</div>';
    if (f.praise) h += '<div class=\"seg-praise\">' + esc(f.praise) + '</div>';
    if (f.works) h += '<p class=\"seg-works\"><b>What already works:</b> ' + esc(f.works) + '</p>';
    if (f.checklist && f.checklist.length) {
      h += '<h3>Template check</h3><ul class=\"seg-check\">' + f.checklist.map(function (c) {
        return '<li>' + (c.met ? '<span class=\"ok\">&#10003;</span> ' : '<span class=\"try\">&#9675;</span> ') + esc(c.item) + (c.note ? '<br><small style=\"color:#555\">' + esc(c.note) + '</small>' : '') + '</li>';
      }).join('') + '</ul>';
    }
    var tf = SEG_TEXT[rec.drill];
    if (tf && f.marks && f.marks.length) {
      var r = markedText(fl[tf], f.marks);
      if (r.n) h += '<h3>Your answer with small fixes</h3><p class=\"mkhint\">' + r.n + ' small fix' + (r.n > 1 ? 'es' : '') + '. <span style=\"color:#dc2626\">Red</span> = change this, <span style=\"color:#1d4ed8\">blue</span> = try this. Tap one to see why.</p><div class=\"essay-mk\">' + r.html + '</div>';
    }
    var b = f.better || {}, tiers = [['good', 'Good'], ['better', 'Better'], ['ideal', 'Ideal']], t = '';
    tiers.forEach(function (x) {
      if (b[x[0]] && b[x[0]].length) t += '<div class=\"seg-tier t-' + x[0] + '\"><h4>' + x[1] + '</h4>' + b[x[0]].map(function (a) { return '<p>' + esc(a) + '</p>'; }).join('') + '</div>';
    });
    if (t) h += '<h3>How can it be better:</h3>' + t;
    if (f.tip) h += '<p class=\"seg-tip\">&#128161; ' + esc(f.tip) + '</p>';
    return '<div class=\"fb seg\">' + h + '</div>';
  };

  /* ── small floating window that explains one mistake ── */
  var pop = null, cur = null;
  function hidePop() { if (pop) pop.style.display = 'none'; cur = null; }
  function showPop(m) {
    if (!pop) { pop = document.createElement('div'); pop.id = 'fb-pop'; document.body.appendChild(pop); }
    var w = m.getAttribute('data-w'), f = m.getAttribute('data-f'), y = m.getAttribute('data-y'), t = m.getAttribute('data-t');
    pop.innerHTML = '<div class="pt">' + esc(t || 'mistake') + '</div><div><del>' + esc(w) + '</del> &rarr; <span class="pf">' + (f ? esc(f) : '(delete)') + '</span></div>' + (y ? '<div class="py">' + esc(y) + '</div>' : '');
    pop.style.display = 'block'; pop.style.left = '0px'; pop.style.top = '0px';
    var r = m.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, sx = window.pageXOffset, sy = window.pageYOffset;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8) + sx;
    var top = (r.bottom + ph + 10 > window.innerHeight && r.top - ph - 10 > 0) ? r.top - ph - 6 : r.bottom + 6;
    pop.style.left = left + 'px'; pop.style.top = (top + sy) + 'px';
    cur = m;
  }
  document.addEventListener('click', function (e) {
    var m = e.target.closest ? e.target.closest('.mk') : null;
    if (!m) { if (!(e.target.closest && e.target.closest('#fb-pop'))) hidePop(); return; }
    if (cur === m && pop && pop.style.display === 'block') hidePop(); else showPop(m);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') hidePop();
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('mk')) { e.preventDefault(); e.target.click(); }
  });
  window.addEventListener('resize', hidePop);

  /* ── "The AI could not answer" message: cause, when to try again, and whether the work was saved ── */
  var CAUSE = {
    overloaded: "Server overload: Google's free AI servers are very busy right now.",
    rate_limit: 'Usage limit (per minute): too many AI requests are being sent at the moment.',
    daily_quota: "Usage limit reached: the free AI's daily token quota is used up for today.",
    student_cap: 'Your daily AI feedback limit has been reached.',
    model: 'The AI model is not available right now.',
    key: 'The AI service is not set up correctly.'
  };
  function dur(sec) {
    var m = Math.round(sec / 60);
    if (m < 90) return 'about ' + Math.max(1, m) + ' minute' + (m > 1 ? 's' : '');
    var h = Math.round(sec / 360) / 10; return 'about ' + h + ' hours';
  }
  // info: { cause, retryAt, error?, saved }   kind: 'essay' | 'answer'   where: where the saved work can be found
  window.aiErrorHtml = function (info, kind, where) {
    info = info || {};
    var what = esc(info.error || CAUSE[info.cause] || 'The AI could not answer right now.');
    var when = info.retryAt ? new Date(info.retryAt) : null, left = when ? (when - Date.now()) / 1000 : null;
    var local = when ? when.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    var wait;
    if (info.cause === 'key') wait = 'This is a setup problem, not your fault. Please tell your teacher.';
    else if (when && left <= 0) wait = 'The waiting time is over, so you can try again now.';
    else if (info.cause === 'daily_quota') wait = 'Google renews this quota at <b>' + esc(local) + '</b> (your local time), in ' + dur(left) + '. Please check back after that.';
    else if (info.cause === 'student_cap') wait = 'You can use it again after <b>' + esc(local) + '</b> (your local time), in ' + dur(left) + '.';
    else if (info.cause === 'rate_limit') wait = 'Please try again in ' + dur(left || 60) + ' (around <b>' + esc(local) + '</b>).';
    else wait = 'Please check back in ' + dur(left || 600) + ' (around <b>' + esc(local) + '</b>).';
    var saved = info.saved
      ? '✓ Your ' + (kind || 'essay') + ' was <b>saved automatically</b>. You will find it in ' + esc(where || 'My History') + ' and can submit it again from there.'
      : 'Your ' + (kind || 'essay') + ' is still on this page. Copy it before you leave.';
    return '<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:14px;margin:10px 0;font-size:14px;line-height:1.5">' +
      '<p style="margin:0 0 6px"><b>⚠️ ' + what + '</b></p><p style="margin:0 0 6px">' + wait + '</p><p style="margin:0;color:#15803d">' + saved + '</p></div>';
  };
  window.aiCauseText = CAUSE;
})();
