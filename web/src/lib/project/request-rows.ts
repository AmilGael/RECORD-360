import type { ChangeStatus, Prisma, RequestKind, RequestSeverity } from "@prisma/client";
import { prisma } from "@/lib/db";

export type RequestLink = { id: string; name: string };

export type RequestListRow = {
  id: string;
  code: string;
  title: string;
  status: ChangeStatus;
  kind: RequestKind;
  severity: RequestSeverity;
  createdAt: Date;
  seal: string | null;
  segmentCount: number;
  reminderDueAt: Date | null;
  resolverName: string | null;
  segments: RequestLink[];
  partidas: RequestLink[];
};

type Loaded = {
  id: string;
  code: string;
  title: string;
  status: ChangeStatus;
  kind: RequestKind;
  severity: RequestSeverity;
  createdAt: Date;
  seal: string | null;
  reminderDueAt: Date | null;
  resolvedById: string | null;
  segments: { segment: { id: string; name: string } }[];
  partidas: { partida: { id: string; name: string } }[];
};

export function toRequestListRow(row: Loaded, names: ReadonlyMap<string, string>): RequestListRow {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    status: row.status,
    kind: row.kind,
    severity: row.severity,
    createdAt: row.createdAt,
    seal: row.seal,
    segmentCount: row.segments.length || row.partidas.length,
    reminderDueAt: row.reminderDueAt,
    resolverName: row.resolvedById ? names.get(row.resolvedById) ?? null : null,
    segments: row.segments.map((s) => ({ id: s.segment.id, name: s.segment.name })),
    partidas: row.partidas.map((p) => ({ id: p.partida.id, name: p.partida.name })),
  };
}

const MAX_CHANGE_REQUEST_ROWS = 200;

/** List rows for one obra (capped to the most recent 200). Resolver names stay inside the company. */
export async function loadChangeRequestRows(
  where: Prisma.ChangeRequestWhereInput,
  companyId: string,
  take = MAX_CHANGE_REQUEST_ROWS,
): Promise<RequestListRow[]> {
  const rows = await prisma.changeRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
    include: {
      segments: { select: { segment: { select: { id: true, name: true } } } },
      partidas: { select: { partida: { select: { id: true, name: true } } } },
    },
  });
  const ids = [...new Set(rows.flatMap((r) => (r.resolvedById ? [r.resolvedById] : [])))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, companyId }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((row) => toRequestListRow(row, names));
}
