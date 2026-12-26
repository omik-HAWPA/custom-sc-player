import type { Track } from "@shared/types";
import { ranking, type Period, type PlayCount } from "@shared/listening";

let opened: Promise<IDBDatabase> | undefined;

// Keep only a monthly counter and the display metadata needed to play a track again.
// No stream URLs, tokens, per-play logs or requests to third parties.
function database() {
  if (!opened) {
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("sc-listening", 1);
      request.onupgradeneeded = () => {
        const plays = request.result.createObjectStore("plays", { keyPath: ["owner", "month", "track.id"] });
        plays.createIndex("months", ["owner", "month"]);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      opened = undefined;
      throw error;
    });
  }
  return opened;
}

/** Read and increment in the same transaction so simultaneous plays cannot lose an increment. */
export async function savePlay(owner: string, month: number, track: Track) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("plays", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const plays = tx.objectStore("plays");
    const previous = plays.get([owner, month, track.id]);
    previous.onsuccess = () => {
      const row = previous.result as PlayCount | undefined;
      plays.put({ owner, month, track, plays: (row?.plays ?? 0) + 1 });
    };
  });
}

/** Read only distinct month keys at startup, leaving artwork and track lists on disk. */
export async function monthsWithMusic(owner: string) {
  const db = await database();
  return new Promise<number[]>((resolve, reject) => {
    const index = db.transaction("plays").objectStore("plays").index("months");
    const cursor = index.openKeyCursor(IDBKeyRange.bound([owner, 0], [owner, Number.MAX_SAFE_INTEGER]), "prevunique");
    const months: number[] = [];
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return resolve(months);
      months.push((entry.key as [string, number])[1]);
      entry.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}

/** The upper bound is exclusive so an April play never lands in the first quarter. */
export async function readTop(owner: string, { span, start }: Period) {
  const db = await database();
  const index = db.transaction("plays").objectStore("plays").index("months");
  const range = IDBKeyRange.bound([owner, start], [owner, start + span], false, true);
  const rows = await new Promise<PlayCount[]>((resolve, reject) => {
    const request = index.getAll(range);
    request.onsuccess = () => resolve(request.result as PlayCount[]);
    request.onerror = () => reject(request.error);
  });
  return ranking(rows);
}
