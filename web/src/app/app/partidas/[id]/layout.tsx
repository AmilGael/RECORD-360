import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { loadPartida } from "@/lib/partida/load";
import { MarkSiteSeen } from "@/components/mark-site-seen";
import type { Role } from "@prisma/client";

/**
 * Answers the 404 for a missing or out-of-scope partida before the route's
 * loading boundary streams. This layout sits outside loading.tsx, so the
 * response is a real HTTP 404. Thrown from the page, notFound() would land
 * inside that boundary: the response would be a 200, and React would have to
 * drop the boundary in the browser, which surfaces as React error #419.
 * The page reads the same cached row.
 */
export default async function PartidaLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  const user = session!.user as { id: string; companyId: string; role: Role };
  const partida = await loadPartida(id, user.id, user.companyId, user.role);
  if (!partida) notFound();
  // Never call touchProjectSeen during server render: Next.js prefetches
  // visible `<Link>` targets from /app and the sidebar, which would mark
  // unvisited sites as seen. `<MarkSiteSeen />` records the visit on mount.
  return (
    <>
      {!partida.project.archivedAt && <MarkSiteSeen projectId={partida.projectId} />}
      {children}
    </>
  );
}
