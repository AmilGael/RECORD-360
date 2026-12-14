import { describe, expect, it } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";
import {
  buildActivityDashboard,
  buildStatSheetGroups,
  collapseConsecutiveMovements,
  computeStatCounts,
  groupMovementsByDay,
  groupTimelineEntriesByDay,
  isMovementUnread,
  parseActivityKind,
  parseSheetKind,
  parseTimelineLimit,
  parseWindowDays,
  partitionSitesByActivity,
  previousCalendarDay,
  resolveInitialSheet,
  selectSheetMovements,
  TIMELINE_INITIAL_LIMIT,
  TIMELINE_MAX_LIMIT,
  windowStartDate,
} from "@/lib/activity/aggregate";
import { ACTIVITY_SHEET_KINDS } from "@/lib/activity/types";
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

  it("parses and clamps timeline limit URL param", () => {
    expect(parseTimelineLimit(undefined)).toBe(TIMELINE_INITIAL_LIMIT);
    expect(parseTimelineLimit("bad")).toBe(TIMELINE_INITIAL_LIMIT);
    expect(parseTimelineLimit("10")).toBe(TIMELINE_INITIAL_LIMIT);
    expect(parseTimelineLimit("50")).toBe(50);
    expect(parseTimelineLimit("100")).toBe(100);
    expect(parseTimelineLimit("9999")).toBe(TIMELINE_MAX_LIMIT);
  });

  it("parses sheet kind strictly", () => {
    expect(parseSheetKind("unread")).toBe("unread");
    expect(parseSheetKind("registro")).toBe("registro");
    expect(parseSheetKind("solicitud")).toBe("solicitud");
    expect(parseSheetKind("documento")).toBe("documento");
    expect(parseSheetKind("firma")).toBe("firma");
    expect(parseSheetKind("informe")).toBeUndefined();
    expect(parseSheetKind("unknown")).toBeUndefined();
    expect(parseSheetKind(undefined)).toBeUndefined();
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

  it("filters timeline by nodeId", () => {
    const locatedMovements: RawActivityMovement[] = [
      mv({
        id: "reg:seg-a",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-alpha",
        actorId: "u-res",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        location: {
          segmentId: "seg-a",
          segmentName: "Bloque A",
          partidaId: "pt-1",
          partidaName: "Losa N1",
        },
      }),
      mv({
        id: "reg:seg-b",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-alpha",
        actorId: "u-sup",
        occurredAt: new Date("2026-12-14T14:00:00.000Z"),
        location: {
          segmentId: "seg-b",
          segmentName: "Bloque B",
          partidaId: "pt-2",
          partidaName: "Muros N1",
        },
      }),
      mv({
        id: "doc:alpha",
        kind: "documento",
        eventType: "document.uploaded",
        projectId: "p-alpha",
        actorId: "u-sup",
        occurredAt: new Date("2026-12-14T13:00:00.000Z"),
        location: { segmentId: null, segmentName: null, partidaId: null, partidaName: null },
      }),
    ];

    const byBloque = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements: locatedMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "s:seg-a" },
    });

    expect(byBloque.activeNodeId).toBe("s:seg-a");
    expect(byBloque.timeline.map((m) => m.id)).toEqual(["reg:seg-a"]);
    expect(byBloque.filteredTotal).toBe(1);
    // Global summary and all movements remain unaffected by node scope.
    expect(byBloque.summary.total).toBe(3);
    expect(byBloque.movements).toHaveLength(3);
  });

  it("ignores unknown or inaccessible nodeId and keeps whole-dashboard scope", () => {
    const res = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "p:p-other-tenant" },
    });

    expect(res.activeNodeId).toBeNull();
    expect(res.timeline).toHaveLength(6);
    expect(res.filteredTotal).toBe(6);

    const ghost = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: seen,
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "pt:deleted-partida" },
    });

    expect(ghost.activeNodeId).toBeNull();
    expect(ghost.timeline).toHaveLength(6);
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

