// Segment practice: the student practises ONE part of the essay (topic phrase, introduction, main points, conclusion).
// The AI replies kindly: what works, a checklist against the teacher's template, and "How can it be better" with
// good / better / ideal alternatives. Answers are saved in the student's history; if the AI is unavailable they are saved as pending.
const L = require('./_lib.js');
const G = require('./_gemini.js');
const GUIDE = require('./_guide.js');
const { buildMarks } = require('./_marks.js');
const AI = require('./_ai.js');

const DAILY_LIMIT = L.envInt('SEGMENT_DAILY_LIMIT', 30);
const useKey = u => 'pte:segfb:' + u + ':' + new Date().toISOString().slice(0, 10);

// Each drill: the fields the student fills in (max words, required) and what the AI checks.
const DRILLS = {
  topic: {
    label: 'Topic phrase', textField: 'answer',
    fields: { answer: { words: 14, label: 'topic phrase' } },
    checklist: [
      'It is a noun phrase (not a full sentence or a question).',
      'It names the core subject of the question and leaves out instruction words (discuss, agree, how widespread...).',
      'It is broad enough to cover two full body paragraphs.',
      'It slots into: "___ has become a subject of growing debate in recent times."'
    ],
    alt: 'Each alternative is one topic phrase (2 to 8 words) for this question.'
  },
  intro: {
    label: 'Introduction', textField: 'answer',
    fields: { answer: { words: 120, label: 'introduction' } },
    checklist: [
      'Sentence 1 follows "[TOPIC] has become a subject of growing debate in recent times." with a suitable broad topic phrase.',
      'Sentence 2 follows "While it presents both opportunities and challenges, [swap line + topic]." and uses the swap line that matches this question\'s essay type.',
      'Sentence 3 is the road-map line ("This essay will elaborate on this position with relevant reasoning and examples.") or a close rephrase.',
      'The essay type is identified correctly from the question\'s instruction words.'
    ],
    alt: 'Each alternative is a complete 3-sentence introduction (at most 70 words) for this question, following the template.'
  },
  points: {
    label: 'Main points & examples', textField: null,
    fields: { p1: { words: 45, label: 'Body 1 main point' }, e1: { words: 45, label: 'Body 1 example' }, p2: { words: 45, label: 'Body 2 main point' }, e2: { words: 45, label: 'Body 2 example' } },
    checklist: [
      'Each main point answers the question and fits the essay type (Opinion: two reasons; Advantages & Disadvantages: one advantage and one disadvantage; Problem & Solution: how widespread, then solutions; Responsibility: the primary party, then a secondary party).',
      'The two main points are clearly different from each other.',
      'Each example is a specific, real situation, place or consequence (not a general statement).',
      'The two examples are genuinely different from each other.'
    ],
    alt: 'Each alternative is a full plan with two lines: "Body 1: <main point> | <example>" and "Body 2: <main point> | <example>" (at most 70 words in total).'
  },
  conclusion: {
    label: 'Conclusion', textField: 'answer',
    fields: { stance: { words: 40, label: 'position' }, point1: { words: 40, label: 'Body 1 main point' }, point2: { words: 40, label: 'Body 2 main point' }, answer: { words: 150, label: 'conclusion' } },
    checklist: [
      'It restates the position in NEW words (not copied from the position line).',
      'It summarises both main points in one sentence.',
      'It ends with a forward-looking thought (a recommendation, prediction or call to action).',
      'It adds no new idea.'
    ],
    alt: 'Each alternative is a complete 3-sentence conclusion (at most 70 words) for this question, built on the student\'s position and two points.'
  }
};

const wc = s => (String(s || '').match(/\S+/g) || []).length;
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s']/g, ' ').split(/\s+/).filter(Boolean);
const grams = (t, n) => { const o = new Set(); for (let i = 0; i + n <= t.length; i++) o.add(t.slice(i, i + n).join(' ')); return o; };
const overlap = (a, b, n) => { const A = grams(norm(a), n), B = grams(norm(b), n); if (!A.size) return 0; let k = 0; A.forEach(g => { if (B.has(g)) k++; }); return Math.round((k / A.size) * 100); };
const jacc = (a, b) => { const A = new Set(norm(a)), B = new Set(norm(b)); if (!A.size || !B.size) return 0; let k = 0; A.forEach(w => { if (B.has(w)) k++; }); return Math.round((k / (A.size + B.size - k)) * 100); };

