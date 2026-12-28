import { shell } from "electron";
import { existsSync } from "node:fs";
import { join, normalize } from "node:path";

const samePath = (a: string, b: string) => normalize(a).toLowerCase() === normalize(b).toLowerCase();

// NSIS preserves shortcuts during in-place updates. Repair the standard and
// shortened names without creating links, changing their arguments or touching
// another install, a portable copy or an explicitly chosen custom icon.
export function refreshPlayerShortcuts(desktop: string, exe: string, resources: string) {
  const icon = join(resources, "sc-player.ico");
  if (!existsSync(icon)) return;
  for (const name of ["SC Player Жидкое стекло.lnk", "SC Player.lnk", "Custom SC Player.lnk"]) {
    const path = join(desktop, name);
    if (!existsSync(path)) continue;
    try {
      const current = shell.readShortcutLink(path);
      if (!samePath(current.target, exe)) continue;
      if (current.icon && samePath(current.icon, icon) && current.iconIndex === 0) continue;
      if (current.icon && !samePath(current.icon, exe) && !samePath(current.icon, icon) && existsSync(current.icon)) continue;
      shell.writeShortcutLink(path, "update", { target: current.target, icon, iconIndex: 0 });
    } catch {
      // A broken link or a read-only desktop must not prevent startup.
    }
  }
}
