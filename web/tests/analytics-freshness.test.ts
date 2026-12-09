import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

// R-16: production is serverless, so anything remembered in one instance goes
// stale or leaks between viewers. Every request reads the obra as it is now.

const viewer = { id: "u1", companyId: "co", role: "ADMIN" };
const getProjectAnalytics = vi.fn();
const loadHeadlineCounts = vi.fn();

vi.mock("@/lib/auth/session", () => ({ requireFreshSession: async () => viewer }));
vi.mock("@/i18n/server", () => ({ getDict: async () => ({ lang: "es", t: dictionaries.es }) }));
vi.mock("@/lib/project/load", () => ({ loadProject: async () => ({ id: "obra", segments: [], partidas: [] }) }));
vi.mock("@/lib/analytics/project", () => ({ getProjectAnalytics }));
vi.mock("@/lib/analytics/kpis", () => ({ loadHeadlineCounts }));
vi.mock("@/components/analitica-tab", () => ({ AnaliticaTab: () => null }));

const analytics = {
  weekly: { weeks: [], last7Days: 3 },
  photo: { overall: { total: 0, withPhoto: 0, pct: 0 }, byBloque: [] },
  status: [],
  requests: { open: 1, byKindSeverity: [], criticalAlerts: 0, openAlerts: [] },
  lastActivity: [],
  authors: [],
};

type Node = ReactElement<Record<string, never>>;

async function render() {
  const { default: Page } = await import("@/app/app/projects/[id]/analitica/page");
  const tree = (await Page({ params: Promise.resolve({ id: "obra" }) })) as ReactElement<{ children: Node[] }>;
  const [summary, suspense] = tree.props.children;
  const detail = (suspense.props as unknown as { children: ReactElement }).children;
  const load = detail.type as (props: unknown) => Promise<unknown>;
  return { general: (summary.props as unknown as { general: { openCambios: number } }).general, detail: () => load(detail.props) };
}

describe("analytics freshness", () => {
  beforeEach(() => {
    getProjectAnalytics.mockReset();
    loadHeadlineCounts.mockReset();
  });

  it("shows a write on the very next request", async () => {
    loadHeadlineCounts
      .mockResolvedValueOnce({ openCambios: 1, criticalAlerts: 0, overdueReminders: 0 })
      .mockResolvedValueOnce({ openCambios: 2, criticalAlerts: 0, overdueReminders: 0 });
    expect((await render()).general.openCambios).toBe(1);
    expect((await render()).general.openCambios).toBe(2);
  });

  it("does not hand one viewer's lost access to the next one", async () => {
    loadHeadlineCounts.mockResolvedValue({ openCambios: 0, criticalAlerts: 0, overdueReminders: 0 });
    getProjectAnalytics.mockResolvedValueOnce(null).mockResolvedValueOnce(analytics);
    expect(await (await render()).detail()).toBeNull();
    expect(await (await render()).detail()).not.toBeNull();
  });
});
