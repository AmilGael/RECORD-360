# Activity Dashboard ("Actividad") — Design Spec

Date: 2026-12-14
Branch: `feat/activity-dashboard`
Scope: `web/src/app/app/(home)` (default `/app` landing + `/app/obras` sites tab), `ProjectSeen` unread tracking, server-side aggregation, i18n (`es`/`en`), unit tests, and Playwright e2e route updates.

## Goal

Make `/app` open onto a construction-first **Activity Dashboard** ("Actividad / Activity") across all of the user's accessible active sites (*obras*), with the existing sites portfolio ("Obras / Sites") moved to a sibling tab at `/app/obras`.

This is **not** a notifications inbox. It is a structured view of real site movements — grouped by site, by participant, by summary counts, and by a filterable chronological timeline — so an architect, manager, supervisor, or resident can see at a glance what moved across their sites since they last checked in.

---

## 1. Data Map

### Does `AuditLog` cover everything?

**No.** Reading `web/prisma/schema.prisma` and all `writeAudit()` call sites under `web/src/app/actions/` shows:

1. `AuditLog` does **not** record the core field movements:
   - `Registro` creation (`app/actions/registro.ts`, `app/api/offline/registros/route.ts`) writes no `AuditLog`.
   - `ChangeRequest` creation and resolution (`app/actions/cambios.ts`) write no `AuditLog`.
   - `Document` uploads (`app/actions/documents.ts`) write no `AuditLog`.
   - `Informe` generation (`app/actions/informes.ts`) writes no `AuditLog`.
   - `Signature` signing (`app/actions/signatures.ts`) writes no `AuditLog`.
   - `Partida` creation and `Segment` creation (`app/actions/admin.ts`) write no `AuditLog` (except `partida.due_date` when a due date is provided).
2. `AuditLog` only records administrative/lifecycle actions (`project.rename`, `segment.rename`, `segment.closed`, `segment.reopened`, `segment.purge`, `partida.rename`, `partida.completed`, `partida.reopened`, `partida.delete`, `partida.restore`, `partida.purge`, `partida.due_date`, `reminder.resolved`, plus user/auth/profile events).
3. `AuditLog` has **no `projectId` column** — project scope is only stored loosely inside `metadata` JSON for some actions, and other rows are company- or user-level.
4. `Notification` is also unsuitable as a primary activity source: it is per-user inbox delivery state (`userId`, `readAt`, `doneAt`), omits `Registro`, `Document`, and `Signature`, and excludes the actor by default.

**Conclusion:** The activity dashboard **must union the canonical domain tables directly** in parallel bounded queries, resolving actor identities via a single batched `User` lookup scoped to `companyId`.

### Movement Source Matrix

| Movement | Domain Kind | Source Table | Timestamp Column | Actor Column | Project Link | Notes / Filter |
| --- | --- | --- | --- | --- | --- | --- |
| New log entry (or reply / correction) | `registro` | `Registro` | `serverCreatedAt` | `authorId` | `partida.projectId` | Exclude `partida.deletedAt != null`. Exclude `changeRequestId != null` (auto-generated ledger markers written on every affected partida when a change request is integrated; otherwise 1 integration explodes into N duplicate entries). |
| Change request / alert opened | `solicitud` | `ChangeRequest` | `createdAt` | `authorId` | `projectId` | Distinguishes `kind` (`CHANGE` vs `ALERT`) and `severity` (`IMPORTANT` vs `CRITICAL`). |
| Change request / alert integrated | `solicitud` | `ChangeRequest` | `resolvedAt` | `resolvedById` | `projectId` | Where `status = 'INTEGRATED'` and `resolvedAt != null`. |
| Change request / alert rejected | `solicitud` | `ChangeRequest` | `resolvedAt` | `resolvedById` | `projectId` | Where `status = 'REJECTED'` and `resolvedAt != null`. |
| Blueprint / document uploaded | `documento` | `Document` | `createdAt` | `uploadedById` | `projectId` | Carries `kind` (`PLANO`, `DOCUMENTO`, `LEVANTAMIENTO`, `IDEA`, `MINUTA`, `PLANO_ACTUALIZADO`), `title`, `fileName`. |
| AI informe generated | `informe` | `Informe` | `generatedAt ?? createdAt` | `requestedById` | `projectId` | Filter `status = 'READY'` so queued/failed retries do not clutter site activity. |
| Partida signed / sealed | `firma` | `Signature` | `signedAt` | `signerId` (fallback `signerName`) | `partida.projectId` | Exclude `partida.deletedAt != null`. |
| New partida created | `estructura` | `Partida` | `createdAt` | `null` (table has no `createdById`) | `projectId` | Exclude `deletedAt != null`. Shown as structural movement in timeline & site totals; unattributed rows do not pollute participant bars. |
| Partida concluded | `estructura` | `Partida` | `completedAt` | `completedById` | `projectId` | Where `completedAt != null` and `deletedAt == null`. |
| New block (*Bloque*) created | `estructura` | `Segment` | `createdAt` | `null` (table has no `createdById`) | `projectId` | Shown as structural movement in timeline & site totals. |
| Block (*Bloque*) closed | `estructura` | `Segment` | `closedAt` | `closedById` | `projectId` | Where `closedAt != null`. |

