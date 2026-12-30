const L = require('./_lib.js');
const G = require('./_gemini.js');
const { buildMarks } = require('./_marks.js');
const AI = require('./_ai.js');
const DAILY_LIMIT = L.envInt('SWT_DAILY_LIMIT', 15);

const roundHalf = n => Math.round(n * 2) / 2;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));
const hasNumber = v => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));

/* ───────────── rule-based checks (no AI needed) ───────────── */
// Same text as norm(), but also maps every normalised character back to the student's original text.
// Marks are shown on the original text, so this keeps rule-derived marks aligned even when curly quotes
// or repeated spaces were cleaned up for analysis.
function normWithMap(s) {
  const src = String(s == null ? '' : s);
  let out = ''; const map = [];
  for (let i = 0; i < src.length;) {
    const ch = src[i];
    if (ch === '\u2018' || ch === '\u2019') { out += "'"; map.push(i); i++; }
    else if (ch === '\u201C' || ch === '\u201D') { out += '"'; map.push(i); i++; }
    else if (/\s/.test(ch)) {
      let j = i; while (j < src.length && /\s/.test(src[j])) j++;
      if (out.length && j < src.length) { out += ' '; map.push(i); }
      i = j;
    } else { out += ch; map.push(i); i++; }
  }
  return { text: out, map };
}
const wordsOf = s => (String(s).match(/\S+/g) || []);
const lw = s => wordsOf(s).map(w => w.toLowerCase().replace(/[^a-z0-9']/g, ''));
const mapNormRange = (map, s, e) => {
  if (!Array.isArray(map) || !Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e <= s || e > map.length) return null;
  return { s: map[s], e: map[e - 1] + 1 };
};

function sentencesOf(passage) {
  const m = normWithMap(passage).text.match(/[^.!?]+(?:[.!?]+|$)/g) || [];
  return m.map(x => x.trim().replace(/[.!?]+$/, '').trim()).filter(x => x.split(' ').length >= 3);
}
function lcsSim(a, b) {
  const x = lw(a), y = lw(b); if (!x.length || !y.length) return 0;
  const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
    dp[i][j] = x[i - 1] === y[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[x.length][y.length] / Math.max(x.length, y.length);
}

// first word at/after a text position (used for inline capital-letter marks)
function wordAt(text, start) {
  const m = /^[A-Za-z][A-Za-z'’-]*/.exec(String(text).slice(start));
  if (!m) return null;
  return { s: start, e: start + m[0].length, word: m[0] };
}
// last word and the punctuation after it (used for the final full-stop mark)
function lastWordAtEnd(text) {
  const m = /([\p{L}\p{N}][\p{L}\p{N}'’-]*)([^\p{L}\p{N}]*)$/u.exec(String(text));
  if (!m) return null;
  return { s: m.index, e: m.index + m[1].length, word: m[1], trailing: m[2] };
}
function endingMark(text, multiple) {
  const lwEnd = lastWordAtEnd(text);
  if (!lwEnd) return null;
  return {
    s: lwEnd.s, e: text.length, fix: lwEnd.word + '.',
    why: multiple ? 'Use a single full stop at the end.' : 'End the answer with one full stop.',
    type: 'punctuation'
  };
}
function capitalMark(text, start, upper) {
  const w = wordAt(text, start);
  if (!w) return null;
  const c = w.word.charAt(0), rest = w.word.slice(1);
  return {
    s: w.s, e: w.e, fix: (upper ? c.toUpperCase() : c.toLowerCase()) + rest,
    why: upper ? 'Start the answer with a capital letter.' : 'Use a small letter here unless it is a name or "I".',
    type: 'grammar'
  };
}
function commaMark(text, range) {
  if (!range) return null;
  const word = text.slice(range[0], range[1]);
  return { s: range[0], e: range[1], fix: ', ' + word, why: 'Put a comma before the joining word.', type: 'punctuation' };
}

function analyze(passage, answerRaw) {
  const nm = normWithMap(answerRaw);
  const text = nm.text, map = nm.map;
  const wc = wordsOf(text).length;
  const sents = sentencesOf(passage).sort((a, b) => b.length - a.length);
  const issues = [];
  const add = (id, trait, message, def, adjustable, extra) => issues.push(Object.assign({ id, trait, message, deduction: def, adjustable: !!adjustable }, extra || {}));

  // final punctuation (Grammar)
  if (!/\.$/.test(text)) add('end_stop', 'grammar', 'End the answer with one full stop.', 0.5, false, { mark: endingMark(text, false) });
  else if (/\.{2,}$/.test(text)) add('end_stop', 'grammar', 'End with a single full stop, not several.', 0.5, false, { mark: endingMark(text, true) });
  const body = text.replace(/[.!?]+$/, '');

  // walk through the answer, matching it against the passage sentences
  let pos = 0, guard = 0; const segs = [];
  while (pos < body.length && guard++ < 25) {
    const segStart = pos;
    const rest = body.slice(pos); let hit = null;
    for (const s of sents) {
      if (rest.length >= s.length && rest[0].toLowerCase() === s[0].toLowerCase() && rest.slice(1, s.length) === s.slice(1)) {
        const nxt = rest.slice(s.length);
        if (nxt === '' || /^[\s,;.]/.test(nxt)) { hit = s; break; }
      }
    }
    let segText, kind = 'exact', closest = null, sim = 1;
    if (hit) segText = rest.slice(0, hit.length);   // the student's own text (keeps their capitalisation)
    else {
      const m = /,\s*(and|but|while|whereas)\s+/i.exec(rest.slice(1));
      segText = m ? rest.slice(0, m.index + 1) : rest;
      sim = 0; closest = null; for (const s of sents) { const v = lcsSim(segText, s); if (v > sim) { sim = v; closest = s; } }
      kind = sim >= 0.8 ? 'near' : 'other';
    }
    const segEnd = segStart + segText.length;
    const seg = {
      text: segText, kind, closest: kind === 'exact' ? null : closest,
      similarity: Math.round(sim * 100) / 100, startsUpper: /^[A-Z]/.test(segText),
      joiner: null, comma: null, start: segStart, end: segEnd
    };
    segs.push(seg); pos = segEnd;
    const r2 = body.slice(pos); if (!r2.trim()) break;
    let jm;
    if ((jm = /^(\s*,)?\s*(and|but|while|whereas)\s+/i.exec(r2))) {
      seg.joiner = jm[2].toLowerCase(); seg.comma = !!jm[1];
      const idx = jm[0].toLowerCase().indexOf(jm[2].toLowerCase());
      seg.joinerRange = [pos + Math.max(0, idx), pos + Math.max(0, idx) + jm[2].length];
      pos += jm[0].length; continue;
    }
    if ((jm = /^\s*,\s*([A-Za-z]+)\s+/.exec(r2))) {
      seg.joiner = jm[1].toLowerCase(); seg.comma = true; seg.otherJoiner = true;
      const idx = jm[0].toLowerCase().indexOf(jm[1].toLowerCase());
      seg.joinerRange = [pos + Math.max(0, idx), pos + Math.max(0, idx) + jm[1].length];
      pos += jm[0].length; continue;
    }
    if ((jm = /^\s*;\s*/.exec(r2))) { seg.semicolon = true; pos += jm[0].length; continue; }
    if ((jm = /^\s*\.\s*/.exec(r2))) { seg.stopAfter = true; pos += jm[0].length; continue; }
    seg.noJoiner = true; pos += r2.match(/^\s*/)[0].length;
  }

  // full stops inside the answer (ignoring ones that belong to copied passage sentences) → Form
  const innerStops = (body.match(/\.(?!\d)/g) || []).length;
  const allowed = segs.filter(s => s.kind === 'exact').reduce((n, s) => n + (s.text.match(/\.(?!\d)/g) || []).length, 0);
  if (innerStops - allowed > 0) add('mid_stop', 'form', 'There is a full stop in the middle. The answer must be one sentence, so the Form point is lost.', 1.0, false);

  // word count: Form for outside 5-75; Content for the softer length notes
  if (wc > 75) add('too_long', 'form', 'Over 75 words: the Form point is lost.', 1.0, false);
  else if (wc >= 71) add('long', 'content', 'A bit long (' + wc + ' words). 50-70 is safest.', 0.5, false);
  if (wc < 5) add('too_short', 'form', 'Fewer than 5 words: the Form point is lost.', 1.0, false);
  else if (wc < 40) add('short', 'content', 'Short answer (' + wc + ' words). Under 40 words loses 1 point from Content.', 1.0, false);
  else if (wc < 50) add('short', 'content', 'A bit short (' + wc + ' words). 50-70 is safest.', 0.5, false);

  if (segs.length && !segs[0].startsUpper) add('cap_first', 'grammar', 'Start the answer with a capital letter.', 0.5, false, { mark: capitalMark(text, segs[0].start, true) });
  segs.forEach((s, i) => {
    const n = i + 1;
    if (i > 0 && s.startsUpper && !segs[i - 1].stopAfter) {
      const w = (s.text.match(/^\S+/) || [''])[0];
      add('cap_' + n, 'grammar', '"' + w + '" starts with a capital letter in the middle of the sentence. Use a small letter unless it is a name or "I".', 0.5, false, { maybeExempt: true, mark: capitalMark(text, s.start, false) });
    }
    if (s.joiner && s.comma === false) add('comma_' + n, 'grammar', 'Put a comma before the joining word "' + s.joiner + '".', 0.5, false, { mark: commaMark(text, s.joinerRange) });
  });

  const covered = segs.filter(s => s.kind !== 'other').reduce((n, s) => n + wordsOf(s.text).length, 0);
  const mode = (segs.length && wc && covered / wc >= 0.7) ? 'method' : 'fair';
  return { text, map, wc, segs, issues, mode, joiners: segs.map(s => s.joiner).filter(Boolean) };
}

/* ───────────── strengths found by the rules (never about copying or method) ───────────── */
function strengthsOf(a) {
  const out = [];
  if (a.joiners.length && !a.issues.some(i => /^comma_/.test(i.id))) out.push('Commas before the joining words are in place: ' + a.joiners.join(', ') + '.');
  if (a.wc >= 50 && a.wc <= 70) out.push('Word count (' + a.wc + ') is in the ideal 50-70 range.');
  if (!a.issues.some(i => i.trait === 'form')) out.push('The answer is one sentence within the 5-75 word range.');
  return out;
}

/* ───────────── marks ───────────── */
// Rule marks are created against the normalised text; put them back on the student's original text.
function ruleMarksOf(a, issues) {
  const out = [];
  for (const i of issues) {
    if (!i.mark) continue;
    const r = mapNormRange(a.map, i.mark.s, i.mark.e);
    if (!r) continue;
    out.push({ s: r.s, e: r.e, fix: i.mark.fix, why: i.mark.why || '', type: i.mark.type || 'grammar' });
  }
  return out;
}
// Never leave an AI mark inside wording that was copied exactly from the passage.
function exactRangesOf(a) {
  return a.segs.filter(s => s.kind === 'exact').map(s => mapNormRange(a.map, s.start, s.end)).filter(Boolean);
}
const overlapsAny = (m, ranges) => ranges.some(r => m.s < r.e && m.e > r.s);
const overlapsMark = (m, marks) => marks.some(o => m.s < o.e && m.e > o.s);
function mergeMarks(ruleMarks, aiMarks) {
  const out = [];
  for (const m of ruleMarks) if (!overlapsMark(m, out)) out.push(m);
  for (const m of aiMarks) if (!overlapsMark(m, out)) out.push(m);
  return out.sort((a, b) => a.s - b.s || a.e - b.e).slice(0, 12);
}

/* ───────────── scoring ───────────── */
// Returns the four trait rows and the public issue list. The AI scores Content and Vocabulary,
// and gives one holistic Grammar deduction; the rules price capitals/commas/final stop and Form/length.
// Shortcut-mode answers also get an automatic Content adjustment (0.5-2.0) based on how well
// their overall structure and transition words hold together, so 9/9 is reserved for free-style answers.
function assess(a, ai, aiDown, answer) {
  const exemptList = ai && (Array.isArray(ai.cap_exemptions) ? ai.cap_exemptions : Array.isArray(ai.cap_exempt) ? ai.cap_exempt : []);
  const exempt = new Set((exemptList || []).map(String));
  const issues = a.issues.filter(i => !(i.maybeExempt && exempt.has(i.id))).map(i => Object.assign({}, i));
  const method = a.mode === 'method';

  const hasAi = !!ai && !aiDown;
  if (!hasAi) {
    const contentRule = issues.filter(i => i.trait === 'content').reduce((n, i) => n + i.deduction, 0);
    const formRule = issues.filter(i => i.trait === 'form').reduce((n, i) => n + i.deduction, 0);
    const grammarRule = issues.filter(i => i.trait === 'grammar').reduce((n, i) => n + i.deduction, 0);
    // Rule-only fallback cannot judge structure. Give a method answer the most generous automatic
    // Shortcut adjustment (0.5) so its Content can reach 3.5 but never 4.
    const fallbackMethodPenalty = method ? 0.5 : 0;
    const traits = {
      content: clamp(roundHalf(4 - contentRule - fallbackMethodPenalty), 0, method ? 3.5 : 4),
      form: clamp(roundHalf(1 - formRule), 0, 1),
      grammar: clamp(roundHalf(2 - grammarRule), 0, 2),
      vocab: 2
    };
    const publicIssues = issues.map(i => ({ id: i.id, trait: i.trait, message: i.message, deduction: i.deduction, why: '' }));
    return {
      score: clamp(roundHalf(traits.content + traits.form + traits.grammar + traits.vocab), 0, 9),
      traits, issues: publicIssues, joining_deduction: 0, irrelevant: false,
      marks: mergeMarks(ruleMarksOf(a, issues), []), ai: false
    };
  }

  const rawContent = clamp(Math.round(Number(ai.content)), 0, 4);
  const vocab = clamp(Math.round(Number(ai.vocab)), 0, 2);
  // Shortcut-mode uses one Content adjustment for structure/transition quality. Joining-word
  // fit is already part of that assessment, so the separate joining deduction is only for free-style answers.
  const shortcutDeduction = method ? clamp(roundHalf(hasNumber(ai.shortcut_deduction) ? Number(ai.shortcut_deduction) : 0.5), 0.5, 2) : 0;
  const joining = method ? 0 : (Number(ai.joining_deduction) >= 0.25 ? 0.5 : 0);
  const grammarAi = clamp(roundHalf(Number(ai.grammar_deduction) || 0), 0, 2);
  const irrelevant = ai.irrelevant === true || ai.irrelevant === 'true' || rawContent === 0;

  const contentRule = issues.filter(i => i.trait === 'content').reduce((n, i) => n + i.deduction, 0);
  const formRule = issues.filter(i => i.trait === 'form').reduce((n, i) => n + i.deduction, 0);
  const grammarRule = issues.filter(i => i.trait === 'grammar').reduce((n, i) => n + i.deduction, 0);

  const traits = {
    content: clamp(roundHalf(rawContent - contentRule - joining - shortcutDeduction), 0, method ? 3.5 : 4),
    form: clamp(roundHalf(1 - formRule), 0, 1),
    grammar: clamp(roundHalf(2 - grammarRule - grammarAi), 0, 2),
    vocab
  };

  // Explain the trait losses in the "To fix" list, using the same numbers as the trait rows.
  const contentDeficit = 4 - rawContent;
  if (contentDeficit > 0) {
    const msg = rawContent === 0 ? 'The answer is not related to the passage\'s main ideas.'
      : rawContent === 1 ? 'The answer is very vague and misses the passage\'s main ideas.'
      : rawContent === 2 ? 'The summary covers only some of the passage\'s main ideas.'
      : 'The summary covers most, but not all, of the passage\'s main ideas.';
    issues.push({ id: 'content', trait: 'content', message: msg, deduction: contentDeficit, why: '' });
  }
  const vocabDeficit = 2 - vocab;
  if (vocabDeficit > 0) {
    issues.push({
      id: 'vocab', trait: 'vocabulary',
      message: vocab === 1 ? 'Some word choices could be clearer or more precise.' : 'Word choice makes the answer harder to understand.',
      deduction: vocabDeficit, why: ''
    });
  }
  if (grammarAi > 0) issues.push({ id: 'grammar', trait: 'grammar', message: 'Some grammar, spelling or punctuation errors affect the score (see the highlighted words).', deduction: grammarAi, why: '' });

  let score = clamp(roundHalf(traits.content + traits.form + traits.grammar + traits.vocab), 0, 9);
  if (irrelevant && score > 2) {
    issues.push({ id: 'irrelevant', trait: 'cap', message: 'The answer is unrelated to the passage, so the total score is capped at 2/9.', deduction: roundHalf(score - 2), why: '' });
    score = 2;
  }

  const aiMarks = buildMarks(answer, ai.marks).filter(m => !overlapsAny(m, exactRangesOf(a)));
  const publicIssues = issues.map(i => ({ id: i.id, trait: i.trait, message: i.message, deduction: i.deduction, why: i.why || '' }));
  return {
    score, traits, issues: publicIssues, joining_deduction: joining, irrelevant,
    marks: mergeMarks(ruleMarksOf(a, issues), aiMarks), ai: true
  };
}

/* ───────────── the AI part ───────────── */
const SYSTEM = `You are a kind, encouraging PTE coach checking a "Summarize Written Text" answer. The student must write ONE sentence (about 50 to 70 words) that summarises the passage.

The server has already checked the answer by rules and gives you FACTS (word count, how the answer is split into parts, which parts match the passage exactly, and the rule problems already found). Treat the facts as correct.

IMPORTANT: Never judge, mention or teach any particular writing method or shortcut. Never tell the student to copy, join, shorten or change sentences from the passage. Never say whether sentences were copied from the passage or which sentences came from the passage. Students may copy from the passage, write their own words, or mix both, and all of that is fine. A valid paraphrase is fully acceptable and must never be penalised; when a paraphrase is accurate and natural, you may mention it as a strength in plain language, without talking about copying or method. In FACTS, a segment kind of "near" is a paraphrase, not an error.

Score these parts:
- content 0-4: 4 = covers all main ideas; 3 = most main ideas; 2 = at least one main idea or some relevant detail; 1 = vague, barely relevant or badly misread; 0 = unrelated to the passage. Judge only coverage and accuracy of the main ideas. Do not lower content for grammar, word count, joining-word fit, or whether wording is copied or paraphrased.
- vocab 0-2: overall word choice. Lifted passage wording is always acceptable; judge only the student's own word choices. Valid paraphrases are equally acceptable. A fully copied answer should normally get 2.
- grammar_deduction 0-2, in steps of 0.5: genuine grammar, spelling, punctuation, word-order, missing-word or extra-word slips in the student's own words and in how the student connects the parts. Text copied from the passage is always grammatically correct; never penalise it. The server already handles the final full stop, missing capitals, and a missing comma before a joining word: do NOT deduct for those again. Do not include style preferences. Use 0 for clean, 0.5 for one or two small slips, 1 for a few slips, and up to 2 for serious errors that make the sentence hard to read.
- shortcut_deduction: for mode "method", choose a value from 0.5, 1, 1.5 or 2. This is the server's automatic Content adjustment for that answer. Base it ONLY on how well the whole response is structured and how properly transition words are used: 0.5 = very good structure and transition words used correctly and logically throughout; 1 = good structure with a minor transition weakness; 1.5 = noticeable structural or transition problems; 2 = poor structure or missing/misused transitions. Do not subtract this yourself from content, and do not let it change your content score. For mode "fair", set it to 0.
- joining_deduction: for mode "fair", 0 normally and 0.5 only if a joining word clearly misuses the meaning (for example a contrast word between two ideas that add to each other). For mode "method", always set it to 0 because shortcut_deduction already accounts for transition-word accuracy. Do not use this for a missing joining word or a comma splice; judge those under grammar_deduction when they make the sentence ungrammatical. A semicolon is acceptable.
- irrelevant: true only if the answer has nothing to do with the passage. If true, content must be 0. Otherwise false.
- cap_exemptions: a list of server issue ids of the form "cap_N" where the capital letter is a proper noun, acronym or "I". Use an empty list if none.

FACTS includes rule issues the server will deduct from the score. Do not repeat or re-deduct them in your scores.

In BOTH modes give "marks": the real spelling, grammar and word-choice slips in words the student wrote themselves (never in text copied from the passage). "wrong" must be copied EXACTLY from the student's answer, using the shortest span (usually 1 to 3 words) and one slip per item, for example "These" and "gopd" separately in "These is a gopd fruit". "fix" is the replacement (empty string to delete). "why" is at most 15 words, simple and kind. Use "type" from: spelling, grammar, vocabulary, punctuation, word order, missing word, extra word. At most 12 items, in order of appearance, no overlaps. Do not report the final full stop, capital letters or a missing comma before a joining word (the server marks those itself). Do not list style preferences.

"strengths" should be short and kind. "suggestions" are short and kind and only about grammar, punctuation, word choice, clarity, structure, transition words or coverage of the passage's main ideas. If shortcut_deduction is above 0.5, include one suggestion about improving structure or transition words. Never mention a method or copying.
"better_version": one improved answer of about 50 to 70 words, one sentence. In mode "fair", improve the student's OWN sentence and keep their ideas. In mode "method", write a passage-based rewrite using better-chosen exact passage sentences joined into one sentence. Give only the improved answer, with no explanation of how it was made.
"summary": 1-2 encouraging sentences about the answer (if it is unrelated, say so plainly).

Write warm, short, simple English for non-native learners. Never invent text. Return ONLY JSON:
{"content":0,"vocab":0,"grammar_deduction":0,"shortcut_deduction":0.5,"joining_deduction":0,"irrelevant":false,"cap_exemptions":[],"marks":[{"wrong":"exact words","fix":"replacement","why":"short reason","type":"spelling"}],"strengths":["..."],"suggestions":["..."],"better_version":"...","summary":"..."}`;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    let redis;
    try { redis = L.getRedis(); } catch (e) { return res.status(500).json({ error: e.message }); }
    const student = await L.getStudent(req, redis);
    if (!student) return res.status(401).json({ error: 'Please log in again.', login: true });

    const b = req.body || {};
    const key = 'pte:prog:swt:' + student.username;
    const isDraft = b.draft === true;   // Give up at 00:00: save the answer as Not Submitted
    let passage = String((b.passage && b.passage.text) || '').slice(0, 6000);
    let title = String((b.passage && b.passage.title) || '').slice(0, 120);
    let passageId = String((b.passage && b.passage.id) || '').slice(0, 60);
    let answer = String(b.answer || '').trim().slice(0, 1500);
    let existing = null;
    const attemptId = String(b.attemptId || '').slice(0, 40);
    if (attemptId) {   // re-submit of an answer that was saved while the AI was unavailable
      existing = await L.findRecord(redis, key, attemptId);
      if (!existing) return res.status(404).json({ error: 'That saved answer was not found (it may have been deleted).' });
      if (existing.fb) {
        if (isDraft) return res.status(409).json({ error: 'This answer has already been checked, so it cannot be given up.', saved: true, status: 'done', attempt_id: existing.id });
        return res.status(200).json(Object.assign({}, existing.fb, { attempt_id: existing.id, saved: true, status: 'done' }));
      }
      passage = existing.passageText || ''; title = existing.passage || ''; passageId = existing.passageId || ''; answer = existing.text || '';
    }

    const newId = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    if (isDraft) {
      // Give up: no AI call and no daily AI quota used. The answer is kept as an
      // ungraded "Not Submitted" record and cannot be resumed or checked later.
      if (passage.length < 50) return res.status(400).json({ error: 'Passage missing.' });
      if (!answer) return res.status(400).json({ error: 'Nothing to save. Write an answer before giving up.' });
      const rec = {
        id: existing ? existing.id : newId,
        date: existing ? existing.date : new Date().toISOString(),
        passageId, passage: title, text: answer,
        words: wordsOf(answer).length, status: 'not_submitted'
      };
      let saved = false;
      try { await L.putRecord(redis, key, rec, existing ? existing.id : null, 300); saved = true; }
      catch (e) { console.error('[swt] draft save failed:', e && e.message || e); }
      if (!saved) return res.status(503).json({ error: 'Could not save your answer. Please try again.', saved: false });
      return res.status(200).json({ saved: true, status: 'not_submitted', attempt_id: rec.id });
    }

    if (passage.length < 50) return res.status(400).json({ error: 'Passage missing.' });
    if (wordsOf(answer).length < 3) return res.status(400).json({ error: 'Write your summary first.' });

    // When the AI cannot check the answer, it is saved to the student's account right away
    const pend = async (info, status) => {
      const rec = { id: existing ? existing.id : newId, date: existing ? existing.date : new Date().toISOString(), passageId, passage: title, passageText: passage, text: answer, words: wordsOf(answer).length, status: 'pending', reason: info.cause, retryAt: info.retryAt || null, lastTry: new Date().toISOString() };
      let saved = false;
      try { await L.putRecord(redis, key, rec, existing ? existing.id : null, 300); saved = true; }
      catch (e) { console.error('[swt] pending save failed:', e && e.message || e); }
      const result = { error: G.MESSAGES[info.cause], cause: info.cause, retryAt: info.retryAt || null, retryAfterSec: info.retryAfterSec || null, limit: DAILY_LIMIT, saved };
      if (saved) result.attempt_id = rec.id;
      return res.status(status).json(result);
    };

    const useKey = 'pte:fb:swt:' + student.username + ':' + new Date().toISOString().slice(0, 10);

    const a = analyze(passage, answer);
    let ai = null, aiDown = false, failInfo = { cause: 'key' };
    if (process.env.GEMINI_API_KEY) {
      let slot;
      try { slot = await L.reserveQuota(redis, useKey, DAILY_LIMIT, 86400); }
      catch (e) { return pend(G.failure('overloaded'), 503); }
      if (slot < 0) return pend(G.failure('student_cap'), 429);
      const refund = async () => { try { await L.refundQuota(redis, useKey); } catch (e) {} };
      const facts = {
        mode: a.mode,
        wordCount: a.wc,
        segments: a.segs.map(s => ({ text: s.text, kind: s.kind, joinerAfter: s.joiner, commaBeforeJoiner: s.comma })),
        ruleIssues: a.issues.map(i => ({ id: i.id, trait: i.trait, message: i.message, deduction: i.deduction, maybeExempt: !!i.maybeExempt }))
      };
      let out;
      try {
        out = await G.askGemini(JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: 'user', parts: [{ text: 'PASSAGE:\n' + passage + '\n\nSTUDENT ANSWER:\n' + answer + '\n\nFACTS:\n' + JSON.stringify(facts) }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3 }
        }), { thinking: process.env.SWT_THINKING || 'low' });
      } catch (e) {
        await refund();
        return pend(G.failure('overloaded'), 503);
      }
      if (AI.validSwt(out.json)) ai = out.json;
      else if (out.json) { aiDown = true; failInfo = G.failure('model'); await refund(); }
      else { aiDown = true; failInfo = out.busy ? out : { cause: 'key' }; await refund(); }
    } else aiDown = true;

    if (a.mode === 'fair' && !ai) return pend(failInfo, failInfo.cause === 'key' ? 500 : 503);   // saved; free-style answers need the AI

    const result = assess(a, ai, aiDown, answer);
    const fb = {
      mode: a.mode, score: result.score, wordCount: a.wc, ai: result.ai,
      strengths: strengthsOf(a).concat((ai ? AI.list(ai.strengths) : []).map(x => String(x).slice(0, 200)).slice(0, 3)),
      issues: result.issues,
      joining_deduction: result.joining_deduction,
      suggestions: (ai ? AI.list(ai.suggestions) : []).map(x => String(x).slice(0, 220)).slice(0, 4),
      traits: result.traits,
      better_version: String((ai && ai.better_version) || '').slice(0, 800),
      summary: String((ai && ai.summary) || (aiDown ? 'The AI was unavailable, so this is only the rule-based check (punctuation, form and word count).' : '')).slice(0, 400),
      answer_text: answer,
      marks: result.marks,
      irrelevant: result.irrelevant
    };
    if (aiDown && a.mode === 'method') fb.suggestions = a.issues.slice(0, 4).map(i => i.message);

    let saved = false;
    try {
      const rec = { id: existing ? existing.id : newId, date: existing ? existing.date : new Date().toISOString(), passageId, passage: title, text: answer, words: a.wc, score: fb.score, status: 'done', fb };
      await L.putRecord(redis, key, rec, existing ? existing.id : null, 300);
      saved = true;
      fb.attempt_id = rec.id;
    } catch (e) { console.error('[swt] save failed:', e && e.message || e); }
    fb.saved = saved;
    return res.status(200).json(fb);
  } catch (e) {
    return res.status(500).json({ error: 'Could not check the answer. Please try again.' });
  }
};
module.exports.analyze = analyze;
module.exports.assess = assess;