// Facts worked out by code (reliable), handed to the AI so it does not have to guess
function facts(drill, f) {
  if (drill === 'topic') return { words: wc(f.answer), has_question_mark: /\?/.test(f.answer), contains_has_become: /has become/i.test(f.answer), ends_with_full_stop: /\.\s*$/.test(f.answer) };
  if (drill === 'intro') return { words: wc(f.answer), sentences: (f.answer.match(/[^.!?]+[.!?]+/g) || [f.answer]).length, has_opening_phrase: /subject of growing debate/i.test(f.answer), has_while_sentence: /while it presents both/i.test(f.answer), times_this_essay_will_appears: (f.answer.match(/this essay will/gi) || []).length, has_elaborate_line: /elaborate on this position/i.test(f.answer) };
  if (drill === 'points') return { body1_point_vs_body2_point_word_overlap_percent: jacc(f.p1, f.p2), body1_example_vs_body2_example_word_overlap_percent: jacc(f.e1, f.e2) };
  if (drill === 'conclusion') return { words: wc(f.answer), percent_of_conclusion_4word_phrases_copied_from_position: overlap(f.answer, f.stance, 4), percent_copied_from_the_two_points: Math.max(overlap(f.answer, f.point1, 4), overlap(f.answer, f.point2, 4)), has_in_conclusion: /in conclusion/i.test(f.answer), has_therefore: /therefore/i.test(f.answer) };
  return {};
}

function systemPrompt(drill) {
  const d = DRILLS[drill];
  return `You are a warm, encouraging PTE Academic essay coach. Your teacher created the guide below, which teaches ONE master template for every Write Essay question. The student is practising only ONE SEGMENT of an essay (${d.label}). Respond to that segment using the guide.

=== THE TEACHER'S GUIDE ===
${GUIDE}
=== END OF GUIDE ===

THE CHECKLIST for this segment (use 3 to 4 of these, in your own short words):
${d.checklist.map((c, i) => (i + 1) + '. ' + c).join('\n')}

TONE RULES (very important):
- Never discouraging. Do not use the words wrong, incorrect, error, mistake, bad, poor, fail or weak anywhere. Say what to try instead ("Try...", "You could...").
- "praise": ONLY when the segment genuinely meets EVERY checklist item. Then write 1 or 2 short, formal, direct sentences, for example "Well done. This is a broad noun phrase that fits the template." No exclamation marks, no gushing words (amazing, fantastic, excellent, wonderful, great job, awesome), no emoji, no filler. If any checklist item is not met, "praise" must be an empty string.
- "works": one short, specific sentence naming something that already works in the student's answer (empty string only if nothing does).
- "checklist": each item has "item" (short), "met" (true or false) and "note" (at most 14 words). When "met" is false, the note is a gentle suggestion ("Try making it broader so it also covers..."), never a criticism.
- "better": this is "How can it be better". Write alternatives for THIS question at three levels. "good" = clear and uses the template accurately. "better" = more precise and natural, with stronger vocabulary or structure. "ideal" = what a top-scoring student would write (varied structures, precise vocabulary, natural linking, still following the template). Give 2 or 3 alternatives in EACH level, all different from each other. ${d.alt} If the student's answer is already at the ideal level, give 2 alternatives under "ideal" only and leave the other two lists empty.
- "tip": one short practical tip (at most 20 words).
- Simple English: the students are non-native speakers. Never invent text the student did not write.
- The FACTS block is worked out by code and is reliable: trust it.
${d.textField ? `
MARKS: "marks" lists real spelling, grammar, word-choice or punctuation slips in the student's ${d.label.toLowerCase()} text, so they can be highlighted. "wrong" must be copied EXACTLY from the student's text (shortest span, usually 1 to 5 words). "fix" is the replacement (empty string to delete). "why" is at most 15 words, simple and kind ("Use the plural: people."). List each once, in order, no overlaps, at most 15 items. If there are none, return an empty list. Do not put style preferences here.` : '\nMARKS: return an empty list for "marks".'}

OUTPUT: return ONLY valid JSON, no markdown, exactly this shape:
{
 "essay_type": "Opinion | Advantages & Disadvantages | Problem & Solution | Responsibility",
 "praise": "",
 "works": "",
 "checklist": [{"item": "short item", "met": true, "note": "short note"}],
 "better": {"good": ["..."], "better": ["..."], "ideal": ["..."]},
 "marks": [{"wrong": "exact words", "fix": "replacement", "why": "short reason", "type": "spelling | grammar | vocabulary | punctuation | word order | missing word | extra word"}],
 "tip": "one short tip"
}`;
}

