import { describe, expect, it } from "vitest";
import {
  buildActivityTree,
  defaultExpanded,
  findNodePath,
  nodeMatches,
} from "@/lib/activity/tree";
import { buildActivityDashboard, windowStartDate } from "@/lib/activity/aggregate";
import type {
  AccessibleProjectRef,
  ActivityMovement,
  ActorInfo,
  RawActivityMovement,
} from "@/lib/activity/types";

const NOW = new Date("2026-12-14T16:00:00.000Z");

const PROJECTS: AccessibleProjectRef[] = [
  { id: "p-1", name: "Torre Norte", coverImageKey: null },
  { id: "p-2", name: "Plaza Sur", coverImageKey: null },
  { id: "p-3", name: "Residencial Oeste", coverImageKey: null },
];

function mv(
  overrides: Partial<ActivityMovement> &
    Pick<ActivityMovement, "id" | "kind" | "eventType" | "projectId" | "occurredAt">,
): ActivityMovement {
  const project = PROJECTS.find((p) => p.id === overrides.projectId);
  return {
    projectName: project?.name ?? "Obra",
    actorId: "u-res",
    actorName: "Ing. Carlos",
    actorRole: "RESIDENT",
    unread: false,
    title: "Avance",
    href: `/app/projects/${overrides.projectId}`,
    ...overrides,
  };
}

