import { useState } from "react";
import { releasesUrl } from "@shared/release";
import { useT } from "@/i18n";
import { call } from "@/lib/sky";
import { useSystem } from "@/lib/system";

/** One non-blocking notice per version and session. A postponed update remains in Settings. */
export default function UpdateNotice() {
  const t = useT();
  const update = useSystem((s) => s.update);
  const [later, setLater] = useState("");
  if (!("version" in update) || !update.version || ((update.state === "available" || update.state === "error") && later === update.version)) return null;
  const version = update.version;
  const busy = update.state === "downloading" || update.state === "ready";
  const portable = update.state === "available" && update.portable;
  const failed = update.state === "error";
  return (
    <aside className="update-notice skip-notice fixed right-5 top-14 z-[70] w-[340px] rounded-2xl p-4 text-text shadow-2xl" aria-label={t.upAvailable(version)}>
      <div className="flex items-center gap-2.5">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" /></svg>
        <strong className="text-sm">{failed ? t.upFailed : t.upAvailable(version)}</strong>
      </div>
      <p role="status" className="my-2 text-[13px] leading-5 text-muted">
        {update.state === "downloading" ? t.upDownloading(update.percent) : update.state === "ready" ? t.upInstalling : failed ? t.upTryAgain : portable ? t.upPortable : t.upAutoRestart}
      </p>
      {busy ? (
        <progress className="block h-1.5 w-full accent-white" max={100} value={update.state === "downloading" ? update.percent : 100} />
      ) : (
        <div className="mt-3 flex items-center gap-2 text-[13px] font-semibold">
          <button type="button" className="rounded-full bg-white px-4 py-2 text-black hover:bg-white/90"
            onClick={() => {
              if (failed) void call("update:check");
              else if (portable) void call("shell:open", releasesUrl);
              else void call("update:download");
            }}>
            {failed ? t.retry : portable ? t.upOpenRelease : t.upDownload}
          </button>
          <button type="button" className="rounded-full px-3 py-2 hover:bg-white/10" onClick={() => setLater(version)}>{t.upLater}</button>
        </div>
      )}
    </aside>
  );
}
