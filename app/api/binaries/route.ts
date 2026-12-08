import { withAuth, jsonOk } from '@/src/core/api';
import { binaryReport } from '@/src/core/binaries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async () => jsonOk(binaryReport()));
