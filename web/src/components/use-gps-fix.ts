"use client";
import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { gpsErrorState, gpsFixState, type GpsState } from "@/lib/ui/gps";

/**
 * One GPS fix for a record form. Nothing is requested until the user starts the
 * record: spread `startProps` on the form, so a pointer press, a keystroke or a
 * changed field asks once. Focus alone does not ask, because the side sheet
 * focuses its first control when it opens.
 */
export function useGpsFix() {
  const [state, setState] = useState<GpsState>("idle");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const started = useRef(false);
  const requestId = useRef(0);

  const acquire = useCallback(() => {
    started.current = true;
    const id = ++requestId.current;
    setCoords(null);
    setState("acquiring");
    if (!("geolocation" in navigator)) { setState("unavailable"); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (id !== requestId.current) return;
        const { latitude, longitude } = pos.coords;
        const next = gpsFixState(latitude, longitude);
        if (next === "acquired") setCoords({ lat: latitude, lng: longitude });
        setState(next);
      },
      (err) => {
        if (id === requestId.current) setState(gpsErrorState(err.code));
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    );
  }, []);

  const start = useCallback(() => {
    if (!started.current) acquire();
  }, [acquire]);

  const reset = useCallback(() => {
    started.current = false;
    requestId.current++;
    setCoords(null);
    setState("idle");
  }, []);

  const startProps = {
    onPointerDown: start,
    onInput: start,
    onChange: start,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Tab" && e.key !== "Escape" && e.key !== "Shift") start();
    },
  };

  return { state, coords, acquire, start, reset, startProps };
}
