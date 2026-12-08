import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { acceptUpload } from '@/src/library/upload';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** multipart/form-data: audio (required), cover (optional), title, artist, album */
export const POST = withAuth(async ({ req }) => {
  const form = await req.formData().catch(() => null);
  if (!form) return jsonError('multipart/form-data body required', 400);

  const audio = form.get('audio');
  if (!(audio instanceof File)) return jsonError('audio file is required', 400);
  const cover = form.get('cover');

  const result = await acceptUpload({
    audio,
    cover: cover instanceof File ? cover : null,
    title: typeof form.get('title') === 'string' ? String(form.get('title')) : undefined,
    artist: typeof form.get('artist') === 'string' ? String(form.get('artist')) : undefined,
    album: typeof form.get('album') === 'string' ? String(form.get('album')) : undefined,
  });
  return jsonOk(result);
});
