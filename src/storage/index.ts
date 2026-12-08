import { LocalStorage } from './local';
import type { StorageDriver } from './types';

let driver: StorageDriver | null = null;

/**
 * Storage backend selection. Local disk today; swap in an R2/S3 driver by
 * adding a case here — every caller only depends on the StorageDriver contract.
 */
export function storage(): StorageDriver {
  if (driver) return driver;
  const kind = (process.env.OTO_STORAGE ?? 'local').toLowerCase();
  switch (kind) {
    case 'local':
    default:
      driver = new LocalStorage();
  }
  return driver;
}

export type { StorageDriver, StoredObject } from './types';
