import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

const requireFreshSessionMock = vi.hoisted(() => vi.fn());
const loadProjectMock = vi.hoisted(() => vi.fn());
const docCountMock = vi.hoisted(() => vi.fn());
const docFindManyMock = vi.hoisted(() => vi.fn());
const userFindManyMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/session", () => ({ requireFreshSession: requireFreshSessionMock }));
vi.mock("@/i18n/server", () => ({ getDict: async () => ({ lang: "es", t: dictionaries.es }) }));
vi.mock("@/lib/project/load", () => ({ loadProject: loadProjectMock }));
vi.mock("@/lib/db", () => ({
  prisma: {
    document: { count: docCountMock, findMany: docFindManyMock },
    user: { findMany: userFindManyMock },
  },
}));
vi.mock("@/components/planos-stage", () => ({ PlanosStage: () => null }));
vi.mock("@/components/planos-backfill", () => ({ PlanosBackfill: () => null }));

import PlanosPage from "@/app/app/projects/[id]/planos/page";
import { PlanosTab } from "@/components/planos-tab";

describe("Planos pagination and backfill filtering", () => {
  beforeEach(() => {
    requireFreshSessionMock.mockReset();
    loadProjectMock.mockReset();
    docCountMock.mockReset();
    docFindManyMock.mockReset();
    userFindManyMock.mockReset();
    requireFreshSessionMock.mockResolvedValue({
      id: "u1", companyId: "co1", role: "ADMIN", name: "Ana", email: "ana@x.do",
    });
    loadProjectMock.mockResolvedValue({ id: "p1", assignments: [] });
    userFindManyMock.mockResolvedValue([]);
  });

  it("queries Planos with bounded take/skip pagination", async () => {
    docCountMock.mockResolvedValue(100);
    docFindManyMock.mockResolvedValue([]);

    await PlanosPage({
      params: Promise.resolve({ id: "p1" }),
      searchParams: Promise.resolve({ page: "2", pq: "eje" }),
    });

    expect(docCountMock).toHaveBeenCalledTimes(1);
    expect(docFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 48,
        take: 48,
      }),
    );
  });

  it("excludes VIDEO and AUDIO documents from the thumbnail backfill list", () => {
    const now = new Date("2026-02-01T12:00:00Z");
    const docs = [
      { id: "d-pdf", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "A", fileName: "a.pdf", url: "/api/media/a.pdf", sha256: "a", fileType: "PDF" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
      { id: "d-img", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "B", fileName: "b.png", url: "/api/media/b.png", sha256: "b", fileType: "IMAGE" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
      { id: "d-vid", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "C", fileName: "c.mp4", url: "/api/media/c.mp4", sha256: "c", fileType: "VIDEO" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
      { id: "d-aud", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "D", fileName: "d.mp3", url: "/api/media/d.mp3", sha256: "d", fileType: "AUDIO" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
      { id: "d-done", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "E", fileName: "e.pdf", url: "/api/media/e.pdf", sha256: "e", fileType: "PDF" as const, thumbKey: "thumb.webp", uploadedById: "u1", createdAt: now },
    ];
    const t = dictionaries.es.planos;
    const el = PlanosTab({
      projectId: "p1",
      docs,
      authorMap: new Map([["u1", "Ana"]]),
      lang: "es",
      isAdmin: true,
      canEdit: true,
      initialQuery: "",
      t: {
        empty: t.empty, upload: t.uploadByKind.PLANO, file: t.file, choose: t.choose, fileRequired: dictionaries.es.serverErrors.fileRequired,
        title: t.title, error: t.error, uploadedBy: t.uploadedBy, view: t.view, search: t.search, searchCount: t.searchCount,
        searchEmpty: t.searchEmpty, searchClear: t.searchClear, updated: t.updated, defaultName: t.defaultName,
        backfill: t.backfill, backfillProgress: t.backfillProgress, backfillDone: t.backfillDone,
        back: t.back, zoomIn: t.zoomIn, zoomOut: t.zoomOut, viewerLoading: t.viewerLoading, viewerError: t.viewerError,
        viewerTruncated: t.viewerTruncated, fileTypes: t.fileTypes,
      },
    }) as ReactElement<{ backfill: ReactElement<{ docs: { id: string }[] }> | null }>;

    expect(el.props.backfill?.props.docs.map((d) => d.id)).toEqual(["d-pdf", "d-img"]);
  });

  it("omits the backfill control when only VIDEO/AUDIO planos lack thumbnails", () => {
    const now = new Date("2026-02-01T12:00:00Z");
    const docs = [
      { id: "d-vid", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "C", fileName: "c.mp4", url: "/api/media/c.mp4", sha256: "c", fileType: "VIDEO" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
      { id: "d-aud", projectId: "p1", segmentId: null, kind: "PLANO" as const, title: "D", fileName: "d.mp3", url: "/api/media/d.mp3", sha256: "d", fileType: "AUDIO" as const, thumbKey: null, uploadedById: "u1", createdAt: now },
    ];
    const t = dictionaries.es.planos;
    const el = PlanosTab({
      projectId: "p1",
      docs,
      authorMap: new Map([["u1", "Ana"]]),
      lang: "es",
      isAdmin: true,
      canEdit: true,
      initialQuery: "",
      t: {
        empty: t.empty, upload: t.uploadByKind.PLANO, file: t.file, choose: t.choose, fileRequired: dictionaries.es.serverErrors.fileRequired,
        title: t.title, error: t.error, uploadedBy: t.uploadedBy, view: t.view, search: t.search, searchCount: t.searchCount,
        searchEmpty: t.searchEmpty, searchClear: t.searchClear, updated: t.updated, defaultName: t.defaultName,
        backfill: t.backfill, backfillProgress: t.backfillProgress, backfillDone: t.backfillDone,
        back: t.back, zoomIn: t.zoomIn, zoomOut: t.zoomOut, viewerLoading: t.viewerLoading, viewerError: t.viewerError,
        viewerTruncated: t.viewerTruncated, fileTypes: t.fileTypes,
      },
    }) as ReactElement<{ backfill: ReactElement | null }>;

    expect(el.props.backfill).toBeNull();
  });
});