Supporting tables:
- `Project` & `ProjectAssignment`: define the accessible active project set, site metadata (`name`, `coverImageKey`), and role-based scoping.
- `User`: batch-resolved (`id IN (...) AND companyId = user.companyId`) to `{ id, name, role }` for actor attribution.

---

## 2. Access Control

The existing sites page (`web/src/app/app/(home)/page.tsx`) reuses the single authorization choke point in `web/src/lib/authz/projects.ts`:

- `hasCompanyWideAccess(role)` is `true` only for `ADMIN` and `MANAGER`.
- `projectAccessWhere(user)`:
  - `ADMIN` / `MANAGER`: `{ companyId: user.companyId }`.
  - `SUPERVISOR` / `RESIDENT` (and any other role): `{ companyId: user.companyId, archivedAt: null, assignments: { some: { userId: user.id } } }`.
- Active home list further scopes to active sites: `{ ...projectAccessWhere(user), archivedAt: null }`.

### Dashboard Enforcement Rules (Server-Side Only)

1. Load the caller's accessible active projects first via `prisma.project.findMany({ where: { ...projectAccessWhere(user), archivedAt: null } })`.
2. If the resulting `accessibleProjectIds` list is empty, short-circuit immediately and return an empty dashboard payload (zero movement queries).
3. Every domain movement query filters strictly by `projectId: { in: accessibleProjectIds }` (directly or through `partida.projectId` with `partida.deletedAt: null`).
4. Every `User` actor lookup filters by `companyId: user.companyId` so cross-tenant user metadata can never resolve.
5. Query-string filters (`?projectId=...`, `?actorId=...`) are validated against the already-loaded accessible site and company actor sets; an unrecognized or inaccessible `projectId` returns zero matches rather than querying outside the accessible set.
6. All `ProjectSeen` writes verify project access (`canAccessProject` or post-`loadProject` / `projectAccessWhere` check) before upserting.

---

## 3. Unread Tracking

### Existing State

Nothing in `web/prisma/schema.prisma` tracks per-user per-project last visit (`Notification.readAt` is per-notification row; `User` has no visit marker).

### Schema Addition: `ProjectSeen`

Add the smallest possible normalized table:

```prisma
model ProjectSeen {
  userId    String
  projectId String
  seenAt    DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  project   Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@id([userId, projectId])
  @@index([projectId])
}
```

Migration requirements:
- New migration directory under `web/prisma/migrations/` (never edit existing migrations).
- Includes `ALTER TABLE "public"."ProjectSeen" ENABLE ROW LEVEL SECURITY;` (deny-all for Supabase `anon`/`authenticated`, matching `20260714133434_enable_rls_public_tables`).
- Includes additive performance indexes listed in Section 5.

### How `seenAt` Is Updated

