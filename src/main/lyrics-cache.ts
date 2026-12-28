import type { Lyrics } from "@shared/types";

type Answer = Lyrics | null;

/** A single request per track. Only the current request may populate the bounded session cache. */
export class LyricsCache {
  private readonly values = new Map<number, { result: Answer; until: number }>();
  private readonly pending = new Map<number, { stop: AbortController; response: Promise<Answer> }>();

  clear() {
    this.values.clear();
    for (const { stop } of this.pending.values()) stop.abort();
    this.pending.clear();
  }

  delete(id: number) {
    this.values.delete(id);
    this.pending.get(id)?.stop.abort();
    this.pending.delete(id);
  }

  set(id: number, result: Answer) {
    this.delete(id);
    this.values.set(id, { result, until: result ? Infinity : Date.now() + 120_000 });
    if (this.values.size > 128) this.values.delete(this.values.keys().next().value!);
  }

  load(id: number, lookup: (signal: AbortSignal) => Promise<Answer>): Promise<Answer> {
    const hit = this.values.get(id);
    if (hit && hit.until > Date.now()) {
      this.values.delete(id);
      this.values.set(id, hit);
      return Promise.resolve(hit.result);
    }
    const running = this.pending.get(id);
    if (running) return running.response;
    const stop = new AbortController();
    const response = Promise.resolve().then(() => {
      stop.signal.throwIfAborted();
      return lookup(AbortSignal.any([stop.signal, AbortSignal.timeout(12_000)]));
    }).then((result) => {
      stop.signal.throwIfAborted();
      this.set(id, result);
      return result;
    }).finally(() => {
      if (this.pending.get(id)?.stop === stop) this.pending.delete(id);
      stop.abort();
    });
    this.pending.set(id, { stop, response });
    return response;
  }
}

/** A slow community server should not hold up lyrics already found elsewhere. */
export function within<T>(request: Promise<T>, signal: AbortSignal): Promise<T | null> {
  if (signal.aborted) {
    void request.catch(() => undefined);
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const stop = () => resolve(null);
    signal.addEventListener("abort", stop, { once: true });
    void request.then(resolve, stop).finally(() => signal.removeEventListener("abort", stop));
  });
}
