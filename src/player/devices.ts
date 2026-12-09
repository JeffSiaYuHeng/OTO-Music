/**
 * Device registry for Spotify-Connect-style playback.
 *
 * One device owns the audio; every other connected device is a remote that can
 * control it. Without this, every open tab tries to play the same track at once,
 * which is both wrong and audibly confusing.
 *
 * Device identity lives in the browser (localStorage) so a reload keeps the same
 * device rather than appearing as a new one each time.
 */

export interface Device {
  id: string;
  /** Human label, e.g. "iPhone", "MacBook Pro". */
  name: string;
  /** Coarse platform hint used to pick an icon. */
  platform: 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'web';
  /** Last time this device was seen, for pruning stale entries. */
  lastSeen: number;
  /** Whether it currently holds an open control channel. */
  online: boolean;
}

/**
 * A device is considered gone after this long without a heartbeat. Generous
 * because a phone that sleeps stops sending without telling anyone.
 */
const STALE_MS = 90_000;

const devices = new Map<string, Device>();
let activeDeviceId: string | null = null;

export function upsertDevice(input: Omit<Device, 'lastSeen' | 'online'> & Partial<Pick<Device, 'online'>>): Device {
  const existing = devices.get(input.id);
  const device: Device = {
    id: input.id,
    name: input.name || existing?.name || 'Unknown device',
    platform: input.platform || existing?.platform || 'web',
    lastSeen: Date.now(),
    online: input.online ?? true,
  };
  devices.set(device.id, device);

  // First device to appear becomes the player; later ones are remotes.
  if (!activeDeviceId) activeDeviceId = device.id;
  return device;
}

export function touchDevice(id: string): void {
  const device = devices.get(id);
  if (device) {
    device.lastSeen = Date.now();
    device.online = true;
  }
}

export function markOffline(id: string): void {
  const device = devices.get(id);
  if (device) device.online = false;
}

export function removeDevice(id: string): void {
  devices.delete(id);
  if (activeDeviceId === id) {
    // Hand control to another live device rather than leaving playback orphaned.
    const next = [...devices.values()].find((d) => d.online);
    activeDeviceId = next?.id ?? null;
  }
}

function prune(): void {
  const cutoff = Date.now() - STALE_MS;
  for (const [id, device] of devices) {
    if (device.lastSeen < cutoff) removeDevice(id);
  }
}

export function listDevices(): Device[] {
  prune();
  // The active device first: it is the one the UI should foreground.
  return [...devices.values()].sort((a, b) => {
    if (a.id === activeDeviceId) return -1;
    if (b.id === activeDeviceId) return 1;
    return b.lastSeen - a.lastSeen;
  });
}

export function getActiveDeviceId(): string | null {
  prune();
  return activeDeviceId;
}

export function setActiveDevice(id: string): Device | null {
  prune();
  const device = devices.get(id);
  if (!device) return null;
  activeDeviceId = id;
  return device;
}

/**
 * Is this device allowed to produce audio right now?
 *
 * A device with no active player (first ever load) is allowed, so playback works
 * before any transfer has happened.
 */
export function isActivePlayer(id: string): boolean {
  const active = getActiveDeviceId();
  return active === null || active === id;
}

export function resetDevices(): void {
  devices.clear();
  activeDeviceId = null;
}
