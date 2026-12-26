import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { completed, ListenCounter, monthNumber, type Period, type Span } from "@shared/listening";
import type { AuthStatus } from "@shared/ipc";
import type { Track } from "@shared/types";
import { queryClient } from "@/api/queries";
import { monthsWithMusic, savePlay } from "@/lib/listeningDb";
import { useAuth } from "./auth";

interface ListeningState {
  owner: string | null;
  now: number;
  seen: number;
  span: Span;
  anchor: number | null;
  writeFailed: boolean;
}

export const useListening = create<ListeningState>(() => ({
  owner: null, now: monthNumber(), seen: 0, span: 1, anchor: null, writeFailed: false,
}));

const profile = (s: AuthStatus | null) => s?.mode === "public" ? "local" : s?.user ? "sc-" + s.user.id : null;
const marker = (owner: string) => "sc-reports-seen-" + owner;
const counter = new ListenCounter();

/** Recheck the calendar after sleep or a month change, even if the player stayed in the tray. */
export function initListening() {
  const refresh = () => {
    const now = monthNumber();
    if (now !== useListening.getState().now) useListening.setState({ now });
  };
  window.setInterval(refresh, 60_000);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  const switchProfile = () => {
    const owner = profile(useAuth.getState().status);
    if (owner === useListening.getState().owner) return;
    counter.reset();
    let seen = 0;
    try {
      if (owner) seen = Number(localStorage.getItem(marker(owner))) || 0;
    } catch { /* The in-memory marker still works for this session. */ }
    useListening.setState({ owner, seen, span: 1, anchor: null, writeFailed: false });
  };
  switchProfile();
  useAuth.subscribe(switchProfile);
}

/** The player resets for a new track or a natural repeat, and only interrupts on a pause or seek. */
export const resetListen = () => counter.reset();
export const interruptListen = () => counter.interrupt();

/** Called by the audio clock, including when the window is hidden. Writes only once per play. */
export function sampleListen(track: Track, position: number, duration: number) {
  const { owner } = useListening.getState();
  if (!owner || !counter.sample(position, duration, performance.now())) return;
  const month = monthNumber();
  void savePlay(owner, month, track).then(() => {
    if (owner !== useListening.getState().owner) return;
    useListening.setState({ now: monthNumber(), writeFailed: false });
    void queryClient.invalidateQueries({ queryKey: ["listening", owner] });
  }, () => {
    if (owner === useListening.getState().owner) useListening.setState({ writeFailed: true });
  });
}

/** The same month index drives both the archive and notifications. */
export function useReports() {
  const owner = useListening((s) => s.owner);
  const now = useListening((s) => s.now);
  const seen = useListening((s) => s.seen);
  const index = useQuery({
    queryKey: ["listening", owner, "months"],
    queryFn: () => monthsWithMusic(owner!),
    enabled: !!owner,
    staleTime: Infinity,
  });
  const months = index.data ?? [];
  return { owner, now, months, index, ready: completed(months, now, seen) };
}

/** A single message announces all the reports that closed together. The archive remains accessible. */
export function dismissReports() {
  const { owner, now } = useListening.getState();
  if (!owner) return;
  useListening.setState({ seen: now });
  try {
    localStorage.setItem(marker(owner), String(now));
  } catch { /* Don't lose the user's selection if storage is unavailable. */ }
}

/** Open the requested calendar period. Other tabs can then show the same month in a wider period. */
export function chooseReport({ span, start }: Period) {
  useListening.setState({ span, anchor: start + span - 1 });
  dismissReports();
}
