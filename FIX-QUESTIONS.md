# Fix brief questions

## R-06 Pendientes

**Answered 2026-12-05 and built.** Partidas have an optional due date, and an open one past it is listed. Every concluded partida with no signature made since its conclusion is listed until somebody signs it.

**Open: which role must sign a concluded partida?** The answer to "should every concluded partida without a signature count as pending?" left the role blank. For now anyone who can open the obra sees the item, and anyone who could sign before can still sign; the first signature after the conclusion clears it for everybody. Should only one role (or several) be able to clear it, and should only those roles see it?

No per-item assignee exists either, so "assigned to me" means "on an obra I can open".

## R-22 English for the PDF, the install name, and the public landing page

The in-app English UI now uses one term per concept: work item, log, entry, site, blueprints. These three surfaces were left unchanged, because translating them changes a document, an install name, or public marketing copy.

1. The English button still says "Export Progress Record". The PDF body stays in Spanish even when the UI is English, including "Estado del Cuaderno" in the partida report route. Should the PDF follow the UI language, or stay a Spanish document?
2. The browser title, the meta description (`web/src/app/layout.tsx`), and the PWA manifest name and description (`web/src/app/manifest.ts`) are Spanish ("Raphel — La caja negra de tu obra"). Should the tab title and the install name follow the language?
3. The public landing page still uses "record" and "project" in its marketing copy. Should that copy be rewritten to the in-app glossary?
