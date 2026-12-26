import type { Track } from "./types";

export const spans = [1, 3, 6, 12] as const;
export type Span = (typeof spans)[number];
export type Period = { span: Span; start: number };
export type PlayCount = { track: Track; plays: number };

/** Consecutive local calendar months make January and daylight saving boundaries unambiguous. */
export function monthNumber(date = new Date()) {
  return date.getFullYear() * 12 + date.getMonth();
}

export const monthDate = (month: number) => new Date(Math.floor(month / 12), month % 12, 1);
export const periodStart = (month: number, span: Span) => month - (month % span);

/** Show the current period and all earlier ones that actually contain music. */
export function periods(months: number[], now: number, span: Span) {
  const starts = new Set([periodStart(now, span)]);
  for (const month of months) if (month <= now) starts.add(periodStart(month, span));
  return [...starts].sort((a, b) => b - a);
}

/** Catch up after a long absence with the latest completed, unannounced report of each size. */
export function completed(months: number[], now: number, seenThrough: number): Period[] {
  const results: Period[] = [];
  for (const span of spans) {
    const start = periods(months, now, span)[1];
    if (start !== undefined && start + span > seenThrough) results.push({ span, start });
  }
  return results;
}

/** Combine monthly totals by track ID before cutting the list to ten, keeping the latest metadata. */
export function ranking(rows: PlayCount[]) {
  const tracks = new Map<number, PlayCount>();
  let total = 0;
  for (const { track, plays } of rows) {
    total += plays;
    tracks.set(track.id, { track, plays: (tracks.get(track.id)?.plays ?? 0) + plays });
  }
  const top = [...tracks.values()].sort((a, b) => b.plays - a.plays || a.track.id - b.track.id).slice(0, 10);
  return { total, unique: tracks.size, top };
}

/** Count once per actual play. Discontinuities (seeks, pauses, buffering) break the clock, not the accumulated time. */
export class ListenCounter {
  private heard = 0;
  private position: number | null = null;
  private at = 0;
  private counted = false;

  reset() {
    this.heard = 0;
    this.position = null;
    this.counted = false;
  }

  interrupt() {
    this.position = null;
  }

  sample(position: number, duration: number, now: number) {
    if (this.counted || !Number.isFinite(position)) return false;
    const delta = this.position === null ? 0 : position - this.position;
    const elapsed = (now - this.at) / 1000;
    this.position = position;
    this.at = now;
    // Room playback can be up to 10% faster. Discard jumps even if a browser coalesced seek events.
    if (delta <= 0 || delta > elapsed * 1.1 + 0.1) return false;
    this.heard += delta;
    const threshold = duration > 0 ? Math.min(duration / 2, 30) : 30;
    if (this.heard < threshold) return false;
    this.counted = true;
    return true;
  }
}
