// The Sponsor Domain — admin function: list sign-ups, approve, reject, remove.
// Settings (Netlify → Site configuration → Environment variables):
//   NETLIFY_TOKEN   Netlify personal access token (reads form submissions)
//   GITHUB_TOKEN    GitHub fine-grained token with Contents: read & write on this repo
//   STRIPE_KEY      optional: Stripe restricted key with Checkout Sessions: read (shows "Paid")
import crypto from 'node:crypto';

const SITE = 'thesponsordomain.netlify.app';
const REPO = 'marcushnz/thesponsordomain.com';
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

async function github(path, opts = {}) {
  const res = await fetch('https://api.github.com/repos/' + REPO + path, {
    ...opts,
    headers: {
      Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'thesponsordomain-admin',
      ...(opts.headers || {})
    }
  });
  if (res.status === 404 && (!opts.method || opts.method === 'GET')) return null;
  if (!res.ok) throw new Error('GitHub ' + res.status + ': ' + (await res.text()).slice(0, 200));
  return res.json();
}

async function readListings() {
  const f = await github('/contents/listings.json?ref=main');
  if (!f) return { list: [], sha: undefined };
  const text = Buffer.from(f.content, 'base64').toString('utf8');
  let list = [];
  try { list = JSON.parse(text); } catch (e) { throw new Error('listings.json is not valid JSON'); }
  return { list: Array.isArray(list) ? list : [], sha: f.sha };
}

async function writeListings(list, sha, message) {
  const content = Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64');
  await github('/contents/listings.json', {
    method: 'PUT', body: JSON.stringify({ message, content, sha, branch: 'main' })
  });
}

async function listingSubmissions() {
  const forms = await netlify('/sites/' + SITE + '/forms');
  const form = (forms || []).find((f) => f.name === FORM_NAME);
  if (!form) return [];
  return (await netlify('/forms/' + form.id + '/submissions?per_page=100')) || [];
}

async function paidIds() {
  if (!process.env.STRIPE_KEY) return null;
  const ids = new Set();
  let url = 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete';
  for (let page = 0; page < 5 && url; page++) {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + process.env.STRIPE_KEY } });
    if (!res.ok) return null;
    const body = await res.json();
    for (const s of body.data || []) if (s.client_reference_id && s.payment_status === 'paid') ids.add(s.client_reference_id);
    url = body.has_more && body.data.length
      ? 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete&starting_after=' + body.data[body.data.length - 1].id
      : null;
  }
  return ids;
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const listingId = (sub) => clean(sub.data?.listing_id, 80).replace(/[^a-zA-Z0-9_-]/g, '');

function photoOf(sub) {
  const p = sub.data?.photo;
  if (!p) return null;
  if (typeof p === 'string') return p.startsWith('http') ? { url: p, filename: p } : null;
  return p.url ? { url: p.url, filename: p.filename || '' } : null;
}

async function geocode(place) {
  try {
    const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(place), {
      headers: { 'User-Agent': 'thesponsordomain.com admin (one lookup per approval)' }
    });
    const r = await res.json();
    if (r && r[0]) return { lat: Math.round(Number(r[0].lat) * 1e4) / 1e4, lng: Math.round(Number(r[0].lon) * 1e4) / 1e4 };
  } catch (e) { /* no pin if lookup fails */ }
  return null;
}

