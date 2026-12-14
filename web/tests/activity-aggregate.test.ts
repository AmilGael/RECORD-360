import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import {
  buildActivityDashboard,
  groupMovementsByDay,
  isMovementUnread,
  parseActivityKind,
  parseWindowDays,
  windowStartDate,
} from "@/lib/activity/aggregate";
import { activeHomeTab, HOME_TABS } from "@/lib/home/tabs";
import type { AccessibleProjectRef, ActorInfo, RawActivityMovement } from "@/lib/activity/types";

const NOW = new Date("2026-12-14T16:00:00.000Z"); // 12:00 PM Santo Domingo
const WINDOW_START = windowStartDate(NOW, 14);

const PROJECTS: AccessibleProjectRef[] = [
  { id: "p-alpha", name: "Torre Alpha", coverImageKey: null },
  { id: "p-beta", name: "Residencial Beta", coverImageKey: null },
  { id: "p-quiet", name: "Edificio Quieto", coverImageKey: null },
];

const ACTORS = new Map<string, ActorInfo>([
  ["u-me", { id: "u-me", name: "Arq. Ana", role: "ADMIN" }],
  ["u-res", { id: "u-res", name: "Ing. Carlos", role: "RESIDENT" }],
  ["u-sup", { id: "u-sup", name: "Sup. Elena", role: "SUPERVISOR" }],
]);

function mv(overrides: Partial<RawActivityMovement> & Pick<RawActivityMovement, "id" | "kind" | "eventType" | "projectId" | "occurredAt">): RawActivityMovement {
  return {
    actorId: "u-res",
    title: "Avance",
    href: `/app/projects/${overrides.projectId}`,
    ...overrides,
  };
}

describe("activity query parsers & home tabs", () => {
  it("parses window days and falls back to 14", () => {
    expect(parseWindowDays(undefined)).toBe(14);
    expect(parseWindowDays("7")).toBe(7);
    expect(parseWindowDays("7d")).toBe(7);
    expect(parseWindowDays("14d")).toBe(14);
    expect(parseWindowDays("30")).toBe(30);
    expect(parseWindowDays("30D")).toBe(30);
    expect(parseWindowDays("999d")).toBe(14);
    expect(parseWindowDays("bad")).toBe(14);
  });

  it("parses activity kind strictly", () => {
    expect(parseActivityKind("registro")).toBe("registro");
    expect(parseActivityKind("solicitud")).toBe("solicitud");
    expect(parseActivityKind("documento")).toBe("documento");
    expect(parseActivityKind("informe")).toBe("informe");
    expect(parseActivityKind("firma")).toBe("firma");
    expect(parseActivityKind("estructura")).toBe("estructura");
    expect(parseActivityKind("unknown")).toBeUndefined();
    expect(parseActivityKind(undefined)).toBeUndefined();
  });

  it("resolves active home tab from pathname", () => {
    expect(HOME_TABS.map((t) => t.href)).toEqual(["/app", "/app/obras"]);
    expect(activeHomeTab("/app")).toBe("activity");
    expect(activeHomeTab("/app/")).toBe("activity");
    expect(activeHomeTab("/app/obras")).toBe("sites");
    expect(activeHomeTab("/app/obras/")).toBe("sites");
  });
});

