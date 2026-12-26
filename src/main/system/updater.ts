import { app, type BrowserWindow } from "electron";
import electronUpdater from "electron-updater";
import type { EventMap, UpdateStatus } from "@shared/ipc";
import { publish } from "@shared/release";
import { log } from "./log";
import { isPortableRelease } from "./updater-check";

const { autoUpdater } = electronUpdater;
const EVERY = 6 * 3600 * 1000;
let status: UpdateStatus = { state: "idle" };
let send: (s: EventMap["update:status"]) => void = () => {};
let lastCheck = 0;
let installing = false;

function setStatus(next: UpdateStatus) {
  status = next;
  send(status);
}

function failed(error: Error) {
  const message = error.message.split("\n")[0] ?? "Update failed";
  log("main", `update: ${message}`);
  const version = "version" in status ? status.version : undefined;
  installing = false;
  setStatus({ state: "error", message, version });
}

/** Check at startup and every six hours. Never download without the user's explicit click. */
export function initUpdater(win: () => BrowserWindow | null, enabled: () => boolean) {
  send = (s) => {
    const w = win();
    if (w && !w.isDestroyed()) w.webContents.send("update:status", s);
  };
  if (!app.isPackaged) return;
  win()?.webContents.on("did-finish-load", () => send(status));
  autoUpdater.setFeedURL(publish);
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => setStatus({ state: "checking" }));
  autoUpdater.on("update-not-available", () => setStatus({ state: "none" }));
  autoUpdater.on("update-available", (info) => setStatus({ state: "available", version: info.version, portable: isPortableRelease() }));
  autoUpdater.on("download-progress", (p) => {
    if (status.state === "downloading") setStatus({ ...status, percent: Math.min(100, Math.max(0, Math.round(p.percent))) });
  });
  autoUpdater.on("update-downloaded", (info) => {
    if (status.state !== "downloading" || status.version !== info.version) return;
    setStatus({ state: "ready", version: info.version });
    // The verified installer can now restart the installed Windows player without a second prompt.
    if (process.platform === "win32") setTimeout(install, 700);
  });
  autoUpdater.on("error", failed);
  const auto = () => {
    if (enabled()) void check();
  };
  // Closing to the tray keeps this process alive. Reopening it should offer a deferred
  // version again, while focusing or restoring a minimized player should not.
  const window = win();
  window?.on("hide", () => {
    window.once("show", () => {
      if (!enabled()) return;
      if (status.state === "available") send({ ...status, remind: true });
      else if (Date.now() - lastCheck >= 60_000) void check();
    });
  });
  auto();
  setInterval(auto, EVERY);
}

/** Preserve a pending download when a timer or another check fires. */
export async function check(): Promise<UpdateStatus> {
  if (!app.isPackaged) return { state: "none" };
  if (status.state === "checking" || status.state === "downloading" || status.state === "ready") return status;
  try {
    lastCheck = Date.now();
    await autoUpdater.checkForUpdates();
  } catch (error) {
    failed(error as Error);
  }
  return status;
}

/** Record consent and the selected version before starting the download, including cached downloads. */
export function download() {
  if (status.state !== "available" || status.portable) return;
  setStatus({ state: "downloading", version: status.version, percent: 0 });
  void autoUpdater.downloadUpdate().catch(failed);
}

/** The Windows installer runs silently and reopens the app at its stable installed path. */
export function install() {
  if (status.state !== "ready" || installing || isPortableRelease()) return;
  installing = true;
  try {
    autoUpdater.quitAndInstall(process.platform === "win32", true);
  } catch (error) {
    failed(error as Error);
  }
}
