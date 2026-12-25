import { DEFAULT_ADMIN_ID } from '../core/users';

export interface Device {
  id: string;
  name: string;
  platform: 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'web';
  lastSeen: number;
  online: boolean;
}

const STALE_MS = 5 * 60_000;

interface DeviceRoom {
  devices: Map<string, Device>;
  activeDeviceId: string | null;
}

const deviceRooms = new Map<string, DeviceRoom>();

function roomFor(userId: string = DEFAULT_ADMIN_ID): DeviceRoom {
  let room = deviceRooms.get(userId);
  if (!room) {
    room = { devices: new Map(), activeDeviceId: null };
    deviceRooms.set(userId, room);
  }
  return room;
}

export function upsertDevice(
  input: Omit<Device, 'lastSeen' | 'online'> & Partial<Pick<Device, 'online'>>,
  userId: string = DEFAULT_ADMIN_ID,
): Device {
  const room = roomFor(userId);
  const existing = room.devices.get(input.id);
  const device: Device = {
    id: input.id,
    name: input.name || existing?.name || 'Unknown device',
    platform: input.platform || existing?.platform || 'web',
    lastSeen: Date.now(),
    online: input.online ?? true,
  };
  room.devices.set(device.id, device);
  if (!room.activeDeviceId) room.activeDeviceId = device.id;
  return device;
}

export function touchDevice(id: string, userId: string = DEFAULT_ADMIN_ID): void {
  const device = roomFor(userId).devices.get(id);
  if (device) {
    device.lastSeen = Date.now();
    device.online = true;
  }
}

export function markOffline(id: string, userId: string = DEFAULT_ADMIN_ID): void {
  const device = roomFor(userId).devices.get(id);
  if (device) device.online = false;
}

export function removeDevice(id: string, userId: string = DEFAULT_ADMIN_ID): void {
  const room = roomFor(userId);
  room.devices.delete(id);
  if (room.activeDeviceId === id) {
    const next = [...room.devices.values()].find((d) => d.online);
    room.activeDeviceId = next?.id ?? null;
  }
}

function prune(room: DeviceRoom): void {
  const cutoff = Date.now() - STALE_MS;
  for (const [id, device] of room.devices) {
    if (device.lastSeen < cutoff) {
      room.devices.delete(id);
      if (room.activeDeviceId === id) {
        const next = [...room.devices.values()].find((d) => d.online);
        room.activeDeviceId = next?.id ?? null;
      }
    }
  }
}

export function listDevices(userId: string = DEFAULT_ADMIN_ID): Device[] {
  const room = roomFor(userId);
  prune(room);
  return [...room.devices.values()].sort((a, b) => {
    if (a.id === room.activeDeviceId) return -1;
    if (b.id === room.activeDeviceId) return 1;
    return b.lastSeen - a.lastSeen;
  });
}

export function getActiveDeviceId(userId: string = DEFAULT_ADMIN_ID): string | null {
  const room = roomFor(userId);
  prune(room);
  return room.activeDeviceId;
}

export function setActiveDevice(id: string, userId: string = DEFAULT_ADMIN_ID): Device | null {
  const room = roomFor(userId);
  prune(room);
  const device = room.devices.get(id);
  if (!device) return null;
  room.activeDeviceId = id;
  return device;
}

export function isActivePlayer(id: string, userId: string = DEFAULT_ADMIN_ID): boolean {
  const active = getActiveDeviceId(userId);
  return active === null || active === id;
}

export function resetDevices(userId?: string): void {
  if (userId) deviceRooms.delete(userId);
  else deviceRooms.clear();
}
