import { BrowserWindow } from "electron";
import { catalogQuery, searchUrl, spotifyTrackId } from "@shared/catalog";

// A public, user-operated search window. Never inspect page content, cookies or credentials.
// Only an explicit track navigation returns a track ID. The user still chooses a recording and playlist.
let picker: BrowserWindow | null = null;
export function pickSpotify(text: string, parent: BrowserWindow | null) {
  const query = catalogQuery(text);
  if (!query) return null;
  if (picker && !picker.isDestroyed()) {
    picker.focus();
    return null;
  }
  const win = new BrowserWindow({
    parent: parent ?? undefined, width: 980, height: 720, minWidth: 620, minHeight: 420,
    title: "Spotify · SC Player", autoHideMenuBar: true, backgroundColor: "#121212",
    webPreferences: {
      partition: "sc-spotify-picker", nodeIntegration: false, contextIsolation: true,
      sandbox: true, webSecurity: true, autoplayPolicy: "user-gesture-required",
    },
  });
  picker = win;
  const web = win.webContents;
  web.setAudioMuted(true);
  web.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  web.session.setPermissionCheckHandler(() => false);
  web.session.webRequest.onBeforeRequest((request, done) => done({ cancel: request.resourceType === "media" }));
  const partition = web.session;
  const blockDownload = (event: Electron.Event) => event.preventDefault();
  partition.on("will-download", blockDownload);
  return new Promise<string | null>((resolve, reject) => {
    let selected: string | null = null;
    const inspect = (url: string) => {
      const id = spotifyTrackId(url);
      if (id && !selected && !win.isDestroyed()) {
        selected = id;
        setImmediate(() => { if (!win.isDestroyed()) win.destroy(); });
      }
      return !!id;
    };
    web.setWindowOpenHandler(({ url }) => {
      inspect(url);
      return { action: "deny" };
    });
    web.on("will-navigate", (event, url) => {
      if (inspect(url) || !url.startsWith("https://open.spotify.com/")) event.preventDefault();
    });
    web.on("will-redirect", (event, url) => {
      if (!url.startsWith("https://open.spotify.com/")) event.preventDefault();
    });
    web.on("did-navigate-in-page", (_event, url, main) => { if (main) inspect(url); });
    web.on("did-navigate", (_event, url) => { inspect(url); });
    win.once("closed", () => { partition.removeListener("will-download", blockDownload); picker = null; resolve(selected); });
    void win.loadURL(searchUrl("spotify", query)).catch(() => {
      if (selected || win.isDestroyed()) return;
      reject(new Error("Spotify search unavailable"));
      win.destroy();
    });
  });
}