describe("isMovementUnread", () => {
  const seen = new Map<string, Date>([
    ["p-alpha", new Date("2026-12-13T12:00:00.000Z")],
  ]);

  it("never marks the viewer's own movements as unread", () => {
    expect(
      isMovementUnread(
        { actorId: "u-me", projectId: "p-alpha", occurredAt: new Date("2026-12-14T15:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(false);

    expect(
      isMovementUnread(
        { actorId: "u-me", projectId: "p-beta", occurredAt: new Date("2026-12-14T15:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(false);
  });

  it("marks another user's movement unread only when strictly after seenAt", () => {
    expect(
      isMovementUnread(
        { actorId: "u-res", projectId: "p-alpha", occurredAt: new Date("2026-12-13T12:00:01.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(true);

    expect(
      isMovementUnread(
        { actorId: "u-res", projectId: "p-alpha", occurredAt: new Date("2026-12-13T12:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(false);

    expect(
      isMovementUnread(
        { actorId: "u-res", projectId: "p-alpha", occurredAt: new Date("2026-12-12T08:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(false);
  });

  it("treats movements inside the window on never-visited sites as unread", () => {
    expect(
      isMovementUnread(
        { actorId: "u-res", projectId: "p-beta", occurredAt: new Date("2026-12-10T10:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(true);

    // Before window start is not unread even when never visited.
    expect(
      isMovementUnread(
        { actorId: "u-res", projectId: "p-beta", occurredAt: new Date("2026-11-01T10:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(false);
  });

  it("marks unattributed structural movements unread after seenAt", () => {
    expect(
      isMovementUnread(
        { actorId: null, projectId: "p-alpha", occurredAt: new Date("2026-12-14T09:00:00.000Z") },
        "u-me",
        seen,
        WINDOW_START,
      ),
    ).toBe(true);
  });
});

describe("buildActivityDashboard", () => {
  const seen = new Map<string, Date>([
    ["p-alpha", new Date("2026-12-13T12:00:00.000Z")],
    ["p-quiet", new Date("2026-12-14T10:00:00.000Z")],
  ]);

  const rawMovements: RawActivityMovement[] = [
    // Inaccessible project — MUST be dropped completely (defense in depth).
    mv({
      id: "reg:leak",
      kind: "registro",
      eventType: "registro.created",
      projectId: "p-other-tenant",
      actorId: "u-res",
      occurredAt: new Date("2026-12-14T15:30:00.000Z"),
      title: "Secret leak",
    }),
    // Outside window — MUST be excluded.
    mv({
      id: "reg:too-old",
      kind: "registro",
      eventType: "registro.created",
      projectId: "p-alpha",
      actorId: "u-res",
      occurredAt: new Date("2026-11-20T12:00:00.000Z"),
    }),
    // Alpha: unread entry by Carlos
    mv({
      id: "reg:1",
      kind: "registro",
      eventType: "registro.created",
      projectId: "p-alpha",
      actorId: "u-res",
      occurredAt: new Date("2026-12-14T14:00:00.000Z"),
    }),
    // Alpha: own action by viewer -> read
    mv({
      id: "cr-res:1",
      kind: "solicitud",
      eventType: "request.integrated",
      projectId: "p-alpha",
      actorId: "u-me",
      occurredAt: new Date("2026-12-14T13:00:00.000Z"),
    }),
    // Alpha: earlier document before seenAt -> read
    mv({
      id: "doc:1",
      kind: "documento",
      eventType: "document.uploaded",
      projectId: "p-alpha",
      actorId: "u-sup",
      occurredAt: new Date("2026-12-12T10:00:00.000Z"),
    }),
    // Beta (never visited): 2 unread movements by Elena + 1 unattributed partida creation
    mv({
      id: "sig:1",
      kind: "firma",
      eventType: "signature.signed",
      projectId: "p-beta",
      actorId: "u-sup",
      occurredAt: new Date("2026-12-14T12:00:00.000Z"),
    }),
    mv({
      id: "inf:1",
      kind: "informe",
      eventType: "informe.generated",
      projectId: "p-beta",
      actorId: "u-sup",
      occurredAt: new Date("2026-12-14T11:00:00.000Z"),
    }),
    mv({
      id: "par-new:1",
      kind: "estructura",
      eventType: "partida.created",
      projectId: "p-beta",
      actorId: null,
      occurredAt: new Date("2026-12-14T09:00:00.000Z"),
      title: "Acero Nivel 4",
    }),
  ];

  it("drops inaccessible and out-of-window movements and computes summary counts", () => {
    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    expect(data.timeline.some((m) => m.projectId === "p-other-tenant")).toBe(false);
    expect(data.timeline.some((m) => m.id === "reg:too-old")).toBe(false);

    expect(data.summary.total).toBe(6);
    // Unread: reg:1 (alpha), sig:1 (beta), inf:1 (beta), par-new:1 (beta) => 4
    expect(data.summary.unread).toBe(4);
    expect(data.summary.byKind).toEqual({
      registro: 1,
      solicitud: 1,
      documento: 1,
      informe: 1,
      firma: 1,
      estructura: 1,
    });
    expect(data.summary.unreadByKind).toEqual({
      registro: 1,
      solicitud: 0,
      documento: 0,
      informe: 1,
      firma: 1,
      estructura: 1,
    });
  });

  it("orders sites by unread desc, then latest movement desc, keeping quiet sites", () => {
    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    expect(data.sites.map((s) => s.projectId)).toEqual(["p-beta", "p-alpha", "p-quiet"]);
    expect(data.sites[0].unreadCount).toBe(3);
    expect(data.sites[0].seenAt).toBeNull();
    expect(data.sites[1].unreadCount).toBe(1);
    expect(data.sites[1].lastMovement?.id).toBe("reg:1");
    expect(data.sites[2].totalCount).toBe(0);
    expect(data.sites[2].lastMovement).toBeNull();
  });

  it("groups participants cleanly and excludes unattributed structural creations", () => {
    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    expect(data.participants.map((p) => p.actorId)).toEqual(["u-sup", "u-res", "u-me"]);
    expect(data.participants[0]).toMatchObject({
      actorId: "u-sup",
      name: "Sup. Elena",
      totalCount: 3,
      unreadCount: 2,
      siteCount: 2,
    });
    expect(data.participants[1]).toMatchObject({
      actorId: "u-res",
      totalCount: 1,
      unreadCount: 1,
      siteCount: 1,
    });
    expect(data.participants[2]).toMatchObject({
      actorId: "u-me",
      totalCount: 1,
      unreadCount: 0,
      siteCount: 1,
    });
  });

  it("applies timeline filters without altering global aggregates or leaking inaccessible sites", () => {
    const filtered = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { projectId: "p-beta", actorId: "u-sup", onlyUnread: true },
    });

    expect(filtered.summary.total).toBe(6);
    expect(filtered.timeline.map((m) => m.id)).toEqual(["sig:1", "inf:1"]);

    // Filtering by an inaccessible projectId must return 0 timeline items.
    const probed = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { projectId: "p-other-tenant" },
    });
    expect(probed.timeline).toEqual([]);
    expect(probed.filteredTotal).toBe(0);
  });
});

describe("groupMovementsByDay", () => {
  it("groups instants by calendar day in America/Santo_Domingo (UTC-4)", () => {
    const base = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: [
        // 2026-12-14 01:30 UTC -> 2026-12-13 21:30 in Santo Domingo
        mv({ id: "m1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", occurredAt: new Date("2026-12-14T01:30:00.000Z") }),
        // 2026-12-14 05:00 UTC -> 2026-12-14 01:00 in Santo Domingo
        mv({ id: "m2", kind: "registro", eventType: "registro.created", projectId: "p-alpha", occurredAt: new Date("2026-12-14T05:00:00.000Z") }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    const groups = groupMovementsByDay(base.timeline, "America/Santo_Domingo");
    expect(groups.map((g) => g.dayKey)).toEqual(["2026-12-14", "2026-12-13"]);
    expect(groups[0].movements.map((m) => m.id)).toEqual(["m2"]);
    expect(groups[1].movements.map((m) => m.id)).toEqual(["m1"]);
  });
});

describe("activity dictionary parity and vocabulary", () => {
  function keyPaths(obj: Record<string, unknown>, prefix = ""): string[] {
    return Object.entries(obj)
      .flatMap(([k, v]) => {
        const p = prefix ? `${prefix}.${k}` : k;
        return v && typeof v === "object" ? keyPaths(v as Record<string, unknown>, p) : [p];
      })
      .sort();
  }

  function values(obj: Record<string, unknown>): string[] {
    return Object.values(obj).flatMap((v) =>
      typeof v === "string" ? [v] : v && typeof v === "object" ? values(v as Record<string, unknown>) : [],
    );
  }

  it("matches es and en key shapes identically", () => {
    expect(keyPaths(dictionaries.es.activity)).toEqual(keyPaths(dictionaries.en.activity));
  });

  it("contains no software jargon or emoji in es or en", () => {
    for (const lang of ["es", "en"] as const) {
      for (const text of values(dictionaries[lang].activity)) {
        expect(text.toLowerCase()).not.toMatch(/\b(feed|commit|commits|repo|repos|pull request)\b/);
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
});