describe("buildActivityTree", () => {
  it("rolls up counts from partida and planos up to bloque and obra", () => {
    const movements: ActivityMovement[] = [
      mv({
        id: "reg:1",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        unread: true,
        actorName: "Ing. Carlos",
        href: "/app/partidas/pt-a",
        location: {
          segmentId: "seg-x",
          segmentName: "Bloque X",
          partidaId: "pt-a",
          partidaName: "Partida A",
        },
      }),
      mv({
        id: "reg:2",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T14:00:00.000Z"),
        unread: false,
        actorName: "Sup. Elena",
        href: "/app/partidas/pt-a",
        location: {
          segmentId: "seg-x",
          segmentName: "Bloque X",
          partidaId: "pt-a",
          partidaName: "Partida A",
        },
      }),
      mv({
        id: "doc:1",
        kind: "documento",
        eventType: "document.uploaded",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T13:00:00.000Z"),
        unread: false,
        actorName: "Arq. Ana",
        href: "/app/projects/p-1/planos",
        location: {
          segmentId: null,
          segmentName: null,
          partidaId: null,
          partidaName: null,
        },
      }),
    ];

    const tree = buildActivityTree(movements, [PROJECTS[0]]);
    expect(tree).toHaveLength(1);

    const obra = tree[0];
    expect(obra.id).toBe("p:p-1");
    expect(obra.kind).toBe("obra");
    expect(obra.total).toBe(3);
    expect(obra.unread).toBe(1);
    expect(obra.lastActorName).toBe("Ing. Carlos");
    expect(obra.lastAt).toEqual(new Date("2026-12-14T15:00:00.000Z"));

    const bloqueX = obra.children.find((c) => c.id === "s:seg-x");
    expect(bloqueX).toBeDefined();
    expect(bloqueX?.kind).toBe("bloque");
    expect(bloqueX?.total).toBe(2);
    expect(bloqueX?.unread).toBe(1);

    const partidaA = bloqueX?.children.find((c) => c.id === "pt:pt-a");
    expect(partidaA).toBeDefined();
    expect(partidaA?.kind).toBe("partida");
    expect(partidaA?.total).toBe(2);
    expect(partidaA?.unread).toBe(1);
    expect(partidaA?.href).toBe("/app/partidas/pt-a");

    const planos = obra.children.find((c) => c.id === "pl:p-1");
    expect(planos).toBeDefined();
    expect(planos?.kind).toBe("planos");
    expect(planos?.total).toBe(1);
    expect(planos?.unread).toBe(0);
    expect(planos?.href).toBe("/app/projects/p-1/planos");
  });

  it("places a partida without bloque under sin-bloque instead of dropping it", () => {
    const movements: ActivityMovement[] = [
      mv({
        id: "reg:nb",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        unread: true,
        href: "/app/partidas/pt-loose",
        location: {
          segmentId: null,
          segmentName: null,
          partidaId: "pt-loose",
          partidaName: "Cimentación general",
        },
      }),
    ];

    const tree = buildActivityTree(movements, [PROJECTS[0]]);
    const obra = tree[0];
    const sinBloque = obra.children.find((c) => c.id === "nb:p-1");
    expect(sinBloque).toBeDefined();
    expect(sinBloque?.kind).toBe("sin-bloque");
    expect(sinBloque?.total).toBe(1);
    expect(sinBloque?.unread).toBe(1);

    const partida = sinBloque?.children.find((c) => c.id === "pt:pt-loose");
    expect(partida).toBeDefined();
    expect(partida?.name).toBe("Cimentación general");
    expect(partida?.total).toBe(1);
    expect(partida?.unread).toBe(1);
  });

  it("shows a solicitud linked to two bloques under both while counting it once in the obra total", () => {
    const movements: ActivityMovement[] = [
      mv({
        id: "cr-open:1",
        kind: "solicitud",
        eventType: "request.opened",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        unread: true,
        title: "Cambio de viga",
        href: "/app/projects/p-1/cambios/cr-1",
        links: {
          segmentIds: ["seg-a", "seg-b"],
          partidaIds: ["pt-1", "pt-2"],
          segments: [
            { id: "seg-a", name: "Bloque A" },
            { id: "seg-b", name: "Bloque B" },
          ],
          partidas: [
            { id: "pt-1", name: "Estructura A", segmentId: "seg-a", segmentName: "Bloque A" },
            { id: "pt-2", name: "Estructura B", segmentId: "seg-b", segmentName: "Bloque B" },
          ],
        },
      }),
    ];

    const tree = buildActivityTree(movements, [PROJECTS[0]]);
    const obra = tree[0];
    expect(obra.total).toBe(1);
    expect(obra.unread).toBe(1);

    const bloqueA = obra.children.find((c) => c.id === "s:seg-a");
    const bloqueB = obra.children.find((c) => c.id === "s:seg-b");
    expect(bloqueA?.total).toBe(1);
    expect(bloqueA?.unread).toBe(1);
    expect(bloqueB?.total).toBe(1);
    expect(bloqueB?.unread).toBe(1);

    expect(bloqueA?.children.find((c) => c.id === "pt:pt-1")?.total).toBe(1);
    expect(bloqueB?.children.find((c) => c.id === "pt:pt-2")?.total).toBe(1);

    const solNode = obra.children.find((c) => c.id === "sol:p-1");
    expect(solNode).toBeDefined();
    expect(solNode?.total).toBe(1);
    expect(solNode?.unread).toBe(1);
  });

  it("folds quiet obras into one quiet-group node at the end with the count in its name", () => {
    const movements: ActivityMovement[] = [
      mv({
        id: "reg:1",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        unread: true,
        location: { segmentId: "seg-1", segmentName: "Bloque 1", partidaId: "pt-1", partidaName: "P1" },
      }),
    ];

    const tree = buildActivityTree(movements, PROJECTS);
    expect(tree).toHaveLength(2);
    expect(tree[0].id).toBe("p:p-1");
    expect(tree[1].kind).toBe("quiet-group");
    expect(tree[1].name).toContain("2");
    expect(tree[1].total).toBe(0);
    expect(tree[1].unread).toBe(0);
    expect(tree[1].children.map((c) => c.id)).toEqual(["p:p-2", "p:p-3"]);
  });

  it("caps children at perParentCap and reports hiddenChildren while preserving parent totals", () => {
    const movements: ActivityMovement[] = Array.from({ length: 18 }, (_, i) =>
      mv({
        id: `reg:${i}`,
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date(NOW.getTime() - i * 60_000),
        unread: i < 3,
        href: `/app/partidas/pt-${i}`,
        location: {
          segmentId: "seg-1",
          segmentName: "Bloque 1",
          partidaId: `pt-${i}`,
          partidaName: `Partida ${i}`,
        },
      }),
    );

    const tree = buildActivityTree(movements, [PROJECTS[0]], { perParentCap: 5 });
    const obra = tree[0];
    const bloque = obra.children.find((c) => c.id === "s:seg-1")!;
    expect(bloque.total).toBe(18);
    expect(bloque.unread).toBe(3);
    expect(bloque.children).toHaveLength(5);
    expect(bloque.hiddenChildren).toBe(13);
    // Most unread / recent kept first
    expect(bloque.children[0].unread).toBe(1);
  });

  it("bounds an obra with 300 active partidas to the default per-parent cap", () => {
    const movements: ActivityMovement[] = Array.from({ length: 300 }, (_, i) =>
      mv({
        id: `reg:big:${i}`,
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date(NOW.getTime() - i * 1_000),
        unread: i < 5,
        href: `/app/partidas/pt-big-${i}`,
        location: {
          segmentId: "seg-big",
          segmentName: "Bloque Torre",
          partidaId: `pt-big-${i}`,
          partidaName: `Partida ${i}`,
        },
      }),
    );

    const tree = buildActivityTree(movements, [PROJECTS[0]]);
    const obra = tree[0];
    const bloque = obra.children[0];
    expect(obra.total).toBe(300);
    expect(obra.unread).toBe(5);
    expect(bloque.children).toHaveLength(12);
    expect(bloque.hiddenChildren).toBe(288);
  });

  it("defaultExpanded returns ids on the path to the deepest unread node only", () => {
    const movements: ActivityMovement[] = [
      // Unread deep inside Bloque X -> Partida A
      mv({
        id: "reg:unread",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        unread: true,
        location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: "pt-a", partidaName: "Partida A" },
      }),
      // Read inside Bloque Y -> Partida B
      mv({
        id: "reg:read-y",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: new Date("2026-12-14T14:00:00.000Z"),
        unread: false,
        location: { segmentId: "seg-y", segmentName: "Bloque Y", partidaId: "pt-b", partidaName: "Partida B" },
      }),
      // Read obra p-2
      mv({
        id: "reg:read-p2",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-2",
        occurredAt: new Date("2026-12-14T13:00:00.000Z"),
        unread: false,
        location: { segmentId: "seg-z", segmentName: "Bloque Z", partidaId: "pt-c", partidaName: "Partida C" },
      }),
    ];

    const tree = buildActivityTree(movements, PROJECTS);
    const expanded = defaultExpanded(tree);
    expect(expanded).toEqual(["p:p-1", "s:seg-x"]);
    expect(expanded).not.toContain("s:seg-y");
    expect(expanded).not.toContain("pt:pt-a");
    expect(expanded).not.toContain("p:p-2");
  });

  it("nodeMatches matches movements accurately across node kinds and rejects sibling bloques", () => {
    const regInSegX = mv({
      id: "reg:1",
      kind: "registro",
      eventType: "registro.created",
      projectId: "p-1",
      occurredAt: NOW,
      location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: "pt-a", partidaName: "Partida A" },
    });
    const docAtObra = mv({
      id: "doc:1",
      kind: "documento",
      eventType: "document.uploaded",
      projectId: "p-1",
      occurredAt: NOW,
      location: { segmentId: null, segmentName: null, partidaId: null, partidaName: null },
    });
    const docInSegX = mv({
      id: "doc:2",
      kind: "documento",
      eventType: "document.uploaded",
      projectId: "p-1",
      occurredAt: NOW,
      location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: null, partidaName: null },
    });
    const regNoBlock = mv({
      id: "reg:nb",
      kind: "registro",
      eventType: "registro.created",
      projectId: "p-1",
      occurredAt: NOW,
      location: { segmentId: null, segmentName: null, partidaId: "pt-nb", partidaName: "Suelta" },
    });
    const solLinked = mv({
      id: "cr:1",
      kind: "solicitud",
      eventType: "request.opened",
      projectId: "p-1",
      occurredAt: NOW,
      links: { segmentIds: ["seg-x", "seg-y"], partidaIds: ["pt-a"] },
    });

    expect(nodeMatches(regInSegX, "p:p-1")).toBe(true);
    expect(nodeMatches(regInSegX, "p:p-2")).toBe(false);
    expect(nodeMatches(regInSegX, "s:seg-x")).toBe(true);
    expect(nodeMatches(regInSegX, "s:seg-y")).toBe(false);
    expect(nodeMatches(regInSegX, "pt:pt-a")).toBe(true);
    expect(nodeMatches(regInSegX, "pt:pt-b")).toBe(false);

    expect(nodeMatches(docAtObra, "pl:p-1")).toBe(true);
    expect(nodeMatches(docInSegX, "pl:p-1")).toBe(false);
    expect(nodeMatches(docInSegX, "ps:seg-x")).toBe(true);
    expect(nodeMatches(docInSegX, "s:seg-x")).toBe(true);

    expect(nodeMatches(regNoBlock, "nb:p-1")).toBe(true);
    expect(nodeMatches(regInSegX, "nb:p-1")).toBe(false);

    expect(nodeMatches(solLinked, "sol:p-1")).toBe(true);
    expect(nodeMatches(solLinked, "s:seg-x")).toBe(true);
    expect(nodeMatches(solLinked, "s:seg-y")).toBe(true);
    expect(nodeMatches(solLinked, "pt:pt-a")).toBe(true);
    expect(nodeMatches(solLinked, "s:seg-z")).toBe(false);
  });

  it("findNodePath returns ancestor chain for existing node and null for unknown id", () => {
    const movements: ActivityMovement[] = [
      mv({
        id: "reg:1",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        occurredAt: NOW,
        location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: "pt-a", partidaName: "Partida A" },
      }),
    ];

    const tree = buildActivityTree(movements, [PROJECTS[0]]);
    const path = findNodePath(tree, "pt:pt-a");
    expect(path?.map((n) => n.id)).toEqual(["p:p-1", "s:seg-x", "pt:pt-a"]);
    expect(findNodePath(tree, "pt:does-not-exist")).toBeNull();
    expect(findNodePath(tree, "p:forbidden")).toBeNull();
  });

  it("never marks a branch unread from the viewer's own movements via buildActivityDashboard", () => {
    const actors = new Map<string, ActorInfo>([
      ["u-me", { id: "u-me", name: "Arq. Ana", role: "ADMIN" }],
    ]);
    const raw: RawActivityMovement[] = [
      {
        id: "reg:own",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        actorId: "u-me",
        occurredAt: NOW,
        title: "Mi registro",
        href: "/app/partidas/pt-a",
        location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: "pt-a", partidaName: "Partida A" },
      },
    ];

    const data = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: raw,
      seenByProject: new Map(),
      actorsById: actors,
      viewerId: "u-me",
      windowDays: 14,
      since: windowStartDate(NOW, 14),
      now: NOW,
    });

    expect(data.tree[0].total).toBe(1);
    expect(data.tree[0].unread).toBe(0);
    expect(data.tree[0].children[0].unread).toBe(0);
    expect(defaultExpanded(data.tree)).toEqual([]);
  });

  it("normalizes links.partidaIds without links.partidas so buildActivityTree and nodeMatches always agree", () => {
    const raw: RawActivityMovement[] = [
      // Movement 1 establishes that pt-known lives in seg-2
      {
        id: "reg:1",
        kind: "registro",
        eventType: "registro.created",
        projectId: "p-1",
        actorId: "u-res",
        occurredAt: new Date("2026-12-14T15:00:00.000Z"),
        title: "Avance",
        href: "/app/partidas/pt-known",
        location: { segmentId: "seg-2", segmentName: "Bloque 2", partidaId: "pt-known", partidaName: "Partida 2" },
      },
      // Movement 2 links only via terse partidaIds + segmentIds (no links.partidas)
      {
        id: "sol:terse",
        kind: "solicitud",
        eventType: "request.opened",
        projectId: "p-1",
        actorId: "u-res",
        occurredAt: new Date("2026-12-14T15:30:00.000Z"),
        title: "Cambio terse",
        href: "/app/projects/p-1/cambios/cr-terse",
        links: {
          segmentIds: ["seg-1"],
          partidaIds: ["pt-known", "pt-loose"],
        },
      },
    ];

    const data = buildActivityDashboard({
      projects: [PROJECTS[0]],
      rawMovements: raw,
      seenByProject: new Map(),
      actorsById: new Map([["u-res", { id: "u-res", name: "Ing. Luis", role: "RESIDENT" }]]),
      viewerId: "u-me",
      windowDays: 14,
      since: windowStartDate(NOW, 14),
      now: NOW,
    });

    const sol = data.movements.find((m) => m.id === "sol:terse")!;
    // Both tree placement and nodeMatches must agree for seg-1, seg-2 (via pt-known), pt-known, pt-loose, and nb:p-1!
    expect(findNodePath(data.tree, "s:seg-1")).not.toBeNull();
    expect(findNodePath(data.tree, "s:seg-2")).not.toBeNull();
    expect(findNodePath(data.tree, "pt:pt-known")).not.toBeNull();
    expect(findNodePath(data.tree, "pt:pt-loose")).not.toBeNull();
    expect(findNodePath(data.tree, "nb:p-1")).not.toBeNull();

    expect(nodeMatches(sol, "s:seg-1")).toBe(true);
    expect(nodeMatches(sol, "s:seg-2")).toBe(true);
    expect(nodeMatches(sol, "pt:pt-known")).toBe(true);
    expect(nodeMatches(sol, "pt:pt-loose")).toBe(true);
    expect(nodeMatches(sol, "nb:p-1")).toBe(true);
  });

  it("computes hiddenUnreadChildren accurately when unread children exceed perParentCap", () => {
    const movements: ActivityMovement[] = [
      // 3 unread partidas + 2 read partidas under one bloque, cap = 2 => 1 hidden unread, 3 total hidden
      ...Array.from({ length: 3 }, (_, i) =>
        mv({
          id: `reg:u-${i}`,
          kind: "registro",
          eventType: "registro.created",
          projectId: "p-1",
          unread: true,
          occurredAt: new Date(NOW.getTime() - i * 60_000),
          location: { segmentId: "seg-1", segmentName: "Bloque 1", partidaId: `pt-u-${i}`, partidaName: `Partida U${i}` },
        }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        mv({
          id: `reg:r-${i}`,
          kind: "registro",
          eventType: "registro.created",
          projectId: "p-1",
          unread: false,
          occurredAt: new Date(NOW.getTime() - (10 + i) * 60_000),
          location: { segmentId: "seg-1", segmentName: "Bloque 1", partidaId: `pt-r-${i}`, partidaName: `Partida R${i}` },
        }),
      ),
    ];

    const tree = buildActivityTree(movements, [PROJECTS[0]], { perParentCap: 2 });
    const bloque = tree[0].children[0];
    expect(bloque.children).toHaveLength(2);
    expect(bloque.hiddenChildren).toBe(3);
    expect(bloque.hiddenUnreadChildren).toBe(1);
  });

  it("places ps:<seg> planos under their bloque, rolls up obra-level informes, links ungrouped solicitudes, and rejects malformed nodeMatches ids", () => {
    const docBloque = mv({
      id: "doc:seg",
      kind: "documento",
      eventType: "document.uploaded",
      projectId: "p-1",
      occurredAt: new Date("2026-12-14T15:30:00.000Z"),
      location: { segmentId: "seg-x", segmentName: "Bloque X", partidaId: null, partidaName: null },
    });
    const infObra = mv({
      id: "inf:obra",
      kind: "informe",
      eventType: "informe.generated",
      projectId: "p-1",
      occurredAt: new Date("2026-12-14T15:20:00.000Z"),
      location: undefined,
    });
    const solUngrouped = mv({
      id: "sol:loose",
      kind: "solicitud",
      eventType: "request.opened",
      projectId: "p-1",
      occurredAt: new Date("2026-12-14T15:10:00.000Z"),
      links: {
        segmentIds: [],
        partidaIds: ["pt-loose"],
        partidas: [{ id: "pt-loose", name: "Partida Suelta", segmentId: null, segmentName: null }],
      },
    });

    const tree = buildActivityTree([docBloque, infObra, solUngrouped], [PROJECTS[0]]);
    const obra = tree[0];
    expect(obra.total).toBe(3);

    // ps:seg-x placed under s:seg-x
    const psPath = findNodePath(tree, "ps:seg-x");
    expect(psPath?.map((n) => n.id)).toEqual(["p:p-1", "s:seg-x", "ps:seg-x"]);
    expect(nodeMatches(docBloque, "ps:seg-x")).toBe(true);
    expect(nodeMatches(docBloque, "s:seg-x")).toBe(true);
    expect(nodeMatches(docBloque, "pl:p-1")).toBe(false);

    // Obra-level informe rolls up to obra only without creating extra child nodes
    expect(nodeMatches(infObra, "p:p-1")).toBe(true);
    expect(nodeMatches(infObra, "s:seg-x")).toBe(false);
    expect(nodeMatches(infObra, "pl:p-1")).toBe(false);
    expect(nodeMatches(infObra, "sol:p-1")).toBe(false);
    expect(nodeMatches(infObra, "nb:p-1")).toBe(false);

    // Solicitud linked to ungrouped partida lives under both sol:p-1 and nb:p-1 -> pt:pt-loose
    expect(findNodePath(tree, "sol:p-1")?.map((n) => n.id)).toEqual(["p:p-1", "sol:p-1"]);
    expect(findNodePath(tree, "pt:pt-loose")?.map((n) => n.id)).toEqual(["p:p-1", "nb:p-1", "pt:pt-loose"]);
    expect(nodeMatches(solUngrouped, "sol:p-1")).toBe(true);
    expect(nodeMatches(solUngrouped, "nb:p-1")).toBe(true);
    expect(nodeMatches(solUngrouped, "pt:pt-loose")).toBe(true);

    // Malformed / reserved node IDs always return false
    for (const bad of ["", "quiet", "p:", ":x", "bad:1"]) {
      expect(nodeMatches(docBloque, bad)).toBe(false);
      expect(nodeMatches(infObra, bad)).toBe(false);
      expect(nodeMatches(solUngrouped, bad)).toBe(false);
    }
  });
});
