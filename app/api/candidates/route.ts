import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { searchCandidates, resolveSpotifyTrack } from '@/src/download/candidates';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ req }) => {
  const url = new URL(req.url);
  const rawQuery = (url.searchParams.get('q') ?? '').trim();
  const durationParam = Number(url.searchParams.get('duration') ?? '0');
  const expectedDuration = Number.isFinite(durationParam) && durationParam > 0 ? durationParam : undefined;

  if (!rawQuery) return jsonError('q is required', 400);

  let effectiveQuery = rawQuery;
  if (/^https?:\/\/(?:open\.)?spotify\.com\//i.test(rawQuery)) {
    const resolved = await resolveSpotifyTrack(rawQuery);
    if (resolved?.query) effectiveQuery = resolved.query;
  }

  const candidates = await searchCandidates(effectiveQuery, {
    expectedDuration,
    limitYt: 6,
    limitSc: 3,
  });

  return jsonOk({ query: effectiveQuery, candidates });
});