async function savePhoto(id, photo) {
  try {
    const res = await fetch(photo.url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return null;
    const path = 'photos/' + id + '.' + ext;
    const existing = await github('/contents/' + path + '?ref=main');
    await github('/contents/' + path, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Photo for ' + id, content: buf.toString('base64'), branch: 'main', sha: existing?.sha })
    });
    return '/' + path;
  } catch (e) { return null; }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  let body;
  try { body = await req.json(); } catch (e) { return json(400, { error: 'Bad request' }); }
  if (!keyOk(body.key)) return json(401, { error: 'This admin link is not valid' });
  const missing = ['NETLIFY_TOKEN', 'GITHUB_TOKEN'].filter((k) => !process.env[k]);
  if (missing.length) return json(500, { error: 'Missing settings in Netlify: ' + missing.join(', ') });

  try {
    if (body.action === 'list') {
      const [subs, { list }, paid] = await Promise.all([listingSubmissions(), readListings(), paidIds()]);
      const live = new Set(list.map((l) => l.id));
      return json(200, {
        stripe: paid !== null,
        submissions: subs.map((s) => {
          const id = listingId(s);
          return {
            sid: s.id, id, received: s.created_at, live: live.has(id),
            paid: paid === null ? null : paid.has(id),
            photo: photoOf(s)?.url || null,
            data: {
              name: s.data?.name, region: s.data?.region, category: s.data?.category, about: s.data?.about,
              seeking: s.data?.seeking, offering: s.data?.offering, public_contact: s.data?.public_contact,
              email: s.data?.email, website: s.data?.website
            }
          };
        }),
        live: list.map((l) => ({ id: l.id, name: l.name, region: l.region, expires: l.expires }))
      });
    }

    if (body.action === 'approve') {
      const subs = await listingSubmissions();
      const sub = subs.find((s) => s.id === body.sid);
      if (!sub) return json(404, { error: 'Submission not found' });
      const id = listingId(sub);
      if (!id) return json(400, { error: 'This submission has no listing ID' });
      const { list, sha } = await readListings();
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
      const pin = region ? await geocode(region) : null;
      if (pin) Object.assign(entry, pin);
      const photo = photoOf(sub);
      if (photo) { const p = await savePhoto(id, photo); if (p) entry.photo = p; }
      const exp = new Date(); exp.setFullYear(exp.getFullYear() + 1);
      entry.expires = exp.toISOString().slice(0, 10);

      list.push(entry);
      await writeListings(list, sha, 'Approve listing: ' + entry.name);
      return json(200, { ok: true, pin: !!pin, photo: !!entry.photo });
    }

    if (body.action === 'remove') {
      const id = clean(body.id, 80);
      const { list, sha } = await readListings();
      const next = list.filter((l) => l.id !== id);
      if (next.length === list.length) return json(404, { error: 'Not on the site' });
      await writeListings(next, sha, 'Remove listing: ' + id);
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
// The Sponsor Domain — admin function: list sign-ups, approve, reject, remove.
// Settings (Netlify → Site configuration → Environment variables):
//   NETLIFY_TOKEN   Netlify personal access token (reads form submissions)
//   GITHUB_TOKEN    GitHub fine-grained token with Contents: read & write on this repo
//   STRIPE_KEY      optional: Stripe restricted key with Checkout Sessions: read (shows "Paid")
import crypto from 'node:crypto';

const SITE = 'thesponsordomain.netlify.app';
const REPO = 'marcushnz/thesponsordomain.com';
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

async function github(path, opts = {}) {
  const res = await fetch('https://api.github.com/repos/' + REPO + path, {
    ...opts,
    headers: {
      Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'thesponsordomain-admin',
      ...(opts.headers || {})
    }
  });
  if (res.status === 404 && (!opts.method || opts.method === 'GET')) return null;
  if (!res.ok) throw new Error('GitHub ' + res.status + ': ' + (await res.text()).slice(0, 200));
  return res.json();
}

async function readListings() {
  const f = await github('/contents/listings.json?ref=main');
  if (!f) return { list: [], sha: undefined };
  const text = Buffer.from(f.content, 'base64').toString('utf8');
  let list = [];
  try { list = JSON.parse(text); } catch (e) { throw new Error('listings.json is not valid JSON'); }
  return { list: Array.isArray(list) ? list : [], sha: f.sha };
}

async function writeListings(list, sha, message) {
  const content = Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64');
  await github('/contents/listings.json', {
    method: 'PUT', body: JSON.stringify({ message, content, sha, branch: 'main' })
  });
}

async function listingSubmissions() {
  const forms = await netlify('/sites/' + SITE + '/forms');
  const form = (forms || []).find((f) => f.name === FORM_NAME);
  if (!form) return [];
  return (await netlify('/forms/' + form.id + '/submissions?per_page=100')) || [];
}

async function paidIds() {
  if (!process.env.STRIPE_KEY) return null;
  const ids = new Set();
  let url = 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete';
  for (let page = 0; page < 5 && url; page++) {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + process.env.STRIPE_KEY } });
    if (!res.ok) return null;
    const body = await res.json();
    for (const s of body.data || []) if (s.client_reference_id && s.payment_status === 'paid') ids.add(s.client_reference_id);
    url = body.has_more && body.data.length
      ? 'https://api.stripe.com/v1/checkout/sessions?limit=100&status=complete&starting_after=' + body.data[body.data.length - 1].id
      : null;
  }
  return ids;
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const listingId = (sub) => clean(sub.data?.listing_id, 80).replace(/[^a-zA-Z0-9_-]/g, '');

function photoOf(sub) {
  const p = sub.data?.photo;
  if (!p) return null;
  if (typeof p === 'string') return p.startsWith('http') ? { url: p, filename: p } : null;
  return p.url ? { url: p.url, filename: p.filename || '' } : null;
}

async function geocode(place) {
  try {
    const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(place), {
      headers: { 'User-Agent': 'thesponsordomain.com admin (one lookup per approval)' }
    });
    const r = await res.json();
    if (r && r[0]) return { lat: Math.round(Number(r[0].lat) * 1e4) / 1e4, lng: Math.round(Number(r[0].lon) * 1e4) / 1e4 };
  } catch (e) { /* no pin if lookup fails */ }
  return null;
}

