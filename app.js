/* The Sponsor Domain — site script
 *
 * ONE THING TO SET: paste your Stripe Payment Link below (Stripe dashboard →
 * Payment Links → your US$10 listing product → Copy link).
 */
const STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/8x27sKgBbaL94Hg5h99Ve01';

const CATEGORIES = ['Athletes & teams', 'Events & community', 'Creators', 'Students & researchers'];
const TINTS = { 'Athletes & teams': '#0F6B4B', 'Events & community': '#C77D12', 'Creators': '#15171A', 'Students & researchers': '#5B6BD6' };
const DRAFT_KEY = 'tsd-draft';

/* Approved listings and their photos are read straight from GitHub, so approving a
 * sponsee (editing listings.json or adding a photo) needs no Netlify deploy and uses
 * no Netlify credits. New listings appear within about 5 minutes. */
const DATA_BASE = 'https://raw.githubusercontent.com/marcushnz/thesponsordomain.com/main/';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const slugify = (s) => String(s || 'listing').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'listing';

function readDraft() {
  try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; }
}
function writeDraft(d) {
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* private mode: preview just shows less */ }
}

function safeUrl(u) {
  try { const url = new URL(u); return (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : ''; } catch (e) { return ''; }
}

function photoUrl(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  const m = s.match(/^\/?(photos\/[A-Za-z0-9._-]+)$/);
  if (m) return DATA_BASE + m[1];
  return safeUrl(s);
}

function avatarHtml(l, cls = 'avatar') {
  const tint = TINTS[l.category] || '#0F6B4B';
  const img = photoUrl(l.photo);
  return img
    ? `<div class="${cls}" style="background:${tint}"><img src="${esc(img)}" alt=""></div>`
    : `<div class="${cls}" style="background:${tint}" aria-hidden="true">${esc(initials(l.name))}</div>`;
}

async function loadListings() {
  try {
    let data;
    try {
      // GitHub API: always up to date (raw.githubusercontent.com can serve a stale cached copy)
      const res = await fetch('https://api.github.com/repos/marcushnz/thesponsordomain.com/contents/listings.json?ref=main', { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!res.ok) throw new Error('GitHub API ' + res.status);
      data = await res.json();
    } catch (e0) { try {
      const res = await fetch(DATA_BASE + 'listings.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('GitHub ' + res.status);
      data = await res.json();
    } catch (e) {
      // Fallback: the copy published with the site
      const res = await fetch('/listings.json', { cache: 'no-store' });
      if (!res.ok) return [];
      data = await res.json();
    } }
    const today = new Date().toISOString().slice(0, 10);
    return (Array.isArray(data) ? data : []).filter((l) => !l.expires || l.expires >= today);
  } catch (e) { return []; }
}

/* ---------- Home: directory ---------- */
async function initDirectory() {
  const grid = $('#cards'), empty = $('#empty'), none = $('#no-match'), filters = $('#filters'), search = $('#q');
  if (!grid) return;
  const all = await loadListings();
  let cat = 'All';
  const params = new URLSearchParams(location.search);
  if (params.get('cat') && CATEGORIES.includes(params.get('cat'))) cat = params.get('cat');

  ['All', ...CATEGORIES].forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = c;
    b.setAttribute('aria-pressed', String(c === cat));
    b.addEventListener('click', () => { cat = c; filters.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x.textContent === c))); render(); });
    filters.appendChild(b);
  });
  search.addEventListener('input', render);

  // World map (Leaflet + OpenStreetMap). Listings need "lat" and "lng" to appear.
  let map = null, layer = null, fitted = false;
  if (window.L && $('#map')) {
    map = L.map('map', { worldCopyJump: true, scrollWheelZoom: false, minZoom: 2 }).setView([15, 150], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on('focus', () => map.scrollWheelZoom.enable());
    map.on('blur', () => map.scrollWheelZoom.disable());
  }
  function drawMap(shown) {
    if (!map) return;
    layer.clearLayers();
    const pts = [];
    shown.forEach((l) => {
      const lat = Number(l.lat), lng = Number(l.lng);
      if (!isFinite(lat) || !isFinite(lng) || l.lat === undefined || l.lng === undefined) return;
      pts.push([lat, lng]);
      L.circleMarker([lat, lng], { radius: 9, color: '#fff', weight: 2, fillColor: TINTS[l.category] || '#0F6B4B', fillOpacity: 1 })
        .bindTooltip(esc(l.name))
        .bindPopup(`<div class="pop"><h3>${esc(l.name)}</h3><p>${esc(l.region)} · ${esc(l.category)}</p>${l.seeking ? `<p>Seeking: ${esc(String(l.seeking).slice(0, 60))}</p>` : ''}<a href="/profile.html?id=${encodeURIComponent(l.id)}">View profile &amp; contact →</a></div>`)
        .addTo(layer);
    });
    $('#map-empty').classList.toggle('hidden', pts.length > 0);
    if (pts.length && !fitted) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 6 }); fitted = true; }
  }

  function render() {
    const q = search.value.trim().toLowerCase();
    const shown = all.filter((l) => (cat === 'All' || l.category === cat) &&
      (!q || [l.name, l.region, l.about, l.seeking, l.offering, l.category].join(' ').toLowerCase().includes(q)));
    empty.classList.toggle('hidden', all.length > 0);
    none.classList.toggle('hidden', all.length === 0 || shown.length > 0);
    grid.innerHTML = shown.map((l) => `
      <article class="card">
        <div class="card-head">${avatarHtml(l)}
          <div><h3>${esc(l.name)}</h3><p class="where">${esc(l.region)}</p></div>
        </div>
        <p>${esc(String(l.about || '').slice(0, 160))}${String(l.about || '').length > 160 ? '…' : ''}</p>
        <div class="tags"><span class="tag">${esc(l.category)}</span>${l.seeking ? `<span class="tag tag-amber">Seeking: ${esc(String(l.seeking).slice(0, 40))}</span>` : ''}</div>
        <a class="card-link" href="/profile.html?id=${encodeURIComponent(l.id)}">View profile &amp; contact →</a>
      </article>`).join('');
    drawMap(shown);
  }
  render();
}

