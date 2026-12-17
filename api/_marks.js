// Shared helper: keeps only AI-reported mistakes that really appear in the student's text, as positions (start/end)
const MARK_TYPES = ['grammar', 'spelling', 'vocabulary', 'punctuation', 'word order', 'missing word', 'extra word'];
function buildMarks(essay, raw) {
  if (!Array.isArray(raw)) return [];
  const isWordChar = ch => !!ch && /[\p{L}\p{N}]/u.test(ch);
  const taken = [], out = [], lower = essay.toLowerCase();
  let cursor = 0;
  const free = (s, e) => !taken.some(t => s < t[1] && e > t[0]);
  const edgeOk = (hay, i, len) => !(isWordChar(hay[i]) && isWordChar(hay[i - 1])) && !(isWordChar(hay[i + len - 1]) && isWordChar(hay[i + len]));   // never match inside another word
  const find = (hay, needle, from) => {
    let i = hay.indexOf(needle, from);
    while (i !== -1 && !(free(i, i + needle.length) && edgeOk(hay, i, needle.length))) i = hay.indexOf(needle, i + 1);
    return i;
  };
  for (const m of raw.slice(0, 80)) {
    const wrong = String((m && m.wrong) || '').trim();
    if (!wrong || wrong.length > 120) continue;
    const fix = String((m && m.fix) || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160);
    if (fix === wrong) continue;
    let i = find(essay, wrong, cursor);
    if (i === -1) i = find(essay, wrong, 0);
    if (i === -1) { const lw = wrong.toLowerCase(); i = find(lower, lw, cursor); if (i === -1) i = find(lower, lw, 0); }
    if (i === -1) continue;
    taken.push([i, i + wrong.length]); cursor = i + wrong.length;
    const type = String((m && m.type) || '').toLowerCase().trim();
    out.push({ s: i, e: i + wrong.length, fix, why: String((m && m.why) || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 160), type: MARK_TYPES.includes(type) ? type : 'mistake' });
  }
  return out.sort((a, b) => a.s - b.s).slice(0, 40);
}

module.exports = { buildMarks };
