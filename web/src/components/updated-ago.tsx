"use client";
import { useEffect, useState } from "react";
import { Clock } from "@/components/icons";
import { updatedAgoLabel } from "@/lib/analytics/freshness";

// When this browser first showed each server render. Counting from here, not
// from the server's clock, survives a wrong device clock, and a page restored
// with "back" keeps the age of the figures it shows.
const firstSeen = new Map<number, number>();

export function UpdatedAgo({ generatedAt, justNow, minutes }: { generatedAt: number; justNow: string; minutes: string }) {
  const [label, setLabel] = useState(justNow);
  useEffect(() => {
    const since = firstSeen.get(generatedAt) ?? Date.now();
    firstSeen.set(generatedAt, since);
    const tick = () => setLabel(updatedAgoLabel(since, Date.now(), { justNow, minutes }));
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [generatedAt, justNow, minutes]);
  return (
    <p className="analitica-updated">
      <Clock size={13} />
      <span>{label}</span>
    </p>
  );
}
