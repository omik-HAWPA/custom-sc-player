import { songClick } from "@/lib/songClick";
import { useQuery } from "@tanstack/react-query";
import { monthDate, periodStart, periods, spans, type PlayCount } from "@shared/listening";
import { artwork, type Track } from "@shared/types";
import { Screen } from "@/components/ui/Screen";
import { Loading } from "@/components/ui/States";
import Icon from "@/components/ui/Icon";
import { dateLocale, useT } from "@/i18n";
import { readTop } from "@/lib/listeningDb";
import { periodLabel, spanLabel } from "@/lib/periodLabel";
import { useListening, useReports } from "@/state/listening";
import { useNav } from "@/state/nav";
import { canPlay, player, useCurrentTrack, usePlayer } from "@/state/player";
import { useUi } from "@/state/ui";

function Cover({ track, large = false }: { track: Track; large?: boolean }) {
  const src = artwork(track.artworkUrl, large ? "t300x300" : "large");
  return <span className="top-cover" aria-hidden="true">
    {src ? <img src={src} alt="" draggable={false} /> : <Icon name="wave" size={large ? 52 : 20} />}
  </span>;
}

function Chart({ rows, total, unique }: { rows: PlayCount[]; total: number; unique: number }) {
  const t = useT();
  const current = useCurrentTrack();
  const playing = usePlayer((s) => s.status === "playing");
  const openMenu = useUi((s) => s.openMenu);
  const first = rows[0]!;
  const tracks = rows.map((row) => row.track);
  const play = (index: number) => {
    const track = tracks[index];
    if (track && canPlay(track)) player.playFrom(tracks, index, { kind: "static" });
  };
  const playable = tracks.findIndex(canPlay);
  return (
    <>
      <section className="top-spotlight s-glass">
        {first.track.artworkUrl && <img className="top-halo" src={artwork(first.track.artworkUrl, "large") ?? undefined} alt="" />}
        <Cover track={first.track} large />
        <div className="top-leader">
          <div className="top-eyebrow"><Icon name="crown" size={15} />{t.topOne}</div>
          <h2 className="truncate" title={first.track.title}>{first.track.title}</h2>
          <p className="truncate">{first.track.artist}</p>
          <button type="button" className="s-btn pri" disabled={playable < 0} onClick={() => play(playable)}>
            <Icon name="play" size={14} />{t.topPlay}
          </button>
        </div>
        <div className="top-score">
          <strong>{first.plays}</strong>
          <span>{t.topScore(first.plays)}</span>
        </div>
      </section>
      <div className="top-caption">
        <span>{t.topTotal} · {t.topCount(total)} · {t.tracks(unique)}</span>
      </div>
      <ol className="top-list" aria-label={t.myTop}>
        {rows.map(({ track, plays }, i) => {
          const selected = current?.id === track.id;
          const action = selected && playing ? t.pause : t.play;
          return (
            <li key={track.id}>
              <button type="button" aria-current={selected || undefined} aria-disabled={!canPlay(track) || undefined}
                aria-label={`${i + 1}. ${track.title} · ${track.artist} · ${t.topCount(plays)} · ${action}`}
                onClick={songClick(()=>selected?player.toggle():play(i))}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openMenu(event.clientX, event.clientY, track);
                }}>
                <span className="top-place">{String(i + 1).padStart(2, "0")}</span>
                <span className="top-action"><Icon name={selected && playing ? "pause" : "play"} size={14} /></span>
                <Cover track={track} />
                <span className="min-w-0">
                  <strong className="block truncate">{track.title}</strong>
                  <span className="block truncate text-muted">{track.artist}</span>
                </span>
                <span className="top-meter"><span style={{ width: (100 * plays / first.plays) + "%" }} /></span>
                <span className="top-plays">{t.topCount(plays)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** A live chart and a calendar archive, backed by the very same monthly counters. */
export default function Top() {
  const t = useT();
  const { owner, months, index, now } = useReports();
  const { span, anchor, writeFailed } = useListening();
  const open = useNav((s) => s.open);
  const options = periods(months, now, span);
  const offset = Math.max(0, options.indexOf(periodStart(anchor ?? now, span)));
  const start = options[offset]!;
  const change = (i: number) => {
    const month = options[i];
    if (month !== undefined) useListening.setState({ anchor: i === 0 ? null : month + span - 1 });
  };
  const result = useQuery({
    queryKey: ["listening", owner, "chart", span, start],
    queryFn: () => readTop(owner!, { span, start }),
    enabled: !!owner,
    staleTime: Infinity,
  });
  const next = monthDate(start + span).toLocaleDateString(dateLocale(), { day: "numeric", month: "long", year: "numeric" });
  return (
    <Screen label={t.myTop} part={`${owner}-${span}-${start}`}>
      <div className="personal-top">
        <header className="top-header">
          <h1 className="display-heading">{t.myTop}</h1>
          <div className="s-seg" role="group" aria-label={t.topPeriod}>
            {spans.map((value) => <button key={value} type="button" aria-pressed={value === span} className={value === span ? "on" : ""}
              onClick={() => useListening.setState({ span: value })}>{spanLabel(t, value)}</button>)}
          </div>
        </header>
        <div className="top-toolbar">
          <div className="top-date">
            <button type="button" className="s-ib" disabled={offset >= options.length - 1} aria-label={t.previous} onClick={() => change(offset + 1)}>
              <Icon name="back" size={16} />
            </button>
            <select value={start} aria-label={t.topPeriod} disabled={options.length === 1} onChange={(e) => change(e.target.selectedIndex)}>
              {options.map((month) => <option value={month} key={month}>{periodLabel({ span, start: month })}</option>)}
            </select>
            <button type="button" className="s-ib" disabled={!offset} aria-label={t.next} onClick={() => change(offset - 1)}>
              <Icon name="forward" size={16} />
            </button>
          </div>
          {offset === 0 ? <span className="top-next">{t.topNext(next)}</span> :
            <button type="button" className="s-btn" onClick={() => change(0)}>{t.topNow}</button>}
        </div>
        {writeFailed && <p role="alert">{t.topNotSaved}</p>}
        {!owner ? <p className="text-muted">{t.topOffline}</p> :
          index.isError || result.isError ? <div role="alert" className="top-empty">
            <p>{t.topUnavailable}</p>
            <button type="button" className="s-btn" onClick={() => { void index.refetch(); void result.refetch(); }}>{t.retry}</button>
          </div> : index.isPending || result.isPending ? <Loading /> :
          result.data.top.length ? <Chart rows={result.data.top} total={result.data.total} unique={result.data.unique} /> :
            <section className="top-empty s-glass">
              <div className="top-glyph" aria-hidden="true"><Icon name="wave" size={58} /></div>
              <h2>{t.topEmpty}</h2>
              <p>{t.topEmptyHint}</p>
              <button type="button" className="s-btn pri" onClick={() => open("search", { name: "search" })}>
                <Icon name="search" size={15} />{t.topExplore}
              </button>
            </section>}
        <p className="top-rule">{t.topRule}</p>
      </div>
    </Screen>
  );
}
