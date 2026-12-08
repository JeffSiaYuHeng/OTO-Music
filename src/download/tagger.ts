import fs from 'node:fs/promises';
import path from 'node:path';
import NodeID3 from 'node-id3';
import { sanitizeFilename } from '../core/text';

export interface TagInput {
  title: string;
  artist: string;
  album?: string;
  track?: number;
  totalTracks?: number;
  year?: string;
  genre?: string;
  coverPath?: string;
}

/** Write ID3v2.3 tags; node-id3 encodes UTF-16 where needed. */
export async function writeTags(mp3Path: string, input: TagInput): Promise<void> {
  const tags: NodeID3.Tags = {
    title: input.title,
    artist: input.artist,
    album: input.album?.trim() || 'Unknown Album',
  };
  if (input.track) {
    // "3/12" is the ID3 convention and is what players sort an album by.
    tags.trackNumber = input.totalTracks ? `${input.track}/${input.totalTracks}` : String(input.track);
  }
  if (input.year) tags.year = String(input.year);
  if (input.genre) tags.genre = input.genre;

  if (input.coverPath) {
    try {
      const image = await fs.readFile(input.coverPath);
      const ext = path.extname(input.coverPath).toLowerCase();
      tags.image = {
        mime: ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg',
        type: { id: 3, name: 'front cover' },
        description: 'Cover',
        imageBuffer: image,
      };
    } catch {
      /* cover missing: tag without artwork */
    }
  }

  await NodeID3.Promise.write(tags, mp3Path);
}

/** Read tags back, filling gaps from an "Artist - Title" filename. */
export async function readTags(filePath: string): Promise<{
  title: string;
  artist: string;
  album: string;
  hasCover: boolean;
  year?: number;
  trackNumber?: number;
  genre?: string;
}> {
  const base = path.basename(filePath, path.extname(filePath));
  const dash = base.indexOf(' - ');
  const fallbackArtist = dash > 0 ? base.slice(0, dash).trim() : '';
  const fallbackTitle = dash > 0 ? base.slice(dash + 3).trim() : base;

  try {
    const tags = NodeID3.Promise.read(filePath);
    const t = await tags;
    return {
      title: t.title ?? fallbackTitle,
      artist: t.artist ?? fallbackArtist,
      album: t.album ?? 'Unknown Album',
      hasCover: Boolean(t.image),
      year: t.year ? Number(String(t.year).slice(0, 4)) : undefined,
      trackNumber: t.trackNumber ? Number(String(t.trackNumber).split('/')[0]) : undefined,
      genre: t.genre,
    };
  } catch {
    return { title: fallbackTitle, artist: fallbackArtist, album: 'Unknown Album', hasCover: false };
  }
}

export function deriveFilename(artist: string, title: string, fallback: string): string {
  const base = artist && title ? `${artist} - ${title}` : title || fallback;
  return sanitizeFilename(base);
}
