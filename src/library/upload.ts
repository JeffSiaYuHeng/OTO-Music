import fs from 'node:fs/promises';
import path from 'node:path';
import { AUDIO_EXTENSIONS, COVER_EXTENSIONS, UPLOAD_DIR } from '../core/config';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { safeJoin } from '../core/path-guard';
import { sanitizeFilename } from '../core/text';
import { writeTags } from '../download/tagger';
import { regenerateCatalog } from './catalog';

export interface UploadPayload {
  audio: File;
  cover?: File | null;
  title?: string;
  artist?: string;
  album?: string;
}

/** Accept a browser upload, tag it, and place it in the user's isolated library. */
export async function acceptUpload(
  payload: UploadPayload,
  scope: UserScope = DEFAULT_SCOPE,
): Promise<{ filename: string }> {
  const audioName = payload.audio.name;
  const ext = path.extname(audioName).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext)) throw new Error(`Unsupported audio type: ${ext}`);

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.mkdir(scope.songsDir, { recursive: true });
  const tmpAudio = path.join(UPLOAD_DIR, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}${ext}`);
  await fs.writeFile(tmpAudio, Buffer.from(await payload.audio.arrayBuffer()));

  const base = sanitizeFilename(audioName.replace(/\.[^.]+$/, ''));
  const dash = base.indexOf(' - ');
  const artist = payload.artist?.trim() || (dash > 0 ? base.slice(0, dash).trim() : '');
  const title = payload.title?.trim() || (dash > 0 ? base.slice(dash + 3).trim() : base);
  const album = payload.album?.trim() || '';

  const finalBase = sanitizeFilename(artist && title ? `${artist} - ${title}` : title);
  const finalName = `${finalBase}${ext}`;
  const finalAudioPath = safeJoin(scope.songsDir, finalName);
  await fs.copyFile(tmpAudio, finalAudioPath);
  await fs.unlink(tmpAudio).catch(() => {});

  let coverPath: string | undefined;
  if (payload.cover) {
    const coverExt = path.extname(payload.cover.name).toLowerCase();
    if (COVER_EXTENSIONS.includes(coverExt)) {
      coverPath = safeJoin(scope.songsDir, `${finalBase}${coverExt}`);
      await fs.writeFile(coverPath, Buffer.from(await payload.cover.arrayBuffer()));
    }
  }

  if (ext === '.mp3') {
    await writeTags(finalAudioPath, {
      title,
      artist: artist || 'Unknown Artist',
      album,
      coverPath,
    });
  }

  await regenerateCatalog(scope);
  return { filename: finalName };
}
