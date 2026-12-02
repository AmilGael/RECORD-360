"use client";
import { useEffect, useState } from "react";
import { slowLoadPhase } from "@/lib/analytics/freshness";

/** Shows nothing for the first second, a skeleton until 10s, then a message. */
export function SlowLoad({ label, slow }: { label: string; slow: string }) {
  const [phase, setPhase] = useState<"wait" | "skel" | "slow">("wait");
  useEffect(() => {
    const started = Date.now();
    const tick = window.setInterval(() => setPhase(slowLoadPhase(Date.now() - started)), 200);
    return () => window.clearInterval(tick);
  }, []);
  if (phase === "wait") return <div className="analitica-wait" aria-hidden="true" />;
  if (phase === "slow") return <p role="status" className="analitica-slow">{slow}</p>;
  return (
    <div className="skel" role="status" aria-label={label}>
      <div className="skel-line" />
      <div className="skel-block" style={{ height: 180 }} />
    </div>
  );
}
