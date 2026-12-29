const L = require('./_lib.js');

// Which tools can store teacher-managed items, and what fields each item may have
const TOOLS = {
  swt: { title: { max: 100 }, text: { max: 6000, required: true } },   // Summarize Written Text passages
  // Template chunks shown in the slide-up page of the Summarize Written Text screen: [square brackets] mark the blanks
  swtt: {
    title:   { max: 60,  required: true, line: true },
    text:    { max: 300, required: true, line: true },
    example: { max: 600, line: true },
  },
  // Reading drills: the owner's own questions (kind q) and exam paragraphs (kind p).
  // ref = id of a built-in one that this replaces; off = 1 hides that built-in one.
  drill: {
    topic:   { max: 3,    required: true },
    kind:    { max: 1,    required: true },
    level:   { int: [1, 3], required: true },
    cat:     { max: 20 },
    text:    { max: 1200, required: true, line: true },
    options: { max: 200,  line: true },
    subject: { max: 120,  line: true },
    note:    { max: 120,  line: true },
    ref:     { max: 40 },
    off:     { max: 1 },
  },
  guide: { topic: { max: 3, required: true }, text: { max: 150000, required: true } },   // the owner's edited study guides
  // Collocations added by teachers (they are shown together with the built-in ones).
  // cat = index of the type in the Collocations page's CATS list (0-5)
  coll: {
    stem:    { max: 40,  required: true, line: true, quotes: true },
    answer:  { max: 40,  required: true, line: true, quotes: true },
    cat:     { int: [0, 5], required: true },
    example: { max: 300, required: true, line: true },
    meaning: { max: 150, required: true, line: true },
    ref:     { max: 100 },   // key of the built-in collocation this changes
    off:     { max: 1 },     // 1 = hide that built-in one
  },
};
// Fill-in-the-blank passages: each blank is written {answer|wrong|wrong}
TOOLS.collp = { topic: { max: 80, required: true, line: true }, text: { max: 3000, required: true, line: true }, ref: { max: 80 }, off: { max: 1 } };
const LIMITS = { collp: 200, swt: 300, coll: 1500, swtt: 30, drill: 800, guide: 4 };
const REQ_MSG = { coll: 'Please fill in every field and choose a type.' };
const key = t => 'pte:content:' + t;

function clean(tool, input) {
  const out = {};
  for (const [f, rule] of Object.entries(TOOLS[tool])) {
    if (rule.int) {  // a whole number inside a range
      const n = parseInt(input && input[f], 10);
      if (!(n >= rule.int[0] && n <= rule.int[1])) return null;
      out[f] = n;
      continue;
    }
    let v = String((input && input[f]) || '');
    if (rule.line) v = v.replace(/[<>]/g, '').replace(/\s+/g, ' ');
    if (rule.quotes) v = v.replace(/'/g, '\u2019').replace(/["`\\]/g, '');  // keeps the quiz buttons working
    v = v.trim().slice(0, rule.max);
    if (rule.required && !v) return null;
    out[f] = v;
  }
  return out;
}

const isDup = (list, c) => !c.off && list.some(x => !x.off && String(x.stem).toLowerCase() === c.stem.toLowerCase() && String(x.answer).toLowerCase() === c.answer.toLowerCase());

module.exports = async (req, res) => {
  try {
    const redis = L.getRedis();
    const tool = String(req.query.tool || (req.body && req.body.tool) || '');
    if (!TOOLS[tool]) return res.status(400).json({ error: 'Unknown tool' });

    let list = (await redis.get(key(tool))) || [];

    if (req.method === 'GET') {  // students read the list
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ items: list });
    }

    const actor = await L.getActor(req, redis);
    if (!actor) return res.status(401).json({ error: 'Please log in again.', login: true });
    if (!L.canManageContent(actor)) return res.status(403).json({ error: 'Not allowed' });
    const b = req.body || {};

    if (req.method === 'POST') {  // add one ({item}) or many ({items}, used for the one-time import)
      const incoming = Array.isArray(b.items) ? b.items : [b.item];
      const cleaned = incoming.map(i => clean(tool, i));
      if (!cleaned.length || cleaned.includes(null)) return res.status(400).json({ error: REQ_MSG[tool] || 'Please fill in the required text.' });
      if (list.length + cleaned.length > LIMITS[tool]) return res.status(400).json({ error: 'Too many items (limit ' + LIMITS[tool] + ').' });
      if (tool === 'coll' && cleaned.some((c, i) => isDup(list.concat(cleaned.slice(0, i)), c))) return res.status(400).json({ error: 'That collocation is already in your list.' });
      cleaned.forEach((c, i) => list.push(Object.assign({ id: Date.now().toString(36) + i + Math.random().toString(36).slice(2, 5), created: new Date().toISOString() }, c)));
      await redis.set(key(tool), list);
      return res.status(200).json({ items: list });
    }

    if (req.method === 'PUT') {
      const c = clean(tool, b.item);
      if (!c) return res.status(400).json({ error: REQ_MSG[tool] || 'Please fill in the required text.' });
      const i = list.findIndex(x => x.id === b.id);
      if (i < 0) return res.status(404).json({ error: 'Item not found' });
      if (tool === 'coll' && isDup(list.filter(x => x.id !== b.id), c)) return res.status(400).json({ error: 'That collocation is already in your list.' });
      list[i] = Object.assign({}, list[i], c);
      await redis.set(key(tool), list);
      return res.status(200).json({ items: list });
    }

    if (req.method === 'DELETE') {
      list = list.filter(x => x.id !== req.query.id);
      await redis.set(key(tool), list);
      return res.status(200).json({ items: list });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Server error' });
  }
};
