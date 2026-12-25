import { useT } from "@/i18n";
import { useSettings } from "@/state/settings";

/** Both appearance menus change the same setting without remounting the player. */
export default function SkinPicker() {
  const t = useT();
  const skin = useSettings((s) => s.prefs.skin);
  const setPref = useSettings((s) => s.setPref);
  return (
    <div role="group" aria-label={t.design} className="s-seg skin-picker">
      {(["studio", "glass"] as const).map((id) => (
        <button key={id} type="button" aria-pressed={skin === id} className={skin === id ? "on" : ""} onClick={() => setPref("skin", id)}>
          <span className={`skin-sample ${id}`} aria-hidden="true" />
          {id === "studio" ? t.skinStudio : t.skinGlass}
        </button>
      ))}
    </div>
  );
}