/* ---------- List: the form ---------- */
function initListForm() {
  const form = $('#listing-form');
  if (!form) return;
  const idField = form.elements['listing_id'];
  form.addEventListener('submit', (e) => {
    const err = $('#form-error');
    if (!form.checkValidity()) { e.preventDefault(); form.reportValidity(); return; }
    err.classList.add('hidden');
    const f = form.elements;
    const id = slugify(f['name'].value) + '-' + Math.random().toString(36).slice(2, 6);
    idField.value = id;
    writeDraft({
      id, name: f['name'].value, region: f['region'].value, category: f['category'].value,
      about: f['about'].value, seeking: f['seeking'].value, offering: f['offering'].value,
      public_contact: f['public_contact'].value, website: f['website'].value, email: f['email'].value
    });
    // Netlify Forms takes the submission, then sends the browser on to /pay.html
  });
}

/* ---------- Pay ---------- */
function initPay() {
  const btn = $('#pay-btn');
  if (!btn) return;
  const d = readDraft();
  if (d) {
    $('#pv-avatar').outerHTML = avatarHtml(d, 'avatar avatar-lg');
    $('#pv-name').textContent = d.name;
    $('#pv-meta').textContent = [d.region, d.category].filter(Boolean).join(' · ');
    $('#pv-about').textContent = d.about;
    $('#pv-seeking').textContent = d.seeking || '—';
    $('#pv-offering').textContent = d.offering || '—';
    $('#pv-contact').textContent = d.public_contact || '—';
  } else {
    $('#preview').classList.add('hidden');
    $('#no-draft').classList.remove('hidden');
  }
  const url = new URL(STRIPE_PAYMENT_LINK);
  if (d && d.id) url.searchParams.set('client_reference_id', d.id.replace(/[^a-zA-Z0-9_-]/g, ''));
  if (d && d.email) url.searchParams.set('prefilled_email', d.email);
  btn.href = url.href;
  if (STRIPE_PAYMENT_LINK.includes('REPLACE_WITH')) {
    btn.addEventListener('click', (e) => { e.preventDefault(); alert('Site owner: add your Stripe Payment Link at the top of app.js.'); });
  }
}

/* ---------- Thanks ---------- */
function initThanks() {
  const el = $('#thanks-name');
  if (!el) return;
  const d = readDraft();
  if (d && d.name) el.textContent = d.name;
  const link = $('#future-link');
  if (d && d.id && link) link.textContent = location.host + '/profile.html?id=' + d.id;
  else if (link) link.closest('.note-card').classList.add('hidden');
}

/* ---------- Profile ---------- */
async function initProfile() {
  const root = $('#profile');
  if (!root) return;
  const id = new URLSearchParams(location.search).get('id');
  const l = (await loadListings()).find((x) => x.id === id);
  if (!l) { $('#not-found').classList.remove('hidden'); root.classList.add('hidden'); return; }
  document.title = l.name + ' – The Sponsor Domain';
  $('#p-avatar').outerHTML = avatarHtml(l, 'avatar avatar-lg');
  $('#p-name').textContent = l.name;
  $('#p-meta').textContent = [l.region, l.category].filter(Boolean).join(' · ');
  $('#p-about').textContent = l.about || '';
  $('#p-seeking').textContent = l.seeking || '—';
  $('#p-offering').textContent = l.offering || '—';
  $('#p-contact').textContent = l.public_contact || '—';
  const web = safeUrl(l.website);
  if (web) { const a = $('#p-web'); a.href = web; a.textContent = web.replace(/^https?:\/\//, '').replace(/\/$/, ''); $('#p-web-row').classList.remove('hidden'); }
  const share = $('#p-share');
  if (share) share.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); share.textContent = 'Link copied ✓'; }
    catch (e) { share.textContent = location.href; }
  });
  root.classList.remove('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
  initDirectory(); initListForm(); initPay(); initThanks(); initProfile();
  const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
});
