import { useT } from "@/i18n";
import { useSettings } from "@/state/settings";

const icons = {
  off: "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0ZM6 6l12 12",
  snow: "M12 2v20M3.34 7l17.32 10M3.34 17 20.66 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10.6l4-1.1L7 5.4M17 18.6l-1-4.1 4-1.1M7 18.6l1-4.1-4-1.1M20 10.6l-4-1.1 1-4.1",
  rain: "M5 14a4 4 0 0 1 .8-7.9A6.2 6.2 0 0 1 17.5 8a3.3 3.3 0 0 1 1 6.4M9 13l-2 5m7-5-3 8m7-4-1.3 3.5",
};

/** Both appearance menus control one local effect, independent of the current wallpaper. */
export default function WeatherPicker() {
  const t = useT();
  const weather = useSettings((s) => s.prefs.weather);
  const setPref = useSettings((s) => s.setPref);
  return (
    <div role="group" aria-label={t.weather} className="s-seg weather-picker">
      {(["off", "snow", "rain"] as const).map((id) => (
        <button key={id} type="button" aria-pressed={weather === id} className={weather === id ? "on" : ""} onClick={() => setPref("weather", id)}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={icons[id]} />
          </svg>
          {id === "off" ? t.weatherOff : t[id]}
        </button>
      ))}
    </div>
  );
}