describe("partitionSitesByActivity", () => {
  it("splits active sites from quiet sites while preserving sort order", () => {
    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements: [
        mv({ id: "m1", kind: "registro", eventType: "registro.created", projectId: "p-beta", occurredAt: new Date("2026-12-14T14:00:00.000Z") }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    const { active, quiet } = partitionSitesByActivity(data.sites);
    expect(active.map((s) => s.projectId)).toEqual(["p-beta"]);
    expect(quiet.map((s) => s.projectId)).toEqual(["p-quiet", "p-alpha"].sort((a, b) =>
      PROJECTS.find((p) => p.id === a)!.name.localeCompare(PROJECTS.find((p) => p.id === b)!.name),
    ));
  });
});

describe("collapseConsecutiveMovements & groupTimelineEntriesByDay", () => {
  it("collapses 20 consecutive identical uploads by the same person on the same site into one grouped row", () => {
    const rawMovements: RawActivityMovement[] = Array.from({ length: 20 }, (_, i) =>
      mv({
        id: `doc:${i + 1}`,
        kind: "documento",
        eventType: "document.uploaded",
        projectId: "p-alpha",
        actorId: "u-res",
        occurredAt: new Date(NOW.getTime() - i * 10_000), // 10s apart
        title: `Plano ${i + 1}.pdf`,
        href: "/app/projects/p-alpha/planos",
      }),
    );

    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    const entries = collapseConsecutiveMovements(data.timeline, { tz: "America/Santo_Domingo" });
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe("group");
    if (entries[0].type === "group") {
      expect(entries[0].count).toBe(20);
      expect(entries[0].eventType).toBe("document.uploaded");
      expect(entries[0].actorName).toBe("Ing. Carlos");
      expect(entries[0].projectName).toBe("Torre Alpha");
      expect(entries[0].href).toBe("/app/projects/p-alpha/planos");
      expect(entries[0].items).toHaveLength(20);
      expect(entries[0].occurredAt).toEqual(rawMovements[0].occurredAt);
      expect(entries[0].startedAt).toEqual(rawMovements[19].occurredAt);
    }
  });

  it("does not collapse across different actors, sites, event types, unread boundaries, gaps, or days", () => {
    const seen = new Map<string, Date>([
      ["p-alpha", new Date("2026-12-14T15:50:00.000Z")],
    ]);
    const rawMovements: RawActivityMovement[] = [
      // Unread pair by u-res on p-alpha -> should collapse to 1 group of 2
      mv({ id: "d1", kind: "documento", eventType: "document.uploaded", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:56:00.000Z"), href: "/app/projects/p-alpha/planos" }),
      mv({ id: "d2", kind: "documento", eventType: "document.uploaded", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:55:00.000Z"), href: "/app/projects/p-alpha/planos" }),
      // Read item by same actor/site/type just before seenAt -> separate single
      mv({ id: "d3", kind: "documento", eventType: "document.uploaded", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:49:00.000Z"), href: "/app/projects/p-alpha/planos" }),
      // Different actor right after -> separate single
      mv({ id: "d4", kind: "documento", eventType: "document.uploaded", projectId: "p-alpha", actorId: "u-sup", occurredAt: new Date("2026-12-14T15:48:00.000Z"), href: "/app/projects/p-alpha/planos" }),
      // Different site -> separate single
      mv({ id: "d5", kind: "documento", eventType: "document.uploaded", projectId: "p-beta", actorId: "u-sup", occurredAt: new Date("2026-12-14T15:47:00.000Z"), href: "/app/projects/p-beta/planos" }),
      // Same actor & site & type, but 2 hours earlier (> 15m gap) -> separate single
      mv({ id: "d6", kind: "documento", eventType: "document.uploaded", projectId: "p-beta", actorId: "u-sup", occurredAt: new Date("2026-12-14T13:00:00.000Z"), href: "/app/projects/p-beta/planos" }),
      // Different local day (2026-12-13 23:58 Santo Domingo = 2026-12-14T03:58Z) vs next day (04:02Z = 00:02)
      mv({ id: "d7", kind: "documento", eventType: "document.uploaded", projectId: "p-beta", actorId: "u-sup", occurredAt: new Date("2026-12-14T04:02:00.000Z"), href: "/app/projects/p-beta/planos" }),
      mv({ id: "d8", kind: "documento", eventType: "document.uploaded", projectId: "p-beta", actorId: "u-sup", occurredAt: new Date("2026-12-14T03:58:00.000Z"), href: "/app/projects/p-beta/planos" }),
    ];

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

    const entries = collapseConsecutiveMovements(data.timeline, { tz: "America/Santo_Domingo" });
    expect(entries.map((e) => (e.type === "group" ? `group:${e.count}` : e.id))).toEqual([
      "group:2",
      "d3",
      "d4",
      "d5",
      "d6",
      "d7",
      "d8",
    ]);

    const dayGroups = groupTimelineEntriesByDay(entries, "America/Santo_Domingo");
    expect(dayGroups.map((g) => g.dayKey)).toEqual(["2026-12-14", "2026-12-13"]);
    expect(dayGroups[0].entries).toHaveLength(6);
    expect(dayGroups[1].entries).toHaveLength(1);
  });

  it("links grouped movements across distinct partidas to the site and distinct requests to solicitudes", () => {
    const rawMovements: RawActivityMovement[] = [
      mv({ id: "r1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:02:00.000Z"), href: "/app/partidas/par-1" }),
      mv({ id: "r2", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:01:00.000Z"), href: "/app/partidas/par-2" }),
      mv({ id: "c1", kind: "solicitud", eventType: "request.opened", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T14:02:00.000Z"), href: "/app/projects/p-alpha/cambios/cr-1" }),
      mv({ id: "c2", kind: "solicitud", eventType: "request.opened", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T14:01:00.000Z"), href: "/app/projects/p-alpha/cambios/cr-2" }),
    ];

    const data = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements,
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });

    const entries = collapseConsecutiveMovements(data.timeline, { tz: "America/Santo_Domingo" });
    expect(entries).toHaveLength(2);
    expect(entries[0].type === "group" && entries[0].href).toBe("/app/projects/p-alpha");
    expect(entries[1].type === "group" && entries[1].href).toBe("/app/projects/p-alpha/solicitudes");
  });
});

describe("header stat counts and side sheet parity", () => {
  it("derives header unread & kind counts from the exact same source as side sheet groups", () => {
    const seen = new Map<string, Date>([
      ["p-alpha", new Date("2026-12-13T12:00:00.000Z")],
    ]);
    const rawMovements: RawActivityMovement[] = [
      // Unread registro, solicitud, documento, firma, informe, estructura
      mv({ id: "reg:1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-14T15:00:00.000Z") }),
      mv({ id: "reg:2", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-me", occurredAt: new Date("2026-12-14T14:50:00.000Z") }), // own -> read
      mv({ id: "sol:1", kind: "solicitud", eventType: "request.opened", projectId: "p-beta", actorId: "u-sup", occurredAt: new Date("2026-12-14T14:40:00.000Z") }),
      mv({ id: "doc:1", kind: "documento", eventType: "document.uploaded", projectId: "p-beta", actorId: "u-res", occurredAt: new Date("2026-12-14T14:30:00.000Z") }),
      mv({ id: "sig:1", kind: "firma", eventType: "signature.signed", projectId: "p-alpha", actorId: "u-sup", occurredAt: new Date("2026-12-14T14:20:00.000Z") }),
      mv({ id: "inf:1", kind: "informe", eventType: "informe.generated", projectId: "p-alpha", actorId: "u-sup", occurredAt: new Date("2026-12-14T14:10:00.000Z") }),
      mv({ id: "est:1", kind: "estructura", eventType: "partida.created", projectId: "p-alpha", actorId: null, occurredAt: new Date("2026-12-14T14:00:00.000Z") }),
      // Read movement before seenAt
      mv({ id: "reg:old", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date("2026-12-12T10:00:00.000Z") }),
    ];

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

    const headerCounts = computeStatCounts(data.movements);
    expect(headerCounts.unread).toBe(data.summary.unread);
    expect(headerCounts.unread).toBe(6);

    for (const sheetKind of ACTIVITY_SHEET_KINDS) {
      const sheet = buildStatSheetGroups(data.movements, sheetKind);
      const selected = selectSheetMovements(data.movements, sheetKind);
      const groupedItemCount = sheet.groups.reduce((sum, g) => sum + g.items.length, 0);

      expect(headerCounts[sheetKind]).toBe(sheet.total);
      expect(sheet.total).toBe(selected.length);
      expect(groupedItemCount).toBe(headerCounts[sheetKind]);
    }
  });

  it("gates initialSheet when count is 0 or totalSites is 0", () => {
    const emptyData = buildActivityDashboard({
      projects: [],
      rawMovements: [],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    expect(resolveInitialSheet("registro", emptyData)).toBeUndefined();
    expect(resolveInitialSheet("unread", emptyData)).toBeUndefined();

    const withOneRegistro = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: [
        mv({ id: "reg:1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: NOW }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    expect(resolveInitialSheet("registro", withOneRegistro)).toBe("registro");
    expect(resolveInitialSheet("unread", withOneRegistro)).toBe("unread");
    expect(resolveInitialSheet("firma", withOneRegistro)).toBeUndefined();
    expect(resolveInitialSheet("solicitud", withOneRegistro)).toBeUndefined();
    expect(resolveInitialSheet(undefined, withOneRegistro)).toBeUndefined();
  });

  it("computes previousCalendarDay accurately across DST, month, year, and leap boundaries", () => {
    expect(previousCalendarDay("2026-03-09")).toBe("2026-03-08"); // US spring-forward DST
    expect(previousCalendarDay("2026-11-02")).toBe("2026-11-01"); // US fall-back DST
    expect(previousCalendarDay("2026-01-01")).toBe("2025-12-31"); // year rollover
    expect(previousCalendarDay("2024-03-01")).toBe("2024-02-29"); // leap year
    expect(previousCalendarDay("2026-03-01")).toBe("2026-02-28"); // non-leap year
  });
});

describe("buildActivityDashboard edge cases and window boundaries", () => {
  it("handles zero projects cleanly", () => {
    const data = buildActivityDashboard({
      projects: [],
      rawMovements: [
        mv({ id: "reg:1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: NOW }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    expect(data.totalSites).toBe(0);
    expect(data.tree).toEqual([]);
    expect(data.sites).toEqual([]);
    expect(data.movements).toEqual([]);
    expect(data.timeline).toEqual([]);
    expect(data.activeNodeId).toBeNull();
  });

  it("handles all-quiet sites, nodeId 'quiet', nodeId of a quiet obra, and nodeId of a capped hidden child", () => {
    const allQuiet = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements: [],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    expect(allQuiet.summary.total).toBe(0);
    expect(allQuiet.tree).toHaveLength(1);
    expect(allQuiet.tree[0].id).toBe("quiet");
    expect(allQuiet.tree[0].children).toHaveLength(3);

    // nodeId "quiet" is rejected and falls back to whole dashboard
    const quietParam = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements: [
        mv({ id: "reg:1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: NOW }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "quiet" },
    });
    expect(quietParam.activeNodeId).toBeNull();
    expect(quietParam.timeline).toHaveLength(1);

    // nodeId of a quiet obra (inside the quiet-group) is accepted and scopes timeline to empty
    const quietObraParam = buildActivityDashboard({
      projects: PROJECTS,
      rawMovements: [
        mv({ id: "reg:1", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: NOW }),
      ],
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "p:p-quiet" },
    });
    expect(quietObraParam.activeNodeId).toBe("p:p-quiet");
    expect(quietObraParam.timeline).toEqual([]);

    // nodeId of a capped hidden child (>12 partidas under one bloque) is rejected -> whole-dashboard scope
    const manyPartidas: RawActivityMovement[] = Array.from({ length: 15 }, (_, i) =>
      mv({
        id: `reg:cap-${i}`,
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-alpha",
        actorId: "u-res",
        occurredAt: new Date(NOW.getTime() - i * 60_000),
        location: {
          segmentId: "seg-1",
          segmentName: "Bloque 1",
          partidaId: `pt-${i}`,
          partidaName: `Partida ${i}`,
        },
      }),
    );
    const hiddenChildParam = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: manyPartidas,
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
      filters: { nodeId: "pt:pt-14" },
    });
    expect(hiddenChildParam.activeNodeId).toBeNull();
    expect(hiddenChildParam.timeline).toHaveLength(15);
  });

  it("enforces exact inclusive 7, 14, and 30 day UTC window boundaries", () => {
    for (const days of [7, 14, 30] as const) {
      const since = windowStartDate(NOW, days);
      expect(NOW.getTime() - since.getTime()).toBe(days * 86_400_000);

      const data = buildActivityDashboard({
        projects: [PROJECTS[0]],
        rawMovements: [
          mv({ id: "at-boundary", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date(since.getTime()) }),
          mv({ id: "just-outside", kind: "registro", eventType: "registro.created", projectId: "p-alpha", actorId: "u-res", occurredAt: new Date(since.getTime() - 1) }),
        ],
        seenByProject: new Map(),
        actorsById: ACTORS,
        viewerId: "u-me",
        windowDays: days,
        since,
        now: NOW,
      });
      expect(data.movements.map((m) => m.id)).toEqual(["at-boundary"]);
    }
  });

  it("splits collapseConsecutiveMovements past 60m max span and separates null-actor distinct fallback names", () => {
    // 8 consecutive entries spaced 10m apart (gap <= 15m, total span 70m > 60m):
    // entries 0..6 span 60m (15:00 down to 14:00) -> group of 7; entry 7 at 13:50 exceeds 60m -> splits to single.
    const rawSpan = Array.from({ length: 8 }, (_, i) =>
      mv({
        id: `span-${i}`,
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-alpha",
        actorId: "u-res",
        occurredAt: new Date(Date.UTC(2026, 11, 14, 15, 0, 0) - i * 10 * 60_000),
      }),
    );
    const dataSpan = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: rawSpan,
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    const collapsedSpan = collapseConsecutiveMovements(dataSpan.timeline);
    expect(collapsedSpan).toHaveLength(2);
    expect(collapsedSpan[0].type === "group" && collapsedSpan[0].count).toBe(7);
    expect(collapsedSpan[1].type).toBe("single");

    // Null-actor rows with different fallback names must NOT merge; same fallback name DOES merge.
    const rawNullActors: RawActivityMovement[] = [
      mv({ id: "sig-a1", kind: "firma", eventType: "signature.signed", projectId: "p-alpha", actorId: null, actorNameFallback: "Ing. Alicia", occurredAt: new Date("2026-12-14T15:05:00.000Z") }),
      mv({ id: "sig-a2", kind: "firma", eventType: "signature.signed", projectId: "p-alpha", actorId: null, actorNameFallback: "Ing. Alicia", occurredAt: new Date("2026-12-14T15:03:00.000Z") }),
      mv({ id: "sig-b1", kind: "firma", eventType: "signature.signed", projectId: "p-alpha", actorId: null, actorNameFallback: "Ing. Bruno", occurredAt: new Date("2026-12-14T15:01:00.000Z") }),
    ];
    const dataNull = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: rawNullActors,
      seenByProject: new Map(),
      actorsById: ACTORS,
      viewerId: "u-me",
      windowDays: 14,
      since: WINDOW_START,
      now: NOW,
    });
    const collapsedNull = collapseConsecutiveMovements(dataNull.timeline);
    expect(collapsedNull).toHaveLength(2);
    expect(collapsedNull[0].type === "group" && collapsedNull[0].count).toBe(2);
    expect(collapsedNull[0].type === "group" && collapsedNull[0].actorName).toBe("Ing. Alicia");
    expect(collapsedNull[1].type === "single" && collapsedNull[1].movement.actorName).toBe("Ing. Bruno");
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
    const eventKeys = Object.keys(dictionaries.es.activity.events).sort();
    expect(Object.keys(dictionaries.es.activity.groupedWithActor).sort()).toEqual(eventKeys);
    expect(Object.keys(dictionaries.es.activity.groupedNoActor).sort()).toEqual(eventKeys);
    expect(Object.keys(dictionaries.en.activity.groupedWithActor).sort()).toEqual(eventKeys);
    expect(Object.keys(dictionaries.en.activity.groupedNoActor).sort()).toEqual(eventKeys);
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
