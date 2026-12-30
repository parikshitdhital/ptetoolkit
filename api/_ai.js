// Shared shape checks for AI JSON responses. These do not attempt to grade;
// they only separate usable model output from malformed output that should be
// retried later as a pending attempt.
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = v => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));
const list = v => Array.isArray(v) ? v : [];

function validEssay(json) {
  if (!isObject(json) || !isObject(json.criteria) || !Array.isArray(json.paragraphs) || !json.paragraphs.length) return false;
  const traits = ['content', 'dsc', 'grammar', 'glr', 'vocab', 'spelling'].every(k => isObject(json.criteria[k]) && isNum(json.criteria[k].score));
  const paragraph = json.paragraphs.some(p => isObject(p) && typeof p.name === 'string' && p.name.trim());
  return traits && paragraph;
}

function validSegment(json) {
  if (!isObject(json) || !Array.isArray(json.checklist) || !isObject(json.better)) return false;
  const checklist = json.checklist.some(c => isObject(c) && typeof c.item === 'string' && c.item.trim());
  const alternatives = ['good', 'better', 'ideal'].some(k =>
    Array.isArray(json.better[k]) && json.better[k].some(x => typeof x === 'string' && x.trim()));
  return checklist && alternatives;
}

function validSwt(json) {
  return isObject(json) && isNum(json.content) && isNum(json.vocab);
}

module.exports = { validEssay, validSegment, validSwt, list };
