// The Sponsor Domain — admin function: list sign-ups, approve, reject, remove.
// Approved listings and photos are kept in private Netlify Blobs storage (not on GitHub).
// Settings (Netlify → Site configuration → Environment variables):
//   NETLIFY_TOKEN   Netlify personal access token (reads form submissions)
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const SITE = 'thesponsordomain.netlify.app';
const FORM_NAME = 'listing';
// Only the SHA-256 hash of the private admin key is stored here; the key itself is in the admin link.
const ADMIN_KEY_HASH = 'bbc675a245e6cb0382e220353b96522975ab21a9698d39819e77d53e25bf1d5c';
const CATEGORIES = ['Athletes & teams', 'Events & community', 'Creators', 'Students & researchers'];

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

function keyOk(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = Buffer.from(ADMIN_KEY_HASH, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function netlify(path, opts = {}) {
  const res = await fetch('https://api.netlify.com/api/v1' + path, {
    ...opts, headers: { Authorization: 'Bearer ' + process.env.NETLIFY_TOKEN, ...(opts.headers || {}) }
  });
  if (!res.ok) throw new Error('Netlify ' + res.status + ' on ' + path);
  return res.status === 204 ? null : res.json();
}

const listingsStore = () => getStore({ name: 'listings', consistency: 'strong' });
const photoStore = () => getStore({ name: 'photos', consistency: 'strong' });

async function readListings() {
  const data = await listingsStore().get('all', { type: 'json' });
  return { list: Array.isArray(data) ? data : [] };
}

async function writeListings(list) {
  await listingsStore().setJSON('all', list);
}

async function listingSubmissions() {
  const forms = await netlify('/sites/' + SITE + '/forms');
  const form = (forms || []).find((f) => f.name === FORM_NAME);
  if (!form) return [];
  return (await netlify('/forms/' + form.id + '/submissions?per_page=100')) || [];
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const listingId = (sub) => clean(sub.data?.listing_id, 80).replace(/[^a-zA-Z0-9_-]/g, '');

function photoOf(sub) {
  const p = sub.data?.photo;
  if (!p) return null;
  // Only accept a real file uploaded through the form. A plain web address typed into the
  // field (e.g. by a spam bot) is ignored, so approval never fetches an arbitrary URL.
  if (typeof p !== 'object' || !p.url || !p.filename) return null;
  try { if (new URL(p.url).protocol !== 'https:') return null; } catch (e) { return null; }
  return { url: p.url, filename: p.filename };
}

async function geocode(place) {
  try {
    const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(place), {
      headers: { 'User-Agent': 'thesponsordomain.com admin (one lookup per approval)' }
    });
    const r = await res.json();
    // Rounded to 2 decimal places (about 1 km) so a pin never points at a house
    if (r && r[0]) return { lat: Math.round(Number(r[0].lat) * 100) / 100, lng: Math.round(Number(r[0].lon) * 100) / 100 };
  } catch (e) { /* no pin if lookup fails */ }
  return null;
}

async function savePhoto(id, photo) {
  try {
    const res = await fetch(photo.url, { redirect: 'follow' });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 5 * 1024 * 1024) return null;
    await photoStore().set(id, buf, { metadata: { type } });
    return '/api/photo/' + id;
  } catch (e) { return null; }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  let body;
  try { body = await req.json(); } catch (e) { return json(400, { error: 'Bad request' }); }
  if (!keyOk(body.key)) return json(401, { error: 'This admin link is not valid' });
  const missing = ['NETLIFY_TOKEN'].filter((k) => !process.env[k]);
  if (missing.length) return json(500, { error: 'Missing settings in Netlify: ' + missing.join(', ') });

  try {
    if (body.action === 'list') {
      const [subs, { list }] = await Promise.all([listingSubmissions(), readListings()]);
      const live = new Set(list.map((l) => l.id));
      return json(200, {
        submissions: subs.map((s) => {
          const id = listingId(s);
          return {
            sid: s.id, id, received: s.created_at, live: live.has(id),
            under18: s.data?.under18 === 'Yes',
            photo: photoOf(s)?.url || null,
            data: {
              name: s.data?.name, region: s.data?.region, category: s.data?.category, about: s.data?.about,
              seeking: s.data?.seeking, offering: s.data?.offering, public_contact: s.data?.public_contact,
              email: s.data?.email, website: s.data?.website,
              parent_name: s.data?.parent_name, parent_email: s.data?.parent_email
            }
          };
        }),
        live: list.map((l) => ({ id: l.id, name: l.name, region: l.region, expires: l.expires, under18: !!l.under18 }))
      });
    }

    if (body.action === 'approve') {
      const subs = await listingSubmissions();
      const sub = subs.find((s) => s.id === body.sid);
      if (!sub) return json(404, { error: 'Submission not found' });
      const id = listingId(sub);
      if (!id) return json(400, { error: 'This submission has no listing ID' });
      const { list } = await readListings();
      if (list.some((l) => l.id === id)) return json(200, { ok: true, note: 'Already on the site' });

      const d = sub.data || {};
      const region = clean(d.region, 80);
      const entry = {
        id,
        name: clean(d.name, 80),
        region,
        category: CATEGORIES.includes(d.category) ? d.category : 'Athletes & teams',
        about: clean(d.about, 1200),
        seeking: clean(d.seeking, 120),
        offering: clean(d.offering, 160),
        public_contact: clean(d.public_contact, 120)
      };
      const web = clean(d.website, 300);
      if (/^https?:\/\//i.test(web)) entry.website = web;
      const minor = d.under18 === 'Yes';
      if (minor) entry.under18 = true; // private flag: never sent to the public site
      // No map pin at all for under-18 listings
      const pin = region && !minor ? await geocode(region) : null;
      if (pin) Object.assign(entry, pin);
      const photo = photoOf(sub);
      if (photo) { const p = await savePhoto(id, photo); if (p) entry.photo = p; }
      const exp = new Date(); exp.setFullYear(exp.getFullYear() + 1);
      entry.expires = exp.toISOString().slice(0, 10);

      list.push(entry);
      await writeListings(list);
      return json(200, { ok: true, pin: !!pin, photo: !!entry.photo });
    }

    if (body.action === 'remove') {
      const id = clean(body.id, 80);
      const { list } = await readListings();
      const next = list.filter((l) => l.id !== id);
      if (next.length === list.length) return json(404, { error: 'Not on the site' });
      await writeListings(next);
      try { await photoStore().delete(id); } catch (e) { /* no photo */ }
      // Also delete the original sign-up so it doesn't reappear under "Waiting for approval"
      try {
        const subs = await listingSubmissions();
        for (const s of subs) if (listingId(s) === id) await netlify('/submissions/' + encodeURIComponent(s.id), { method: 'DELETE' });
      } catch (e) { /* listing is already off the site */ }
      return json(200, { ok: true });
    }

    if (body.action === 'reject') {
      await netlify('/submissions/' + encodeURIComponent(clean(body.sid, 60)), { method: 'DELETE' });
      return json(200, { ok: true });
    }

    return json(400, { error: 'Unknown action' });
  } catch (e) {
    return json(500, { error: String(e.message || e) });
  }
};

export const config = { path: '/api/admin' };
