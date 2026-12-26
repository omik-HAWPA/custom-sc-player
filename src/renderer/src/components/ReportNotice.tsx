import { useT } from "@/i18n";
import { periodLabel, spanLabel } from "@/lib/periodLabel";
import { chooseReport, dismissReports, useReports } from "@/state/listening";
import { useNav } from "@/state/nav";
import Icon from "./ui/Icon";

/** Offer completed reports together, also when the first startup of a new period is several days late. */
export default function ReportNotice() {
  const t = useT();
  const { ready } = useReports();
  const open = useNav((s) => s.open);
  if (!ready.length) return null;
  return (
    <aside className="top-notice s-pop" aria-label={t.topReady}>
      <div className="flex items-center gap-2">
        <Icon name="wave" size={18} className="text-glow" />
        <strong role="status" className="grow">{t.topReady}</strong>
        <button type="button" className="s-ib" aria-label={t.close} onClick={dismissReports}><Icon name="close" size={15} /></button>
      </div>
      {ready.map((period) => (
        <button key={period.span} type="button" className="top-report" onClick={() => {
          chooseReport(period);
          open("top", { name: "top" });
        }}>
          <span>{spanLabel(t, period.span)}</span>
          <span className="grow text-right text-muted">{periodLabel(period)}</span>
          <Icon name="forward" size={14} />
        </button>
      ))}
    </aside>
  );
}
