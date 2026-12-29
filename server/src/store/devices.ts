/** Each browser or app install a user signs in from. Deleting one ends its sessions. */

import { randomUUID } from 'node:crypto';
import { ClientId } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

export const DeviceKind = z.enum(['web', 'android']);
export type DeviceKind = z.infer<typeof DeviceKind>;

export interface Device {
  id: string;
  userId: string;
  kind: DeviceKind;
  /** What it last signed in with (auth/clients.ts). */
  client: ClientId;
  name: string;
  createdAt: number;
  lastSeenAt: number;
}

const DeviceRow = z
  .object({
    id: z.string(),
    user_id: z.string(),
    kind: DeviceKind,
    client: ClientId,
    name: z.string(),
    created_at: z.number(),
    last_seen_at: z.number(),
  })
  .transform((row): Device => ({
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    client: row.client,
    name: row.name,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  }));

/** The client a device signs in with, which gives it its first name. */
type SignedInWith = { id: ClientId; name: string; kind: DeviceKind };

export function createDevice(
  db: Db,
  params: { userId: string; client: SignedInWith },
  now: number = Date.now(),
): Device {
  const id = randomUUID();
  const { kind, id: client, name } = params.client;
  db.prepare(
    `INSERT INTO devices (id, user_id, kind, client, name, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, params.userId, kind, client, name, now, now);
  const device = getDevice(db, params.userId, id);
  if (!device) throw new Error('invariant: the device row just written is missing');
  return device;
}

/** Only the owner's device: another user's id reads as missing. */
export function getDevice(db: Db, userId: string, id: string): Device | null {
  const raw = db.prepare('SELECT * FROM devices WHERE id = ? AND user_id = ?').get(id, userId);
  return raw === undefined ? null : DeviceRow.parse(raw);
}

export function listDevices(db: Db, userId: string): Device[] {
  return z
    .array(DeviceRow)
    .parse(db.prepare('SELECT * FROM devices WHERE user_id = ? ORDER BY created_at').all(userId));
}

/**
 * The existing device when this user owns it and it is of the client's kind, else a new one. An app may come back
 * under another client's id, as one that had none of its own: it is the same device, with its queues and its name.
 */
export function reuseOrCreateDevice(
  db: Db,
  params: { userId: string; client: SignedInWith; id?: string | undefined },
  now: number = Date.now(),
): Device {
  const existing = params.id === undefined ? null : getDevice(db, params.userId, params.id);
  const { userId, client } = params;
  if (existing !== null && existing.kind === client.kind) {
    db.prepare('UPDATE devices SET client = ? WHERE id = ?').run(client.id, existing.id);
    touchDevice(db, existing.id, now);
    return { ...existing, client: client.id, lastSeenAt: now };
  }
  return createDevice(db, { userId, client }, now);
}

export function renameDevice(db: Db, userId: string, id: string, name: string): Device | null {
  db.prepare('UPDATE devices SET name = ? WHERE id = ? AND user_id = ?').run(name, id, userId);
  return getDevice(db, userId, id);
}

/** Removes the device and, by cascade, every session on it. False when it is not this user's. */
export function deleteDevice(db: Db, userId: string, id: string): boolean {
  return db.prepare('DELETE FROM devices WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

export function touchDevice(db: Db, id: string, now: number = Date.now()): void {
  db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(now, id);
}

/** Notes that a device tells of the songs it plays by itself (`POST /plays`). */
export function tellsPlays(db: Db, id: string): void {
  db.prepare('UPDATE devices SET tells_plays = 1 WHERE id = ?').run(id);
}

/** Whether a device has ever told of the songs it plays, so none is to be counted for it. */
export const hasToldPlays = (db: Db, id: string): boolean =>
  db.prepare('SELECT 1 FROM devices WHERE id = ? AND tells_plays = 1').get(id) !== undefined;
