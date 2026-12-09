import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dictionaries } from "@/i18n/dictionaries";

const redirectError = (url: string) => Object.assign(new Error(`REDIRECT:${url}`), { url });
const notFoundError = () => new Error("NOT_FOUND");

const requireFreshSessionMock = vi.hoisted(() => vi.fn());
const loadProjectMock = vi.hoisted(() => vi.fn());
const crFindFirstMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw redirectError(url);
  },
  notFound: () => {
    throw notFoundError();
  },
}));

vi.mock("@/lib/auth/session", () => ({ requireFreshSession: requireFreshSessionMock }));
vi.mock("@/i18n/server", () => ({ getDict: async () => ({ lang: "es", t: dictionaries.es }) }));
vi.mock("@/lib/project/load", () => ({ loadProject: loadProjectMock }));
vi.mock("@/lib/db", () => ({
  prisma: {
    changeRequest: { findFirst: crFindFirstMock },
  },
}));

const activeUser = { id: "u1", companyId: "co1", role: "ADMIN" as const, name: "Ana", email: "ana@x.do" };

describe("project routes enforce requireFreshSession", () => {
  beforeEach(() => {
    requireFreshSessionMock.mockReset();
    loadProjectMock.mockReset();
    crFindFirstMock.mockReset();
  });

  const routeCases: { name: string; run: () => Promise<unknown> }[] = [
    {
      name: "project layout",
      run: async () => {
        const { default: Layout } = await import("@/app/app/projects/[id]/layout");
        return Layout({ params: Promise.resolve({ id: "p1" }), children: null });
      },
    },
    {
      name: "partidas page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/(partidas)/page");
        return Page({ params: Promise.resolve({ id: "p1" }), searchParams: Promise.resolve({}) });
      },
    },
    {
      name: "analitica page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/analitica/page");
        return Page({ params: Promise.resolve({ id: "p1" }) });
      },
    },
    {
      name: "planos page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/planos/page");
        return Page({ params: Promise.resolve({ id: "p1" }), searchParams: Promise.resolve({}) });
      },
    },
    {
      name: "informes page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/informes/page");
        return Page({ params: Promise.resolve({ id: "p1" }) });
      },
    },
    {
      name: "equipo page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/equipo/page");
        return Page({ params: Promise.resolve({ id: "p1" }) });
      },
    },
    {
      name: "solicitudes page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/solicitudes/page");
        return Page({ params: Promise.resolve({ id: "p1" }) });
      },
    },
    {
      name: "cambio detail page",
      run: async () => {
        const { default: Page } = await import("@/app/app/projects/[id]/cambios/[crId]/page");
        return Page({ params: Promise.resolve({ id: "p1", crId: "cr1" }) });
      },
    },
  ];

  for (const { name, run } of routeCases) {
    it(`${name} redirects to /login when requireFreshSession rejects`, async () => {
      requireFreshSessionMock.mockRejectedValueOnce(new Error("Forbidden"));
      await expect(run()).rejects.toThrow("REDIRECT:/login");
      expect(requireFreshSessionMock).toHaveBeenCalledTimes(1);
    });

    it(`${name} keeps notFound when user is active and resource is missing`, async () => {
      requireFreshSessionMock.mockResolvedValueOnce(activeUser);
      loadProjectMock.mockResolvedValueOnce(null);
      crFindFirstMock.mockResolvedValueOnce(null);
      await expect(run()).rejects.toThrow("NOT_FOUND");
    });
  }

  it("keeps cambios/[crId] outside any ancestor loading.tsx so notFound() returns HTTP 404", () => {
    const appDir = path.resolve(__dirname, "../src/app");
    const ancestors = [
      appDir,
      path.join(appDir, "app"),
      path.join(appDir, "app/projects"),
      path.join(appDir, "app/projects/[id]"),
      path.join(appDir, "app/projects/[id]/cambios"),
      path.join(appDir, "app/projects/[id]/cambios/[crId]"),
    ];
    for (const dir of ancestors) {
      expect(existsSync(path.join(dir, "loading.tsx"))).toBe(false);
    }
    expect(existsSync(path.join(appDir, "app/projects/[id]/(partidas)/loading.tsx"))).toBe(true);
  });
});
