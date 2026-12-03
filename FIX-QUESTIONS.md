# Fix brief questions

## R-06 Pendientes: two item kinds need a rule the app does not have

Not built. Pendientes lists open solicitudes, alerts and registro reminders, each with its status and due date.

1. **Partidas past due.** A partida has no due date. Today the only dated items are reminders on registros and on solicitudes, and those are listed and marked "Vencido" once past. Should partidas get a due date field, or should Pendientes treat "open and more than 14 days without a registro" as past due?
2. **Signatures needed.** Nothing says which partidas must be signed, or by whom. Should every concluded partida without a signature count as pending? If so, for which roles? Note that on a site with many concluded partidas this would add one pending item each.

No per-item assignee exists either, so "assigned to me" means "on an obra I can open".

## R-22 English for the PDF, the install name, and the public landing page

The in-app English UI now uses one term per concept: work item, log, entry, site, blueprints. These three surfaces were left unchanged, because translating them changes a document, an install name, or public marketing copy.

1. The English button still says "Export Progress Record". The PDF body stays in Spanish even when the UI is English, including "Estado del Cuaderno" in the partida report route. Should the PDF follow the UI language, or stay a Spanish document?
2. The browser title, the meta description (`web/src/app/layout.tsx`), and the PWA manifest name and description (`web/src/app/manifest.ts`) are Spanish ("Raphel — La caja negra de tu obra"). Should the tab title and the install name follow the language?
3. The public landing page still uses "record" and "project" in its marketing copy. Should that copy be rewritten to the in-app glossary?
4. The request access, forgot password, reset password, and activate account screens are fixed Spanish, even when the visitor picked English on the sign-in page. Should they follow the language choice?
