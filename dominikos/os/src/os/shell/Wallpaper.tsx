import { useSaver } from '../screensaver/store';
import { WALLPAPERS, wallpaperUrl } from '../screensaver/settings';

/** The chosen desktop picture (§5.6) — a solid colour paints before the SVG loads. */
export function Wallpaper() {
  const id = useSaver((s) => s.settings.wallpaper);
  const pick = WALLPAPERS.find((w) => w.id === id) ?? WALLPAPERS[0];
  return (
    <div
      className="wallpaper"
      aria-hidden="true"
      data-wallpaper={pick.id}
      style={{ backgroundImage: `url(${wallpaperUrl(pick.id)})`, backgroundColor: pick.solid }}
    />
  );
}
