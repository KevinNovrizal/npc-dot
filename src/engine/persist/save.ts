import type { WorldState } from '../types';
import { SAVE_VERSION } from '../world/worldgen';

export interface SaveMeta { slot: string; savedAt: number; gameTime: number; population: number; version: number }

/** Serialise dynamic + static world data. Derived caches (nav, spatial, path cache) are rebuilt on load. */
export function serialize(state: WorldState): string {
  const { traffic: _traffic, ...rest } = state;
  return JSON.stringify(rest);
}

export function deserialize(json: string): WorldState {
  const s = JSON.parse(json) as WorldState;
  if (s.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${s.version}`);
  s.traffic = new Array(s.width * s.height).fill(0);
  return s;
}

const DB = 'dots';
const STORE = 'saves';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveToSlot(slot: string, state: WorldState): Promise<SaveMeta> {
  const db = await openDb();
  const meta: SaveMeta = { slot, savedAt: Date.now(), gameTime: state.t, population: state.npcs.length, version: SAVE_VERSION };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ meta, data: serialize(state) }, slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return meta;
}

export async function loadFromSlot(slot: string): Promise<WorldState | null> {
  const db = await openDb();
  const rec = await new Promise<{ meta: SaveMeta; data: string } | undefined>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(slot);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec ? deserialize(rec.data) : null;
}

export async function listSlots(): Promise<SaveMeta[]> {
  const db = await openDb();
  const out = await new Promise<SaveMeta[]>((resolve, reject) => {
    const metas: SaveMeta[] = [];
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (c) { metas.push((c.value as { meta: SaveMeta }).meta); c.continue(); } else resolve(metas);
    };
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}

export async function deleteSlot(slot: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
