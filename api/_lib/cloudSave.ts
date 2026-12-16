/**
 * The cloud save: a trainer's FULL game save, stored verbatim per account so a login on any device picks their
 * journey up where they left it (USER FEEDBACK 2026-12-16 — a fresh device used to start at Level 1 with a new
 * trainer). It lives in its own document (never inside the user doc the leaderboard aggregates), under a key derived
 * like the user's, and is only ever returned to the signed-in owner (login / me), never on a public profile.
 * Which copy stays is decided by `saveSupersedes` (src/persistence/progress.ts): the copy further along (levels
 * cleared, then catches) wins, and only between level copies does the later local write (`at`) win — so neither a
 * stale device coming back online nor a fresh device's empty save can roll a journey back. The server trusts the shape no further than "an object with a numeric version
 * under the size cap": the client's `migrateSave` repairs whatever it adopts.
 */
import { createHmac } from 'node:crypto';
import { SECRET } from './auth.js';
import { getJSON, putJSON } from './store.js';
import { saveSupersedes } from '../../src/persistence/progress.js';

/** A whole save is ~10–40 KB (the collection dominates); anything near this is not a save. */
export const SAVE_MAX_BYTES = 200_000;

export interface CloudSave { at: number; data: Record<string, unknown> }
interface CloudSaveDoc extends CloudSave { v: 1; username: string }

/** Storage key for a cloud save — unguessable without SESSION_SECRET, distinct from the user doc's key. */
export const saveKey = (username: string) => `saves/${createHmac('sha256', SECRET).update(`save:${username.toLowerCase()}`).digest('hex')}`;

/** A posted save: an object with a numeric version, under the size cap, stamped with when the client wrote it. */
export function parseCloudSave(raw: unknown, at: unknown): CloudSave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof (raw as { version?: unknown }).version !== 'number') return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return null;
  if (JSON.stringify(raw).length > SAVE_MAX_BYTES) return null;
  return { at: Math.round(at), data: raw as Record<string, unknown> };
}

/** The owner's stored save, or null when they have never synced one. */
export async function readCloudSave(username: string): Promise<CloudSave | null> {
  const doc = (await getJSON(saveKey(username))) as Partial<CloudSaveDoc> | null;
  if (!doc || doc.username !== username.toLowerCase() || typeof doc.at !== 'number' || !doc.data || typeof doc.data !== 'object') return null;
  return { at: doc.at, data: doc.data };
}

/** Store a save unless the stored one is ahead of it (or level and as new); returns the `at` now on record. */
export async function storeCloudSave(username: string, inc: CloudSave): Promise<number> {
  const lower = username.toLowerCase();
  const cur = await readCloudSave(lower);
  if (!saveSupersedes(inc, cur)) return cur!.at;
  const doc: CloudSaveDoc = { v: 1, username: lower, at: inc.at, data: inc.data };
  await putJSON(saveKey(lower), doc);
  return inc.at;
}