const s = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const list = (a, n, k) => (Array.isArray(a) ? a : []).map(x => s(x, n)).filter(Boolean).slice(0, k);
function cleanFeedback(drill, raw, fields) {
  raw = raw && typeof raw === 'object' ? raw : {};
  const checklist = (Array.isArray(raw.checklist) ? raw.checklist : []).slice(0, 6)
    .map(c => ({ item: s(c && c.item, 140), met: !!(c && (c.met === true || c.met === 'true')), note: s(c && c.note, 180) })).filter(c => c.item);
  const b = raw.better || {};
  const better = { good: list(b.good, 700, 3), better: list(b.better, 700, 3), ideal: list(b.ideal, 700, 3) };
  let praise = s(raw.praise, 300);
  if (!checklist.length || checklist.some(c => !c.met)) praise = '';   // praise only when every checklist item is met
  if (praise) {   // keep praise short, formal and plain (no gushing)
    praise = praise.replace(/!+/g, '.');
    if (/\b(amazing|fantastic|excellent|wonderful|awesome|brilliant|outstanding|incredible|superb|perfect|great job)\b/i.test(praise)) praise = 'Well done. This meets the template.';
  }
  const tf = DRILLS[drill].textField;
  return {
    essay_type: s(raw.essay_type, 40), praise, works: s(raw.works, 240), checklist, better,
    marks: tf ? buildMarks(fields[tf], raw.marks).slice(0, 15) : [], tip: s(raw.tip, 200)
  };
}