1. **Per-site visit (automatic):**
   - Opening any route under `/app/projects/[id]` (`projects/[id]/layout.tsx`, after `loadProject` succeeds) upserts `ProjectSeen(userId, projectId, now)`.
   - Opening a partida at `/app/partidas/[id]` (`partidas/[id]/page.tsx`, after the access-checked partida lookup succeeds) upserts `ProjectSeen(userId, partida.projectId, now)`.
   - The write is idempotent and wrapped in a safe best-effort helper so a transient write issue never blocks reading a site.
2. **Dashboard-level catch-up (explicit action):**
   - A "Marcar todo al día / Mark all caught up" button on `/app` runs a Server Action (`markAllProjectsSeen`) that loads the user's accessible active `projectIds` via `projectAccessWhere` and upserts `ProjectSeen(userId, projectId, now)` for all of them, then calls `revalidatePath("/app")`.
   - Each site card can also be marked seen simply by opening the site.

### Unread Rule

For viewer `userId` and movement `m` (within the active time window):

1. If `m.actorId === userId`: **never unread** (the viewer's own actions do not show up as unread to themselves).
2. Let `seenAt = projectSeenMap.get(m.projectId)`.
   - If `seenAt` exists: `m` is unread iff `m.occurredAt > seenAt`.
   - If `seenAt` does not exist (the user has never opened that site since tracking began): `m` is unread if it falls within the active dashboard window (`occurredAt >= windowStart`). This keeps first-time unread counts bounded and intelligible instead of dumping years of history.

---

## 4. Layout & Routing

### Two-Tab Home Routing (Real Routes + `SlideRow`)

Following `ProjectTabs` (`web/src/components/project-tabs.tsx`) and `no-legacy-tab-links.test.ts` (no `?tab=` params):

| Tab | Spanish / English Label | Route | Content |
| --- | --- | --- | --- |
| 1 (default) | **Actividad / Activity** | `/app` | Cross-site activity dashboard |
| 2 | **Obras / Sites** | `/app/obras` | Existing portfolio grid, search, table view (`?view=activas`, `?view=archivadas`), archived disclosure, and "Nueva obra" sheet |

Details:
- Shared `(home)/layout.tsx` or shared `<HomeTabs />` component renders a `SlideRow`-backed tab strip (`tabs project-tabs home-tabs`) matching `ProjectTabs` so both tabs stay reachable on desktop and phone with zero horizontal overflow.
- Legacy query bookmarks `/app?view=activas` or `/app?view=archivadas` redirect cleanly from `/app` to `/app/obras?view=...` (preserving `sort` and `dir`).
- `AppSidebar` highlights the primary home link on both `/app` and `/app/obras` (plus `/app/projects/*` and `/app/partidas/*`).
- All UI strings live in `web/src/i18n/dictionaries.ts` in both `es` and `en` with matching shapes, zero em/en dashes, zero software jargon ("feed", "commits", "repos"), and zero emoji (monochrome SVG line icons from `web/src/components/icons.tsx` only).

### Dashboard Sections (`/app`)

1. **Header & Tabs:**
   - Kicker (`INICIO` / `HOME`), page heading (`Actividad en tus obras` / `Site activity`), live status pill (`{count} sin revisar` or `Al día`), time-window `SegmentedControl` (`7d`, `14d` default, `30d`), and `Marcar todo al día` button when `totalUnread > 0`.
   - `HomeTabs` (`Actividad` with unread pill when > 0, `Obras` with active site count).
2. **Summary Strip:**
   - Responsive grid of 5 compact metric plates (`--paper-2`, `--radius: 10px`, `--shadow-soft`, `tabular-nums`, monochrome icon):
     - Unread movements (`Sin revisar` / `Unread`)
     - Entries (`Registros` / `Entries`)
     - Change requests (`Solicitudes` / `Requests`)
     - Blueprints & docs (`Planos y docs` / `Blueprints & docs`)
     - Signatures & reports (`Firmas e informes` / `Signatures & reports`)
   - Shows unread count highlighted alongside total in the selected window when unread > 0.
3. **Por obra / By site (Per-site cards):**
   - Sorted by `unreadCount desc`, then `lastActivityAt desc`, then `name asc`.
   - Each card links directly to `/app/projects/[id]` (opening it marks the site seen), displays:
     - Unread pill (`{n} sin revisar` / `Al día`) + last visit label (`Visto hace ...` / `Sin visitar`).
     - Breakdown counts in the window (only non-zero categories shown, e.g. `4 registros · 1 solicitud · 2 planos`).
     - Latest movement summary (actor + movement label + relative timestamp).
     - Secondary link to filter the timeline to that site (`/app?projectId=...#cronologia`).
4. **Por participante / By participant:**
   - Compact horizontal-bar summary panel (following the `EntriesByAuthorChart` pattern in `analitica`) showing active participants across the user's sites in the window:
     - Role-colored initials avatar, name, role label, total count, proportional bar, category breakdown, and clickable filter link (`?actorId=...#cronologia`).
     - Unattributed structural events (`actorId === null`) are omitted from participant bars.
5. **Cronología / Chronological timeline:**
   - Filter bar wrapped in `FiltersSheet` (auto-collapses to a sheet on phone) with `AutoSubmitSelect` controls for:
     - **Obra / Site** (`projectId`)
     - **Participante / Participant** (`actorId`)
     - **Tipo / Type** (`kind`: all, `registro`, `solicitud`, `documento`, `informe`, `firma`, `estructura`)
     - **Estado / Status** (`unread`: all vs `unread`)
   - Entries grouped by calendar day in `APP_TIME_ZONE` (`Hoy` / `Today`, `Ayer` / `Yesterday`, or `formatCalendarDay`).
   - Each row displays unread left indicator + text badge (never color alone), monochrome type icon, actor + localized verb + target title/snippet, site badge, relative time (`formatTimestamp`), and deep link into the target screen.
   - Paginated (`PAGE_SIZE = 30`) via `pageWindow`.
6. **Empty States:**
   - Zero accessible sites -> `EmptyState` pointing to `/app/obras`.
   - Sites exist but zero movements in selected window -> `EmptyState` suggesting a wider window (`30d`) or opening `/app/obras`.
   - Active filters match zero movements -> `EmptyState` with a clear-filters link.

---

## 5. Performance

### Query Bounds & Complexity

- **Time window:** Bounded to `7`, `14` (default), or `30` days (`since = now - windowDays * 86_400_000`). Never performs an unbounded full-table historical scan.
- **Per-source cap:** `PER_SOURCE_LIMIT = 200` rows per domain table, ordered descending by timestamp.
- **Parallel fan-out:**
  - Round trip 1 (1 query): accessible active `Project` rows.
  - Round trip 2 (9 parallel queries via `Promise.all`): `ProjectSeen` + 8 bounded domain queries (`Registro`, `ChangeRequest` opened, `ChangeRequest` resolved, `Document`, `Informe`, `Signature`, `Partida`, `Segment`).
  - Round trip 3 (1 batched query): `User` rows for the deduplicated `actorId` set (`id IN (...) AND companyId = user.companyId`).
- **Zero N+1:** All project names, seen cutoffs, and actor names/roles are resolved in O(1) maps in memory.

### Database Indexes (in Migration)

Existing helpful indexes already present:
- `Partida(projectId, completedAt)`
- `Informe(projectId, createdAt)`
- `Document(projectId, kind, createdAt)`
- `Registro(partidaId, serverCreatedAt)`

Additive indexes included in the migration:
- `ProjectSeen`: primary key `(userId, projectId)` + `ProjectSeen(projectId)`
- `Registro(serverCreatedAt)` — supports cross-project recent-window scans
- `ChangeRequest(projectId, createdAt)` and `ChangeRequest(projectId, resolvedAt)`
- `Document(projectId, createdAt)`
- `Signature(companyId, signedAt)`
- `Partida(projectId, createdAt)`
- `Segment(projectId, createdAt)`
