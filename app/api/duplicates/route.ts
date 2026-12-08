import { withAuth, jsonOk } from '@/src/core/api';
import { findDuplicates } from '@/src/library/duplicates';
import { scanLibrary } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';

/** POST { queries: string[] } -> { [query]: DuplicateMatch[] } */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as { queries?: string[] };
  const queries = Array.isArray(body.queries) ? body.queries : [];
  const library = await scanLibrary();
  return jsonOk(findDuplicates(queries, library));
});
