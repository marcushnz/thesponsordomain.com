// Serves an approved listing's photo from private Netlify Blobs storage.
import { getStore } from '@netlify/blobs';

export default async (req, context) => {
  const id = String(context.params?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) return new Response('Not found', { status: 404 });
  const hit = await getStore('photos').getWithMetadata(id, { type: 'arrayBuffer' });
  if (!hit) return new Response('Not found', { status: 404 });
  const type = /^image\/(jpeg|png|webp)$/.test(hit.metadata?.type || '') ? hit.metadata.type : 'image/jpeg';
  return new Response(hit.data, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'public, max-age=300',
      'Netlify-CDN-Cache-Control': 'public, s-maxage=300',
      'X-Content-Type-Options': 'nosniff'
    }
  });
};

export const config = { path: '/api/photo/:id' };
