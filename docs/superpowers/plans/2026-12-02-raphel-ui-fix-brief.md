# Raphel UI fix brief, execution plan

Spec: docs/superpowers/specs/2026-12-02-raphel-ui-fix-brief.md

## Global Constraints

Work one cue at a time, in order. One branch or commit per cue, titled with its ID (for example R-01).
Before each cue, read the files it names. If a path is wrong, find the real one with search and note it in the commit.
Keep the current look: "Cuaderno de Obra" theme, dark and light, orange accent, mono labels. Do not redesign beyond the cue.
Spanish first. Every new string goes in both ES and EN through the existing i18n setup. No emoji in UI; use monochrome SVG icons from icons.tsx. No em or en dashes in UI copy.
Never weaken the append-only record model. Corrections append, nothing is edited or deleted in a cuaderno.
Each cue has Done when checks. Verify them in the browser at 1440px and 390px, ES and EN, dark and light. Add or update a Playwright test where the cue says so.
Do not push, deploy, or merge. Leave that to the owner.
If a cue needs a product decision you can't infer, stop that cue, write the question in FIX-QUESTIONS.md, and move to the next cue.
Severity: BLOCKER (fix first), WORTH FIXING (fix in order), MINOR (only if time allows).

Phase 1: Blockers
Change request detail (none exist yet), the Invitar colaborador focus states, the registro form at phone width, real-device behavior of the phone menu.

Reference files
Critique notes (kept by the reviewer, not in the repo): /workspace/critiques/record-360/ (public-pages, app, deep-pass, benchmark with source links, fix-list).

## Task 1: R-01 BLOCKER: Entries sealed without GPS are shown as complete

