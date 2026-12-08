import fs from 'node:fs/promises';
import path from 'node:path';
import { SONGS_DIR } from '../core/config';
import { safeJoin, assertInside } from '../core/path-guard';
import type { StorageDriver, StoredObject } from './types';

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function mimeFor(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export class LocalStorage implements StorageDriver {
  readonly name = 'local';
  private root = SONGS_DIR;

  async put(key: string, data: Buffer, contentType: string): Promise<StoredObject> {
    const target = safeJoin(this.root, key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    return { key, size: data.byteLength, contentType };
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(safeJoin(this.root, key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<boolean> {
    try {
      await fs.unlink(safeJoin(this.root, key));
      return true;
    } catch {
      return false;
    }
  }

  async list(prefix = ''): Promise<StoredObject[]> {
    const dir = prefix ? safeJoin(this.root, prefix) : this.root;
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return [];
    }
    const out: StoredObject[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry);
      const stat = await fs.stat(full).catch(() => null);
      if (!stat?.isFile()) continue;
      assertInside(this.root, full);
      out.push({ key: path.relative(this.root, full), size: stat.size, contentType: mimeFor(entry) });
    }
    return out;
  }

  async stat(key: string): Promise<StoredObject | null> {
    try {
      const full = safeJoin(this.root, key);
      const stat = await fs.stat(full);
      if (!stat.isFile()) return null;
      return { key, size: stat.size, contentType: mimeFor(key) };
    } catch {
      return null;
    }
  }

  publicUrl(key: string): string {
    return `/api/media/${encodeURIComponent(key)}`;
  }
}
