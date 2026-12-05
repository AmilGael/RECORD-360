import type { Lang } from "@/i18n/dictionaries";
import { formatCoords } from "@/lib/format/coords";
import { formatRecordTime } from "@/lib/format/datetime";

/**
 * Who asked, where, and when. A one-sided coordinate is not a place, so it
 * stays off the line. The role of the clock is the stored creation time.
 */
export function changeRequesterLine(input: {
  name: string | null;
  lat: number | null;
  lng: number | null;
  at: Date;
  lang: Lang;
  unknown: string;
}): string {
  const name = input.name?.trim() ? input.name.trim() : input.unknown;
  const coords =
    input.lat != null && input.lng != null && Number.isFinite(input.lat) && Number.isFinite(input.lng)
      ? formatCoords(input.lat, input.lng, input.lang)
      : null;
  const when = formatRecordTime(input.at, input.lang);
  return coords ? `${name} · ${coords} · ${when}` : `${name} · ${when}`;
}
