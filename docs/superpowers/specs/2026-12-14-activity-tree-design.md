# Activity dashboard v2: the activity tree

Date: 2026-12-14. Builds on `2026-12-14-activity-dashboard.md` (same branch, `feat/activity-dashboard`).

## Intent

The first dashboard reads like a generic AI analytics page: five big KPI cards, site cards, a long feed.
The user wants:

1. A compressed header, not KPI cards.
2. Direct access to the real place (obra, bloque, partida, plano, solicitud) from anything you explore.
3. Clicking a figure shows its items at the side without leaving the dashboard.
4. **The headline feature: the activity tree.** Each obra's activity as a directory tree with branches,
   like Obsidian's file explorer (not its graph view). It must be the most visible thing on the page
   and easy to follow.

## Goals / non-goals / anti-goals

- Goal: in one glance, see *where* things moved; in one click, get there.
- Goal: the tree is the main surface, the timeline is secondary context for the selected branch.
- Non-goal: a node/edge graph, drag-and-drop, editing from the tree.
- Anti-goal: a tree that is a wall of identical rows. If you cannot tell in two seconds which branch
  has news, it failed.
- Anti-goal: KPI-card look returning in another form.

## Approaches considered

- **A. Explorer + scoped timeline (chosen).** Left: tree (hero, wide). Right: timeline of the selected
  node. Side sheet for header figures and leaf details. Matches the Obsidian mental model; reuses
  `sheet.tsx`.
- B. Tree only, movements as leaves, no timeline. Simplest, but loses the "what happened when" view.
- C. Keep site cards, add tree as a third tab. Hides the headline feature behind a click. Rejected.

## Design

### Header (one line)

`Actividad en tus obras` then an inline stat line:
`383 sin revisar · 200 registros · 99 solicitudes · 200 planos · 0 firmas`, then `7d|14d|30d` and
`Marcar todo al día`. Each figure is a text button (mono numerals, no cards, no icons-in-boxes).
Clicking one opens the **side sheet** (right on desktop, bottom on phone) listing those items grouped
by obra; each row has a direct link to its real page. Zero figures are muted and not clickable.

### The activity tree (hero)

Structure, from the real model:

```
Obra
├─ Bloque (Segment)
│  ├─ Partida
│  │  ├─ Registros        (leaf group)
│  │  └─ Firmas           (leaf group)
│  └─ Planos del bloque   (Document.segmentId)
├─ Partidas sin bloque
├─ Planos de la obra      (Document.segmentId null)
└─ Solicitudes            (each also referenced under the bloques/partidas it touches)
```

Easy to follow, concretely:

- **Guide lines.** Thin vertical indent rails per level (Obsidian style) so the eye follows a branch
  down; the rail of the selected path is drawn in the accent colour.
- **Counts roll up.** Every node shows its unread count (orange dot + number) and total in muted text;
  a parent's count is the sum of its children, so you can follow the dots down to the source.
- **Smart default expansion.** On load, branches with unread items are expanded to the deepest node
  that has news; quiet branches stay collapsed and dimmed. Obras with no movement in the window fold
  into one row ("14 obras sin movimiento").
- **Toggle "Solo novedades"** (default on when anything is unread): hides branches with zero unread.
- **Each row carries:** chevron, type glyph (monochrome line icon: obra, bloque, partida, plano,
  solicitud), name, last-activity time ("hace 2 h"), who moved it last (initials), counts.
- **Breadcrumb** above the timeline: `E2E Obra Demo / Bloque A / Partida 3`, each crumb clickable.
- **Two actions per row:** click the row = select (scope the timeline, update breadcrumb, sync to URL
  `?node=`); hover/focus shows `Abrir` = go to the real page.
- **Expand/collapse all** and **Ir a la novedad siguiente** (jumps selection to the next unread leaf).
- **Keyboard:** ARIA `tree`/`treeitem`; arrows move/expand/collapse, Enter selects, `o` opens.
- **Phone:** the tree is full width; tapping a branch drills into it (breadcrumb at top acts as back);
  the timeline for that node sits below the tree list; side sheet becomes a bottom sheet.