async function savePhoto(id, photo) {
  try {
    const res = await fetch(photo.url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return null;
    const path = 'photos/' + id + '.' + ext;
    const existing = await github('/contents/' + path + '?ref=main');
    await github('/contents/' + path, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Photo for ' + id, content: buf.toString('base64'), branch: 'main', sha: existing?.sha })
    });
    return '/' + path;
  } catch (e) { return null; }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  let body;
  try { body = await req.json(); } catch (e) { return json(400, { error: 'Bad request' }); }
  if (!keyOk(body.key)) return json(401, { error: 'This admin link is not valid' });
  const missing = ['NETLIFY_TOKEN', 'GITHUB_TOKEN'].filter((k) => !process.env[k]);
  if (missing.length) return json(500, { error: 'Missing settings in Netlify: ' + missing.join(', ') });

  try {
    if (body.action === 'list') {
      const [subs, { list }, paid] = await Promise.all([listingSubmissions(), readListings(), paidIds()]);
      const live = new Set(list.map((l) => l.id));
      return json(200, {
        stripe: paid !== null,
        submissions: subs.map((s) => {
          const id = listingId(s);
          return {
            sid: s.id, id, received: s.created_at, live: live.has(id),
            paid: paid === null ? null : paid.has(id),
            photo: photoOf(s)?.url || null,
            data: {
              name: s.data?.name, region: s.data?.region, category: s.data?.category, about: s.data?.about,
              seeking: s.data?.seeking, offering: s.data?.offering, public_contact: s.data?.public_contact,
              email: s.data?.email, website: s.data?.website
            }
          };
        }),
        live: list.map((l) => ({ id: l.id, name: l.name, region: l.region, expires: l.expires }))
      });
    }

    if (body.action === 'approve') {
      const subs = await listingSubmissions();
      const sub = subs.find((s) => s.id === body.sid);
      if (!sub) return json(404, { error: 'Submission not found' });
      const id = listingId(sub);
      if (!id) return json(400, { error: 'This submission has no listing ID' });
      const { list, sha } = await readListings();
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
      const pin = region ? await geocode(region) : null;
      if (pin) Object.assign(entry, pin);
      const photo = photoOf(sub);
      if (photo) { const p = await savePhoto(id, photo); if (p) entry.photo = p; }
      const exp = new Date(); exp.setFullYear(exp.getFullYear() + 1);
      entry.expires = exp.toISOString().slice(0, 10);

      list.push(entry);
      await writeListings(list, sha, 'Approve listing: ' + entry.name);
      return json(200, { ok: true, pin: !!pin, photo: !!entry.photo });
    }

    if (body.action === 'remove') {
      const id = clean(body.id, 80);
      const { list, sha } = await readListings();
      const next = list.filter((l) => l.id !== id);
      if (next.length === list.length) return json(404, { error: 'Not on the site' });
      await writeListings(next, sha, 'Remove listing: ' + id);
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
