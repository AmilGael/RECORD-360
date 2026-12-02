import type { Lang } from "@/i18n/dictionaries";

/** "18.48°N 69.93°O". Spanish writes west as O (oeste). */
export function formatCoords(lat: number, lng: number, lang: Lang): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : lang === "es" ? "O" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lng).toFixed(2)}°${ew}`;
}