### Timeline (secondary)

Same grouped-by-day, burst-collapsed timeline as v1, scoped to the selected node (all obras when
nothing is selected). Participant becomes a filter chip row above it; the separate "Por participante"
card is removed. Each entry shows its tree path in small text and an `Abrir` link.

### Side sheet

Reuse `web/src/components/sheet.tsx`. Opened by header figures and by clicking a timeline entry.
Shows the item(s), their tree path, who/when, and the direct link. URL keeps `?sheet=` so back works.

## Constraints

- Same access rule (`projectAccessWhere`, archivedAt null), same unread rule and ProjectSeen table as v1.
  No new table expected; tree is built server-side from the existing per-source queries plus Segment
  and Partida names for the involved IDs.
- Solicitudes map to bloques/partidas via `ChangeRequestSegment` / `ChangeRequestPartida`; unlinked
  ones sit under the obra's `Solicitudes` node.
- Registro → Partida → Segment (nullable). Firmas via Signature.partidaId.
- No emoji; construction-Spanish canon; es/en dictionaries; light + Oscuro themes.
- Tree data capped per obra (top N partidas by recency, with "N más") to keep payload bounded.

## Left to the builder

Exact spacing and glyphs, the N cap, the client/server split for expansion state, and test layout.

## Revision 2026-12-14 (after first preview): the tree becomes a diagram

User feedback on the explorer list: "I like how it looks, but I want it like a family tree of folders,
a big algorithmic tree. Simple visualization; this feels too overwhelming. It must cover half the
screen. Keep the folder structure as a secondary visualization."

### What changes

- **Primary view = tree diagram ("Árbol").** A top-down family-tree / org-chart layout drawn on a
  canvas that takes the top half of the content area (height `50vh`, min 420px, full content width).
  Root node "Todas las obras" at the top; branches drawn as smooth or right-angle connector lines
  (SVG) down to obra nodes, then bloques, then partidas / planos / solicitudes.
- **Simple by default (progressive disclosure).** On load show only: root, the obras that have news
  (quiet ones folded into one "N obras sin movimiento" node), and the children of the obra with the
  most unread. Clicking a node selects it, reveals its children and collapses unrelated siblings'
  subtrees, so at most ~3 levels are on screen at once. Clicking the selected node again collapses it.
- **Node = folder card.** Small card with folder-type line icon, name (truncated, full name in
  tooltip/aria-label), unread dot + count, muted total. Quiet nodes muted. Selected node and the path
  from root to it highlighted in the accent colour (edges too), so the path reads like a bloodline.
- **Layout.** Pure TS tidy-tree layout (Reingold-Tilford style: parents centred over children, no
  overlap), no new dependency. If the tree is wider than the canvas: the canvas scrolls/pans
  horizontally, "Centrar" button re-centres on the selection, and the view auto-scrolls to keep the
  selected node visible. Smooth 150ms transitions on expand (respect prefers-reduced-motion).
- **Same selection model.** Selecting a node sets `?node=`, updates breadcrumb and scopes the timeline
  (below the canvas). Each node has an "Abrir" affordance to the real page (on selection, shown on the
  selected card). Keyboard: Tab into the canvas, arrows move parent/child/sibling, Enter selects, `o` opens.
- **Secondary view = "Carpetas".** The existing explorer list (`activity-tree.tsx`) stays, behind a
  two-option switch above the canvas: `Árbol | Carpetas`, choice persisted in a cookie or localStorage.
  Default `Árbol` on ≥ 1024px.
- **Phone (< 640px).** Default `Carpetas` (the drill-in list already works well); `Árbol` still
  available, drawn left-to-right with horizontal scroll.
- **Fix from preview:** header unread count and side sheet count must come from the same source
  (header showed 378, sheet 376).
- Header stat line, side sheet, timeline and participant chips stay as built.
