// Public list of approved listings, read from private Netlify Blobs storage.
// Only public fields are returned; private details never leave the admin side.
import { getStore } from '@netlify/blobs';

const PUBLIC = ['id', 'name', 'region', 'category', 'about', 'seeking', 'offering', 'public_contact', 'website', 'lat', 'lng', 'photo', 'expires'];

export default async () => {
  let list = [];
  try {
    const data = await getStore({ name: 'listings', consistency: 'strong' }).get('all', { type: 'json' });
    if (Array.isArray(data)) list = data;
  } catch (e) { list = []; }
  const today = new Date().toISOString().slice(0, 10);
  const out = list
    .filter((l) => !l.expires || l.expires >= today)
    .map((l) => Object.fromEntries(PUBLIC.filter((k) => l[k] !== undefined).map((k) => [k, l[k]])));
  return new Response(JSON.stringify(out), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      // Netlify's CDN keeps a copy for 60 seconds, so busy pages don't run this function every visit
      'Netlify-CDN-Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120'
    }
  });
};

export const config = { path: '/api/listings' };
