import { readCatalog } from '@/src/library/catalog';
import { binaryReport } from '@/src/core/binaries';
import MusicApp from '@/components/MusicApp';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const catalog = await readCatalog();
  const binaries = binaryReport();
  return (
    <MusicApp
      initialSongs={catalog.songs}
      binaries={binaries}
      generatedAt={catalog.generatedAt}
    />
  );
}
