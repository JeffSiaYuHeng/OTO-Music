import type { DownloadTask, Song } from '@/src/core/types';

export type { DownloadTask, Song };

export interface HealthReport {
  service: string;
  version: string;
  songs: number;
  catalogGeneratedAt: number;
  running: number;
  queued: number;
  binaries: Record<string, string | null>;
  settings: Record<string, unknown>;
}
