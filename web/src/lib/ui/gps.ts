export type GpsState = "idle" | "acquiring" | "acquired" | "denied" | "unavailable" | "timeout" | "invalid";

export function gpsFixState(lat: number, lng: number): "acquired" | "invalid" {
  const ok = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return ok ? "acquired" : "invalid";
}

/** GeolocationPositionError codes: 1 denied, 2 unavailable, 3 timeout. */
export function gpsErrorState(code: number): "denied" | "unavailable" | "timeout" {
  return code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
}
