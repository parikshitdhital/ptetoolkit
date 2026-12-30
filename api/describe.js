const L = require('./_lib.js');
const SECTIONS = 'pte:di:sections';   // JSON array of { label, sentences: [text] }
const META = 'pte:di:imgmeta';        // hash: id -> { id, title, created }
const DATA = 'pte:di:imgdata';        // hash: id -> data URL (compressed image)
const CATS = 'pte:di:cats';           // JSON array of { id, name } - the image types students can pick from
const DEFAULT_CATS = [
  { id: 'bar', name: 'Bar graph' }, { id: 'line', name: 'Line graph' }, { id: 'map', name: 'Map' },
  { id: 'table', name: 'Table' }, { id: 'process', name: 'Process diagram / flowchart' },
  { id: 'picture', name: 'Pictures / diagrams' }, { id: 'pie', name: 'Pie chart' }, { id: 'pyramid', name: 'Pyramid' },
];
const MAX_CATS = 20;
const MAX_IMG = 450000;               // characters of data URL (images are shrunk in the browser first)

function cleanSections(input) {
  if (!Array.isArray(input) || !input.length || input.length > 10) return null;
  const out = [];
  for (const s of input) {
    const label = String((s && s.label) || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const sentences = (Array.isArray(s && s.sentences) ? s.sentences : [])
      .map(x => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 60);
    if (!label) return null;
    out.push({ label, sentences });
  }
  return out;
}

function cleanCats(input) {
  if (!Array.isArray(input) || input.length > MAX_CATS) return null;
  const out = [], names = new Set();
  for (const c of input) {
    const name = String((c && c.name) || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return null;
    if (names.has(name.toLowerCase())) return { dup: name };
    names.add(name.toLowerCase());
    let id = String((c && c.id) || '');
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id) || out.some(x => x.id === id)) id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + out.length;
    out.push({ id, name });
  }
  return out;
}

// Images whose category no longer exists become "uncategorised" (they are never deleted)
async function fixOrphans(redis, cats) {
  const ids = new Set(cats.map(c => c.id));
  const meta = (await redis.hgetall(META)) || {};
  const fix = {};
  Object.values(meta).forEach(m => { if (m && m.cat && !ids.has(m.cat)) fix[m.id] = Object.assign({}, m, { cat: '' }); });
  if (Object.keys(fix).length) await redis.hset(META, fix);
}

module.exports = async (req, res) => {
  try {
    const redis = L.getRedis();

    // ---------- public reads (students need these) ----------
    if (req.method === 'GET') {
      if (req.query.img) {  // the picture itself
        const d = await redis.hget(DATA, String(req.query.img));
        const m = typeof d === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(d);
        if (!m) return res.status(404).json({ error: 'Image not found' });
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.statusCode = 200;
        return res.end(Buffer.from(m[2], 'base64'));
      }
      const sections = (await redis.get(SECTIONS)) || [];
      const meta = (await redis.hgetall(META)) || {};
      const images = Object.values(meta).sort((a, b) => String(a.created).localeCompare(String(b.created)))
        .map(i => ({ id: i.id, title: i.title || '', cat: i.cat || '' }));
      const storedCats = await redis.get(CATS);
      const cats = Array.isArray(storedCats) ? storedCats : DEFAULT_CATS;
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ sections, images, cats });
    }

    const currentCats = async () => { const c = await redis.get(CATS); return Array.isArray(c) ? c : DEFAULT_CATS; };
    const validCat = async v => { v = String(v || ''); return v && (await currentCats()).some(c => c.id === v) ? v : ''; };

    // ---------- everything below: owner only ----------
    const actor = await L.getActor(req, redis);
    if (!actor) return res.status(401).json({ error: 'Please log in again.', login: true });
    if (!L.canManageContent(actor)) return res.status(403).json({ error: 'Not allowed' });
    const b = req.body || {};

    if (req.method === 'POST') {
      if (b.action === 'sections_save') {
        const clean = cleanSections(b.sections);
        if (!clean) return res.status(400).json({ error: 'Each section needs a name, and there can be 1-10 sections.' });
        await redis.set(SECTIONS, clean);
        return res.status(200).json({ ok: true, sections: clean });
      }
      if (b.action === 'sections_reset') {
        await redis.del(SECTIONS);
        return res.status(200).json({ ok: true });
      }
      if (b.action === 'cats_save' || b.action === 'cats_reset') {
        const clean = b.action === 'cats_reset' ? DEFAULT_CATS : cleanCats(b.cats);
        if (!clean) return res.status(400).json({ error: 'Each category needs a name (up to ' + MAX_CATS + ' categories).' });
        if (clean.dup) return res.status(400).json({ error: 'Two categories are both called "' + clean.dup + '". Please use different names.' });
        await redis.set(CATS, clean);
        await fixOrphans(redis, clean);
        return res.status(200).json({ ok: true, cats: clean });
      }
      if (b.action === 'image_add') {
        const data = String(b.data || '');
        if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) return res.status(400).json({ error: 'That is not a valid image.' });
        if (data.length > MAX_IMG) return res.status(400).json({ error: 'Image is too large even after shrinking. Try a smaller picture.' });
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await redis.hset(DATA, { [id]: data });
        await redis.hset(META, { [id]: { id, title: String(b.title || '').trim().slice(0, 80), cat: await validCat(b.cat), created: new Date().toISOString() } });
        return res.status(200).json({ ok: true, id });
      }
      if (b.action === 'image_edit') {
        const m = await redis.hget(META, String(b.id || ''));
        if (!m) return res.status(404).json({ error: 'Image not found' });
        const upd = {};
        if (b.title !== undefined) upd.title = String(b.title || '').trim().slice(0, 80);
        if (b.cat !== undefined) upd.cat = await validCat(b.cat);
        await redis.hset(META, { [m.id]: Object.assign({}, m, upd) });
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }

    if (req.method === 'DELETE') {
      const id = String(req.query.img || '');
      if (!id) return res.status(400).json({ error: 'No image id' });
      await redis.hdel(META, id);
      await redis.hdel(DATA, id);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Server error' });
  }
};
