# Activity Tree Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the `/app` Activity dashboard into an explorer: a compressed one-line header, an Obsidian-style activity tree as the hero, a timeline scoped to the selected node, and a side sheet for details.

**Architecture:** Movements gain a location (bloque/partida) in the loader; a pure `buildActivityTree` turns movements + project names into a rolled-up tree; the page renders a client `ActivityTree` (ARIA tree) beside the existing timeline, with selection in the URL (`?node=`) and the existing `Sheet` component for header figures and entries.

**Tech Stack:** Next.js App Router, React, Prisma, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-activity-tree-design.md` (read it; v1 spec `2026-12-14-activity-dashboard.md` still applies for access + unread rules).

## Global Constraints

- Access: only `projectAccessWhere(user)` + `archivedAt: null` projects. Unread rule unchanged.
- No emoji. Monochrome line icons from `web/src/components/icons.tsx` only.
- Vocabulary: Obra, Bloque, Partida, Registro, Solicitud, Planos, Firma. es + en strings in `dictionaries.ts`.
- Light and Oscuro themes; mobile 390px with no horizontal overflow.
- No new DB table. If a new index is needed, add a migration (RLS line only applies to new tables).
- Node ids are strings: `p:<projectId>`, `s:<segmentId>`, `pt:<partidaId>`, `pl:<projectId>` (planos de la obra), `ps:<segmentId>` (planos del bloque), `sol:<projectId>`, `nb:<projectId>` (partidas sin bloque).

## Review Focus

- A `?node=` id the user cannot access or that no longer exists → ignored (whole-dashboard scope), never a 500 or a leak of its name.
- Partida with `segmentId` null → lands under "Partidas sin bloque", not dropped.
- A solicitud linked to two partidas in different bloques → counted once in the obra total, shown under both branches.
- Obra with 300 active partidas → tree caps at N per parent with "N más", payload stays bounded.
- Viewer's own movements never make a branch unread (orange dot).

---

### Task 1: Location on movements + tree builder

**Files:**
- Modify: `web/src/lib/activity/types.ts`, `web/src/lib/activity/load.ts`
- Create: `web/src/lib/activity/tree.ts`
- Test: `web/tests/activity-tree.test.ts`

**Interfaces:**
- Produces on `RawActivityMovement`: `location?: { segmentId: string | null; segmentName: string | null; partidaId: string | null; partidaName: string | null }` and `links?: { segmentIds: string[]; partidaIds: string[] }` (solicitudes only).
- Produces in `tree.ts`:
  - `type ActivityTreeNodeKind = "obra" | "bloque" | "partida" | "planos" | "solicitudes" | "sin-bloque" | "quiet-group"`
  - `type ActivityTreeNode = { id: string; kind: ActivityTreeNodeKind; name: string; href: string; projectId: string; total: number; unread: number; lastAt: Date | null; lastActorName: string | null; children: ActivityTreeNode[]; hiddenChildren: number }`
  - `buildActivityTree(movements: ActivityMovement[], projects: AccessibleProjectRef[], opts?: { perParentCap?: number }): ActivityTreeNode[]` — default cap 12; quiet obras folded into one `quiet-group` node at the end.
  - `nodeMatches(movement: ActivityMovement, nodeId: string): boolean` — used to scope the timeline.
  - `defaultExpanded(roots: ActivityTreeNode[]): string[]` — ids on every path down to the deepest node with `unread > 0`.
  - `findNodePath(roots, nodeId): ActivityTreeNode[] | null` — for breadcrumb.
- `ActivityDashboardData` gains `tree: ActivityTreeNode[]`.

- [ ] Step 1: Write failing tests in `web/tests/activity-tree.test.ts`:
  - `rolls up counts`: two registros in partida A (bloque X, one unread) + one plano at obra level → obra total 3 unread 1; bloque X total 2 unread 1; planos node total 1.
  - `partida without bloque goes to sin-bloque`.
  - `solicitud linked to two bloques appears under both, obra total counts it once`.
  - `quiet obras fold into one quiet-group node` with name count.
  - `caps children at perParentCap and reports hiddenChildren`.
  - `defaultExpanded returns path to deepest unread node only`.
  - `nodeMatches` true for a registro under `s:<its segment>` and false for a sibling bloque.
  - `findNodePath` returns null for unknown id.
- [ ] Step 2: Run `npx vitest run tests/activity-tree.test.ts` — expect FAIL.
- [ ] Step 3: In `load.ts`, select `partida.segment { id, name }` for registros and signatures; `segmentId` + segment name for documents; `partidas` and `segments` link tables for change requests; fill `location` / `links`. Implement `tree.ts`. Call `buildActivityTree` in `buildActivityDashboard`.
- [ ] Step 4: Run tree tests + existing `tests/activity-aggregate.test.ts` `tests/activity-access.test.ts` — expect PASS.
- [ ] Step 5: Commit `feat(activity): location-aware movements and activity tree builder`.

### Task 2: Scope by node + compressed header + side sheet data

**Files:**
- Modify: `web/src/lib/activity/aggregate.ts` (filters), `web/src/app/app/(home)/page.tsx`
- Test: `web/tests/activity-aggregate.test.ts`

**Interfaces:**
- `ActivityFilters` gains `nodeId?: string`; timeline filtered with `nodeMatches`. Unknown/inaccessible node id → ignored (filter dropped).
- Page reads `?node=` and `?sheet=` (`unread|registro|solicitud|documento|firma`).

- [ ] Step 1: Failing tests: `filters timeline by nodeId`; `ignores unknown nodeId`.
- [ ] Step 2: Run, expect FAIL. Step 3: implement. Step 4: run, PASS.
- [ ] Step 5: Commit `feat(activity): scope timeline by tree node`.

### Task 3: UI — header line, explorer tree, breadcrumb, sheet

**Files:**
- Create: `web/src/components/activity-tree.tsx` (client), `web/src/components/activity-stat-line.tsx`
- Modify: `web/src/components/activity-dashboard.tsx` (remove KPI cards, site cards and participant card; layout = tree left ~40% / timeline right on ≥1024px, stacked on phone), `web/src/app/raphel-app.css`, `web/src/lib/i18n/dictionaries.ts` (or wherever `activity` namespace lives)

Behaviour (from spec, exact):
- Stat line: `383 sin revisar · 200 registros · 99 solicitudes · 200 planos · 0 firmas` as text buttons; zero = muted, not clickable; click opens `Sheet` listing those movements grouped by obra, each row a direct link (`href`) plus its tree path.
- Tree: `role="tree"` / `treeitem`, `aria-expanded`, `aria-level`; indent rails per level, selected path rail in accent; row = chevron, type icon, name, relative time, last actor initials, unread dot+count, muted total; hover/focus shows `Abrir` link. Initial expansion = `defaultExpanded`. Toggle `Solo novedades` (default on when unread > 0). Buttons `Expandir todo`, `Contraer todo`, `Siguiente novedad`. Keys: Up/Down move, Right expand/child, Left collapse/parent, Enter select, `o` open. Selecting sets `?node=` via `router.replace` (scroll: false).
- Breadcrumb above timeline from `findNodePath`, each crumb selects that node; root crumb "Todas las obras".
- Participant filter becomes a chip row above the timeline; remove the "Por participante" card.
- Clicking a timeline entry opens the Sheet with its detail and `Abrir` link.
- Phone (<640px): tree full width; tapping a branch with children drills in (shows only that subtree, breadcrumb acts as back); timeline below.

- [ ] Step 1: Implement components and wire into dashboard.
- [ ] Step 2: `npx tsc --noEmit` and `npm run lint` — clean.
- [ ] Step 3: Commit `feat(activity): explorer tree, stat line and side sheet`.

### Task 4: Tests + e2e

**Files:**
- Modify: e2e specs that referenced removed KPI tiles / site cards / participant card (grep `web/e2e` for `Pulso de obra`, `Por participante`, `Por obra`, `sin movimientos`).
- Test: add an e2e in `web/e2e/activity-tree.spec.ts`: tree renders with role tree; expanding obra reveals a bloque; selecting a node updates URL `?node=` and breadcrumb; clicking `sin revisar` opens a dialog listing items with links.

- [ ] Step 1: Update/add specs. Step 2: run targeted vitest (`tests/activity-*.test.ts`) — PASS. Step 3: Commit `test(activity): tree specs`.
