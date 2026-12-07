"use client";
import { useEffect, useState } from "react";
import { slowLoadPhase } from "@/lib/analytics/freshness";

/** Shows nothing for the first second, a geometry-matched skeleton until 10s, then a message. */
export function SlowLoad({
  label,
  slow,
  variant = "analitica",
}: {
  label: string;
  slow: string;
  variant?: "analitica" | "informes";
}) {
  const [phase, setPhase] = useState<"wait" | "skel" | "slow">("wait");
  useEffect(() => {
    const started = Date.now();
    const tick = window.setInterval(() => setPhase(slowLoadPhase(Date.now() - started)), 200);
    return () => window.clearInterval(tick);
  }, []);

  if (phase === "wait") return <div className="analitica-wait" aria-hidden="true" />;
  if (phase === "slow") return <p role="status" className="analitica-slow">{slow}</p>;

  if (variant === "informes") {
    return (
      <div className="skel mt-4" role="status" aria-label={label}>
        <div className="skel-line w-44 h-6 rounded-[var(--radius-sm)]" />
        <div className="repo-list p-4 flex flex-col gap-3">
          <div className="skel-block h-16 rounded-[var(--radius-sm)]" />
          <div className="skel-block h-16 rounded-[var(--radius-sm)]" />
          <div className="skel-block h-16 rounded-[var(--radius-sm)]" />
        </div>
      </div>
    );
  }

  return (
    <div className="skel mt-4" role="status" aria-label={label}>
      <div className="skel-kpi-grid">
        <div className="skel-block h-24 rounded-[var(--radius)]" />
        <div className="skel-block h-24 rounded-[var(--radius)]" />
      </div>
      <div className="analitica-charts-grid">
        <div className="skel-block h-56 rounded-[var(--radius)] analitica-chart-card is-full p-0" />
        <div className="skel-block h-52 rounded-[var(--radius)]" />
        <div className="skel-block h-52 rounded-[var(--radius)]" />
      </div>
    </div>
  );
}