Where: /app/partidas/[id] registro list, the registro form, and the server code that creates and seals a registro.
Seen: a saved entry reads GPS sin GPS · HASH ab13b429… · inalterable. The landing page promises time, GPS and a seal on every entry. The Nueva solicitud sheet opens straight into "Permiso de ubicación denegado. Actívalo en la configuración del navegador y reintenta."
Do:
In the registro form, show the GPS state before submit: "Ubicación lista", "Obteniendo ubicación…", or "Sin ubicación" with a Reintentar button and a one-line reason.
Allow saving without GPS (the field can't always have it), but require one explicit confirm: "Guardar sin ubicación".
On the saved entry, replace GPS sin GPS with a clear chip: "Sellado sin ubicación" (warning style) or "Sellado · 18.48°N 69.93°O" (normal).
Request location only when the user starts a record that needs it, not on sheet open. In Nueva solicitud, show the GPS state the same way as the registro form instead of an error on open.
Done when: a record saved with location denied shows the warning chip; nothing displays "GPS sin GPS"; opening Nueva solicitud shows no error until the user acts.
Benchmark: Raken and Procore's planned Daily Log Agent flag missing info before finalizing.

## Task 2: R-02 BLOCKER: AI reports stuck on "Generando…" forever

Where: project Informes tab (/app/projects/[id]/informes), the report generation API/job code and the report model in Prisma.
Seen: reports requested 7 Sept and 21 Sept 2026 still show a disabled "Generando…" button in December.
Do:
Give each report a status: QUEUED, GENERATING, READY, FAILED (add a migration if needed) plus startedAt, finishedAt, error.
Fail any job in GENERATING longer than a timeout (pick 5 minutes unless the code shows a reason for more). Run that check on read so stuck rows heal without a cron.
UI per row: En cola / Generando (with elapsed time) / Listo with Descargar / Falló with a short reason and Reintentar (creates a new job).
Send one notification "Informe listo" or "Informe falló" into the Requiere acción lane (see R-05).
Data fix: mark the existing stuck September rows as FAILED.
Done when: no row stays in Generando past the timeout; Reintentar works; a Playwright test covers the failed state.
Benchmark: NN/g waits guidance (show progress, let it run in background, make completion salient), AWS Cloudscape progressive steps (explicit error and stopped states with Retry).

## Task 3: R-03 Project page header buries the work

Where: /app/projects/[id] layout shared by Partidas, Planos, Solicitudes, Analítica, Informes.
Seen: cover photo, owner and description text, a raw native "Choose File / No file chosen" input (English), Cambiar portada, Archivar, the team list with Quitar buttons, and the assign form all sit above the tabs on every tab. Partidas start about 430px down.
Do:
Replace the header with one compact strip: project name, ACTIVO badge, owner, avance %, partidas count, and at most two actions (for example Nuevo registro, plus an overflow menu with Renombrar, Cambiar portada, Archivar, QR).
Add an Equipo (or Ajustes) tab holding the team list, assign form, cover upload and project code/QR.
Hide the native file input behind the styled Cambiar portada button.
Default tab stays Partidas.
Done when: at 1440x900 the first partida block is visible without scrolling; no native file input text is visible anywhere.
Benchmark: Atlassian tabs guidance (only info common to all tabs above the tab line), Salesforce Lightning highlights panel.

## Task 4: R-04 Team member removal has no confirmation

Where: team list (moving to the Equipo tab in R-03), Quitar buttons; also /app/admin Archivar.
Do: confirm dialog or a 5 second undo toast naming the person and role. Same for Archivar on obras.
Done when: one click on Quitar never removes a member immediately.

## Task 5: R-05 Notifications: split action from activity

Where: /app/notifications, sidebar badge, notification creation code.
Seen: 87 unread, 0 read. Almost every row is "Partida concluida…". The one critical item (SC-2, se debe rehacer la orden) is buried. Each row carries a redundant "NO LEÍDA" tag inside the Sin leer section, and a per-row Marcar leída button.
Do:
Two lanes: "Requiere acción" (change requests, alerts, critical severity, failed reports, mentions, items assigned to me) and "Actividad" (completions, reopenings, uploads).
Sidebar badge counts only Requiere acción.
Roll up completions into one row per block per day ("Oficina de Mantenimiento: 4 partidas concluidas").
Remove the NO LEÍDA tag inside Sin leer. Add multi-select with Marcar leídas and a Hecho action that clears an item from the inbox.
Pin unresolved critical items at the top.
Done when: the SC-2 item sits at the top of Requiere acción; the badge reflects only that lane.
Benchmark: Linear Inbox priority tab, GitHub Done and bulk triage, IBM Carbon on alert fatigue, Procore My Open Items.

## Task 6: R-06 Pendientes becomes the main work inbox

Where: /app/pending, sidebar.
Do: show items assigned to the current user across obras with due date and status (open solicitudes, partidas past due, signatures needed). Keep the existing filters. Write a real empty state (see R-17).
Benchmark: Procore My Open Items next to the bell.

## Task 7: R-07 Home repeats the same counts three times

Where: /app.
Seen: big "02 · 2 activas · 0 archivadas" header, two stat cards Activas/Archivadas, and the sidebar ESTADO block (2 / 0 / 87). Project cards show hex codes like 34c0dfe.
Do: keep one count (the header). Remove the two stat cards and the sidebar ESTADO block. Replace the hex code on each card with one risk signal (for example "3 partidas con más de 14 días" or "1 solicitud crítica"). Optional: a "Para ti" strip above the list pulling from R-06.
Done when: each number appears once on the page.

## Task 8: R-08 Block view: cuaderno buried, labels repeated

Where: /app/projects/[id]?block=....
Seen: every card has a rotated "Oficina de Mantenimiento" label though all cards are in that block. The Cuaderno feed and block list sit below 13 cards.
Do: drop the rotated label when viewing a single block. At 1440px move the Cuaderno feed into a right rail beside the grid; on phone keep it below with a jump link.

## Task 9: R-09 False alarm on finished partidas

Where: partida cards, the "MÁS DE 14 DÍAS" tag logic.
Do: show the tag only on partidas that are not CONCLUIDA.
Done when: no 100% concluded partida shows the tag.

## Task 10: R-10 Partida page layout and actions

Where: /app/partidas/[id] and the side sheet on the block view.
Seen: "Borrar partida" is tiny plain text next to "Verificar integridad", which contradicts "nada se borra". The main action Registrar is cream while orange is used on lesser buttons. The sheet title is truncated ("Confección de nuevos mu…"). "Editar partida" looks like plain text.
Do:
Move Borrar partida into an overflow menu with a typed confirm, or replace it with Archivar if deleting conflicts with the record model (if unsure, log in FIX-QUESTIONS.md).
Make Registrar the orange primary on this page.
Let titles wrap in the sheet (max 2 lines, full text on the page).
Style Editar partida and Reabrir partida as real buttons with 44px touch height on phone.
At 1440px: cuaderno timeline in the main column, details (estado, avance, responsable, firmas) in a right rail.
Benchmark: Jira issue view, Salesforce record pages.

## Task 11: R-11 Field capture: camera and voice first

Where: the registro form.
Seen: photo/video uses a native "Choose Files / No file chosen" input in English, with no camera button. Voice is a small Dictar button.
Do: a capture bar with four equal buttons (Voz, Foto, Video, Nota). Foto/Video use accept="image/*" / video/* with capture="environment". Show thumbnails before saving. On phone, pin the bar to the bottom of the partida page.
Done when: on a phone, Foto opens the camera directly; no English browser file text shows.
Benchmark: Fieldwire, Raken daily reports, Procore AI Go voice-first.

## Task 12: R-12 Signature form looks unfinished

Where: FIRMAS section on the partida page.
Do: put the declaration, password and Firmar in a bordered card; give the password field a visible box and label; make Firmar a real button.

## Task 13: R-13 Offline and sync state is invisible

Where: global app shell and registro list; IndexedDB queue (idb).
Do:
A persistent bar when anything is queued: "3 registros sin sincronizar", with a sync-now action.
Per-entry state: Guardado en el teléfono, Sincronizado, Sellado.
Queued entries never vanish on failure; they retry with backoff and show an error state if stuck.
Benchmark: Autodesk Build offline downloads, Raken offline cache, Fieldwire offline.

## Task 14: R-14 Planos: in-app viewer

Where: Planos tab.
Seen: clicking a plan opens the raw PDF in a new browser tab (/api/media/....pdf).
Do: open plans in an in-app viewer (pdfjs is already a dependency) with zoom and a Volver. Later step, optional: pin a registro or solicitud to a point on the plano, with links both ways, and count badges on each plan tile.
Benchmark: Fieldwire plan view, Autodesk sheets.

## Task 15: R-15 Solicitudes: status flow and required fields

Where: Solicitudes tab and Nueva solicitud sheet.
Seen: no required markers or help text; no visible status flow.
Do: mark required fields; show a status line on each solicitud (Borrador, Enviada, En revisión, Aprobada or Rechazada) with who holds it and a deadline; link to affected bloques/partidas. Owner preview is a later step.
Benchmark: Procore change order statuses, Buildertrend change orders.

## Task 16: R-16 Analítica and Informes load slowly

Seen: skeletons for about 8 seconds.
Do: render 3 or 4 KPI tiles first and stream the charts; cache per-obra aggregates; show "Actualizado hace X". Anything past 10 seconds shows a message instead of a skeleton. Do not show a skeleton for loads under 1 second.
Done when: KPIs appear in under 2 seconds on a warm cache.
Benchmark: Atlassian skeleton guidance, Cloudscape loading guidance.

## Task 17: R-17 Empty states

Where: Pendientes ("No hay pendientes por resolver."), Solicitudes ("Sin solicitudes de cambio todavía."), Archivos de la obra, new block.
Do: each gets one line on why it's empty, one line on what to do, and one primary action.
Benchmark: IBM Carbon empty states.

## Task 18: R-18 Date format

Where: date inputs in Notificaciones filters, Informes, registro Recordatorio, Nueva solicitud.
Seen: mm/dd/yyyy in a Spanish DR app.
Do: render dates as dd/mm/aaaa in ES and keep the browser locale correct (set lang, use a localized picker if the native one ignores it). Show times as "4:42 p. m." rather than "GMT-4" strings in the UI.

## Task 19: R-19 Project tabs cut off

Seen: tab row is cut off; Analítica and Informes are hidden with no scroll cue.
Do: horizontally scrollable tabs with an edge fade, or a compact select. All five tabs reachable.

## Task 20: R-20 Menu button may not respond to tap

Seen: in device mode, a click on "ABRIR MENÚ" only selected its text; Enter opened it. Confirm on a real phone first.
Do: make sure the toggle is a real <button> with the handler on click/pointer, user-select: none, and a 44px target. Add a Playwright mobile test that taps it.

## Task 21: R-21 Small touch targets

Seen: Filtrar, Limpiar, Reabrir partida, Editar partida, Marcar leída are small on phone.
Do: minimum 44x44px touch targets on phone.

## Task 22: R-22 English UI mixes languages

Seen: "New Registro", "Open Cuaderno", "Edit partida", while other screens say "Work item".
Do: pick one EN term per concept (partida = Work item, cuaderno = Log, registro = Entry, obra = Site, planos = Blueprints) and apply everywhere.

## Task 23: R-23 Keyboard

Seen: focus is visible (good), but there's no skip link and 9 sidebar stops come before content.
Do: add a "Saltar al contenido" skip link as the first focusable element.

## Task 24: R-24 Contrast

Seen (axe): "Partida" labels in the light sealed card on the landing page are #7d8080 on #f2f1ec, 3.52:1.
Do: darken to about #5f6262 (4.5:1 or better). Run axe on /app pages too and fix any color-contrast hits.

## Task 25: R-25 Landmarks (MINOR)

Home has two <main> elements; /request-access has none. Fix to exactly one <main> per page.

## Task 26: R-26 Landing hero demo uses dev language

Seen: 2026-05-31T08:42:17Z and 0x7f3a9c…e91c.
Do: "31 may 2026 · 4:42 a. m." and a "Sello verificado" chip with an SVG check; hash in a tooltip.

## Task 27: R-27 Landing repeats one promise four times

Seen: offline, sealed, never deleted appears in the hero demo, the four features, the four steps and the stats.
Do: remove the "Hecho para el campo" features block; keep steps and stats.

## Task 28: R-28 Two primary styles for Solicitar acceso

Do: orange for the primary action everywhere; header button becomes an outline style.

## Task 29: R-29 Forms use placeholders as labels

Where: /login, /request-access, and app forms.
Do: visible labels above fields; mark optional fields; phone hint "809 000 0000".

## Task 30: R-30 Mono text too small

Seen: kickers, plate labels and the login footer around 10px; login footer runs two links together.
Do: minimum 12px; split the login footer links onto separate lines.

---

# Owner decisions (answered 2026-12-05)

Commit titles use R-06 for Tasks 31-32 and R-22 for Tasks 33-34. Global Constraints apply. The home page is left as it is (owner answer 5A).

## Task 31: Optional due date on a partida (answer 1A)

- Nullable calendar date on Partida, hand-written migration (`prisma migrate dev` is broken). No new table.
- Set on create and edit by whoever can already create or edit a partida; can be cleared; each change is audit-logged like other partida edits. It is never part of a registro, hash or seal.
- Shown on the partida (and card) with a day-first date in ES, "Vencido" / "Overdue" when past.
- Pendientes lists a partida that is open, not archived, and whose due date is before today in America/Santo_Domingo, with status and due date, and counts it wherever Pendientes is counted.

## Task 32: Concluded partidas need a signature (answer 2A)

- Pendientes lists every concluded, not archived partida with no signature made at or after its conclusion, linking to the place to sign. Reopening removes the item; concluding again requires a new signature.
- The owner chose "every completed partida" but left the signing role BLANK. Do not restrict who can sign or who sees the item. Record the open role question in FIX-QUESTIONS.md.
- Existing concluded partidas will appear at once. That is expected; make sure the page handles a long list.

## Task 33: PDFs follow the user's language (answer 3B)

- Every PDF (partida report, informes, anything else generating PDF) uses the requesting user's UI language for all labels, headings, dates and default file name.
- Text people wrote (registros, names) is never translated. Newly generated AI report text is written in the requester's language; keep the model unchanged. Existing stored reports are not regenerated.
- Times in PDFs are America/Santo_Domingo, formatted as the app shows them, not UTC. Language and time formatting must not change any stored hash or seal, or break verification of existing ones.

## Task 34: Tab title and install name follow the language (answer 4B)

- Document title, meta description, apple web app title and PWA manifest name and description in ES and EN, following the app's language setting. No em or en dashes.
- A manifest request may arrive without cookies and may be cached (browser or service worker). Verify what the browser really receives in each language.
- Spanish is the default.