module.exports = async (req, res) => {
  try {
    let redis;
    try { redis = L.getRedis(); } catch (e) { return res.status(500).json({ error: e.message }); }
    const actor = await L.getActor(req, redis);
    if (!actor) return res.status(401).json({ error: 'Please log in again.', login: true });

    // Whose practice? Owner/teachers may look at a student's (?username=), everyone else sees only their own
    let username;
    if (L.canViewStudents(actor) && req.query && req.query.username) {
      username = L.cleanUsername(req.query.username);
      if (!username) return res.status(400).json({ error: 'Bad username' });
      if (!(await L.canViewTarget(redis, actor, username))) return res.status(403).json({ error: 'Teachers can only view student records.' });
    } else username = actor.username;
    if (!username) return res.status(400).json({ error: 'Bad username' });
    if (req.method !== 'GET' && username !== actor.username && actor.role !== 'owner') return res.status(403).json({ error: 'Staff teachers can only view a student\'s records.' });
    const key = 'pte:seg:' + username;
    const q = req.query || {};

    if (req.method === 'GET') {
      const all = (await redis.lrange(key, 0, -1)) || [];
      if (q.id) { const a = all.find(x => x.id === q.id); return a ? res.status(200).json({ attempt: a }) : res.status(404).json({ error: 'Not found' }); }
      if (q.latest) {   // latest saved answer of one kind for one question (used to pre-fill the conclusion drill)
        const a = all.find(x => x.drill === q.latest && (!q.questionId || x.questionId === q.questionId));
        return res.status(200).json({ attempt: a ? { id: a.id, drill: a.drill, fields: a.fields } : null });
      }
      return res.status(200).json({ items: all.map(a => ({ id: a.id, date: a.date, drill: a.drill, label: (DRILLS[a.drill] || {}).label || a.drill, question: String(a.question || '').slice(0, 140), status: a.status || 'done', reason: a.reason || null, retryAt: a.retryAt || null, praised: !!(a.feedback && a.feedback.praise) })) });
    }
    if (req.method === 'DELETE') {
      if (!(actor.role === 'owner' || username === actor.username)) return res.status(403).json({ error: 'You can only delete your own practice.' });
      if (q.all) { await redis.del(key); return res.status(200).json({ ok: true }); }
      const deleted = await L.deleteRecord(redis, key, q.id);
      if (!deleted) return res.status(404).json({ error: 'Not found' });
      return res.status(200).json({ ok: true });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const body = req.body || {};
    let drill = String(body.drill || ''), question = s(body.question, 2000), questionId = s(body.questionId, 60), fields = {}, existing = null;
    const attemptId = s(body.attemptId, 40);
    if (attemptId) {   // re-submit of an answer saved while the AI was unavailable
      existing = await L.findRecord(redis, key, attemptId);
      if (!existing) return res.status(404).json({ error: 'That saved answer was not found (it may have been deleted).' });
      if (existing.feedback) return res.status(200).json({ id: existing.id, drill: existing.drill, feedback: existing.feedback, saved: true });
      drill = existing.drill; question = existing.question; questionId = existing.questionId || ''; fields = existing.fields || {};
    } else {
      if (!DRILLS[drill]) return res.status(400).json({ error: 'Unknown practice type.' });
      if (!question) return res.status(400).json({ error: 'Please choose a question.' });
      for (const [k, def] of Object.entries(DRILLS[drill].fields)) {
        const v = String((body.fields || {})[k] || '').trim().slice(0, 1500);
        if (!v) return res.status(400).json({ error: 'Please fill in the ' + def.label + ' box.' });
        if (wc(v) > def.words) return res.status(400).json({ error: 'The ' + def.label + ' box is too long for this practice (about ' + def.words + ' words at most).' });
        fields[k] = v;
      }
    }
    const D = DRILLS[drill];

    const newId = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const pend = async (info, status) => {
      const rec = { id: existing ? existing.id : newId, date: existing ? existing.date : new Date().toISOString(), drill, questionId, question, fields, status: 'pending', reason: info.cause, retryAt: info.retryAt || null };
      let saved = false;
      try { await L.putRecord(redis, key, rec, existing ? existing.id : null, 120); saved = true; }
      catch (e) { console.error('[segment] pending save failed:', e && e.message || e); }
      const result = { error: G.MESSAGES[info.cause], cause: info.cause, retryAt: info.retryAt || null, retryAfterSec: info.retryAfterSec || null, limit: DAILY_LIMIT, saved };
      if (saved) result.attempt_id = rec.id;
      return res.status(status).json(result);
    };
    if (!process.env.GEMINI_API_KEY) return pend({ cause: 'key' }, 500);
    const quotaKey = useKey(username);
    let slot;
    try { slot = await L.reserveQuota(redis, quotaKey, DAILY_LIMIT, 86400); }
    catch (e) { return pend(G.failure('overloaded'), 503); }
    if (slot < 0) return pend(G.failure('student_cap'), 429);
    const refund = async () => { try { await L.refundQuota(redis, quotaKey); } catch (e) {} };

    const labelled = Object.entries(D.fields).map(([k, def]) => def.label.toUpperCase() + ': ' + fields[k]).join('\n');
    const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(drill) }] },
      contents: [{ role: 'user', parts: [{ text: 'QUESTION:\n' + question + '\n\nSTUDENT ANSWER (' + D.label + '):\n' + labelled + '\n\nFACTS:\n' + JSON.stringify(facts(drill, fields)) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 }
    });
    let out;
    try { out = await G.askGemini(payload, { deadlineMs: 45000, rounds: 3, attemptMs: 25000, thinking: process.env.SEGMENT_THINKING || 'low' }); }
    catch (e) { await refund(); return pend(G.failure('overloaded'), 503); }
    if (out.fatal) { await refund(); return pend({ cause: 'key' }, 500); }
    if (out.busy) { await refund(); return pend(out, 503); }
    if (!AI.validSegment(out.json)) { await refund(); return pend(G.failure('model'), 503); }

    const feedback = cleanFeedback(drill, out.json, fields);
    const rec = { id: existing ? existing.id : newId, date: existing ? existing.date : new Date().toISOString(), drill, questionId, question, fields, status: 'done', feedback };
    let saved = false;
    try { await L.putRecord(redis, key, rec, existing ? existing.id : null, 120); saved = true; }
    catch (e) { console.error('[segment] save failed:', e && e.message || e); }
    const result = { drill, feedback, saved };
    if (saved) result.id = rec.id;
    return res.status(200).json(result);
  } catch (e) {
    return res.status(500).json({ error: 'Could not read the AI response. Please try again.' });
  }
};
