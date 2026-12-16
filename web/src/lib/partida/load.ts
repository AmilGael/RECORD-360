import { cache } from "react";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { projectAccessWhere } from "@/lib/authz/projects";

/**
 * The partida with its project (locations, assignments) and bloque, scoped by
 * `projectAccessWhere`: a missing id, a deleted partida and another tenant's id
 * all give null.
 *
 * Wrapped in React `cache` so the route layout (which answers the 404) and the
 * page under it run the query once per request. The arguments are primitives
 * on purpose: `cache` compares them by identity.
 */
export const loadPartida = cache(
  async (id: string, userId: string, companyId: string, role: Role) =>
    prisma.partida.findFirst({
      where: { id, project: projectAccessWhere({ id: userId, companyId, role }), deletedAt: null },
      include: {
        project: {
          include: {
            locations: { orderBy: { label: "asc" } },
            assignments: { select: { userId: true } },
          },
        },
        segment: { select: { id: true, name: true, closedAt: true } },
        budgetImport: { select: { document: { select: { url: true, fileName: true } } } },
      },
    }),
);
