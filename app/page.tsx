import { readCatalog } from '@/src/library/catalog';
import { binaryReport } from '@/src/core/binaries';
import { isAuthEnabled } from '@/src/core/settings';
import MusicApp from '@/components/MusicApp';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  const catalog = await readCatalog();
  const binaries = binaryReport();

  return (
    <MusicApp
      initialSongs={catalog.songs}
      binaries={binaries}
      generatedAt={catalog.generatedAt}
      authRequired={isAuthEnabled()}
      initialKey={typeof key === 'string' ? key : ''}
    />
  );
}
