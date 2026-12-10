import { notFound, redirect } from "next/navigation";
import { requireFreshSession } from "@/lib/auth/session";
import { loadPartida } from "@/lib/partida/load";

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
  const user = await requireFreshSession().catch(() => redirect("/login"));
  if (!(await loadPartida(id, user.id, user.companyId, user.role))) notFound();
  return children;
}
