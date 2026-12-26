import { useLayoutEffect, useRef } from "react";
import { releasesUrl } from "@shared/release";
import { useT } from "@/i18n";
import { shortVersion } from "@/lib/format";
import { call } from "@/lib/sky";
import { useSystem } from "@/lib/system";

function UpdatePrompt({ version, failed, portable }: { version: string; failed: boolean; portable: boolean }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const laterButton = useRef<HTMLButtonElement>(null);
  const later = () => useSystem.setState({ postponedVersion: version });
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    // An Enter key meant for the player must not start a download or restart.
    laterButton.current?.focus();
    return () => element.close();
  }, []);

  const accept = async () => {
    try {
      if (failed) {
        const result = await call("update:check");
        // A failed check has no release metadata. Keep the retry prompt for the known version.
        if (result.state === "error") useSystem.setState({ update: { ...result, version } });
      } else if (portable) {
        await call("shell:open", releasesUrl);
        later();
      } else await call("update:download");
    } catch {
      useSystem.setState({ update: { state: "error", version, message: t.upFailed } });
    }
  };

  return (
    <dialog ref={dialog} className="update-prompt s-pop" data-keys-own
      aria-labelledby="update-heading" aria-describedby="update-hint"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); later(); }}>
      <div className="update-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          <path d={failed ? "M12 5v9m0 4v.5" : "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"} />
        </svg>
      </div>
      <h2 id="update-heading">{failed ? t.upFailed : t.updateBanner(shortVersion(version))}</h2>
      <p id="update-hint">{failed ? t.upTryAgain : portable ? t.upPortable : t.upAutoRestart}</p>
      <div className="update-actions">
        <button type="button" className="s-btn pri" onClick={() => void accept()}>
          {failed ? t.retry : portable ? t.upOpenRelease : t.upGet}
        </button>
        <button ref={laterButton} type="button" className="s-btn" onClick={later}>{t.upLater}</button>
      </div>
    </dialog>
  );
}

/** Ask before downloading. Once the user agrees, leave the player usable during the transfer. */
export default function UpdateNotice() {
  const t = useT();
  const update = useSystem((s) => s.update);
  const later = useSystem((s) => s.postponedVersion);
  if (!("version" in update) || !update.version) return null;
  if (update.state === "available" || update.state === "error") {
    if (update.version === later) return null;
    return <UpdatePrompt key={update.version} version={update.version} failed={update.state === "error"}
      portable={update.state === "available" && update.portable} />;
  }
  return (
    <aside className="update-notice skip-notice pointer-events-none fixed right-5 top-14 z-[70] w-[340px] rounded-2xl p-4 text-text shadow-2xl">
      <strong className="text-sm">{t.updateBanner(shortVersion(update.version))}</strong>
      <p role="status" className="my-2 text-[13px] leading-5 text-muted">
        {update.state === "downloading" ? t.upDownloading(update.percent) : t.upInstalling}
      </p>
      <progress className="block h-1.5 w-full accent-white" aria-label={t.secUpdates}
        max={100} value={update.state === "downloading" ? update.percent : 100} />
    </aside>
  );
}
