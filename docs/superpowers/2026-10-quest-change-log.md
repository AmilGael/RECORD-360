# Quest change log (October 2026 onward)

One entry per quest PR. Audience: Gamaliel and the next AI agent working in this repo. Facts only.

## Q0: Playwright e2e harness, real-user login (chore/e2e-harness, 2026-10-16)

- **What users will notice:** nothing. No app code changed; nothing under `web/src` was touched.
- **What changed in code:**
  - `web/playwright.config.ts`: projects `phone` (390x844, touch) and `desktop` (1280x800); starts `npm run dev`, or `npm run build && npm start` with `E2E_PROD=1`; loads `web/.env.e2e.local`.
  - `web/e2e/helpers/auth.ts`: `loginAs(page, "admin" | "resident")` through the real `/login` form; `signOut(page)` opens the phone drawer when needed.
  - `web/e2e/helpers/guards.ts`: `test` fixture that fails any test on console errors, page errors or CSP violations.
  - `web/e2e/helpers/prefs.ts`: `setLang` / `setTheme` via the app's own cookies `r360_lang` (`es`/`en`) and `r360_theme` (`dark` = night, `light` = day).
  - `web/e2e/smoke.spec.ts`: admin and resident log in, see the Obras dashboard, sign out, in es and en.
  - `web/e2e/setup/dev-fixture.spec.ts` (tag `@setup`): builds local demo obra "E2E Obra Demo" through the UI.
  - `web/package.json`: `@playwright/test` (exact version) and script `e2e`; `web/.gitignore`: Playwright output folders.
- **Migrations:** none.
- **Rules for future work:**
  - Specs import `test`/`expect` from `e2e/helpers/guards.ts`, not from `@playwright/test`, so the console/CSP guard always runs.
  - Select by role, label, placeholder and visible text using strings from `src/i18n/dictionaries.ts`; never add test ids or test-only code to `web/src`.
  - Credentials live only in gitignored `web/.env.e2e.local` (`E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`, `E2E_RESIDENT_EMAIL`, `E2E_RESIDENT_PASSWORD`). Never create users from tests.
  - Screenshots go to `web/e2e/artifacts/` (gitignored).
  - `@setup` specs are excluded unless `E2E_SETUP=1`, run on desktop only, and refuse any non-localhost base URL.
  - After a client-side navigation, wait for real page content before asserting: the URL changes while `loading.tsx` is still showing.
  - e2e stays out of Vitest's `include`; tsc and eslint cover it.
  - Login lockout: 5 failed logins for the same email and IP lock that pair for 15 minutes. E2E tests that exercise lockout must use a made-up email (e.g. lockout-test@raphel.test), never the E2E accounts, or parallel specs fail.
- **How to verify:**
  - `npm run e2e` from `web/` (8 smoke tests: 2 roles x 2 languages x 2 viewports).
  - Demo data: `E2E_SETUP=1 npx playwright test --grep @setup --project desktop`. It fills in only missing pieces and writes nothing once complete. Result: 3 bloques (Cocina, Lavandería, Sala) x 4 partidas, resident assigned.
- **Known limits:**
  - The smoke test covers login, dashboard and sign-out only; theme switching is not exercised.
  - Screenshots can catch the `.reveal` fade-in partway.
  - Prisma CLI reads only `web/.env`. Run it as `node --env-file=.env.local node_modules/prisma/build/index.js <cmd>`, and never create `web/.env`.

## Q1: Pilot blockers (fix/pilot-blockers, 2026-10-16)

- **What users will notice:** emails log in regardless of case or stray spaces; after 5 failed logins the 6th shows "Demasiados intentos…" with a reset link; a password reset lifts that email's lockout; phone keyboards no longer capitalize email fields; large plano uploads can reach R2 once the build sees the S3 vars; missing or foreign obra/partida/cambio links show a branded 404; crashes show a branded error screen with a "Código".
- **What changed in code:**
  - `src/lib/auth/email.ts`: `normalizeEmail()`, used by login, throttle keys, reset, access requests, `createUser`, `scripts/create-admin.ts`.
  - `src/lib/auth/credentials.ts`: exact lookup, then single case-insensitive legacy match; bcrypt runs against a cost-10 dummy hash on no-user/disabled/unactivated paths.
  - `src/lib/auth/authorize.ts` + `errors.ts`: authorize moved out of `auth.ts`; throws `LockedOutSignin` (`code = "locked"`) when blocked. `login/page.tsx` maps it to `?error=locked`.
  - `src/app/actions/password-reset.ts`: after commit, deletes only `<email>|*` LoginAttempt keys.
  - `src/lib/security-headers.ts`: `connect-src` adds `new URL(S3_ENDPOINT).origin` when `S3_BUCKET` is set; throws if the endpoint is missing, invalid or not https.
  - `src/app/{error,global-error,not-found}.tsx`, `src/app/app/{error,not-found}.tsx`, `components/{error-screen,not-found-screen}.tsx`; copy in `src/i18n/errors-copy.ts`.
  - Obra, partida and cambio detail pages: `findFirst` + `notFound()` with the same access filter.
  - `vitest.config.ts`: `oxc.jsx.runtime = "automatic"` (Vite 8 ignores `esbuild`) so tests can render components.
- **Migrations:** none.
- **Rules for future work:**
  - Normalize every email with `normalizeEmail()`; never inline `trim().toLowerCase()`.
  - Lockout must stay existence-independent (blocked key throws before any user lookup). Do not add messages that differ for known vs unknown emails.
  - Prisma `startsWith`/`contains` leave `_` as a SQL wildcard: re-check matches literally before deleting.
  - Client components must not import `dictionaries.ts` values. Copy needed on the client goes in a small plain-data module (like `errors-copy.ts`) re-exposed in `dictionaries.ts`.
  - Error screens never render `error.message`; only `error.digest`.
  - Detail pages use `findFirst` + `notFound()`, never `findFirstOrThrow`, so missing and cross-tenant ids look identical.
  - Netlify: `S3_BUCKET` and `S3_ENDPOINT` need the "Builds" scope; the CSP is computed at build time.
  - Tests importing `@/lib/auth/errors` must mock `next-auth` with `@auth/core/errors`' `CredentialsSignin` (next-auth's entry does not load under Vitest).
- **How to verify:** `npm test` (602 tests); `npx playwright test e2e/pilot-blockers.spec.ts` against a production build; after deploy, `curl -sI https://www.raphel360.com/login | grep -i content-security-policy` must show the R2 origin in `connect-src`.
- **Known limits:**
  - F1 (CSP for R2) cannot be reproduced locally (no S3 in `.env.local`); unit tests plus the production curl check are its only verification.
  - Next 15.5 streams the /app shell through `/app/loading.tsx` before `notFound()` resolves; React recovers the boundary on the client and Next reports React error #419. The page shown is the correct 404. `e2e/pilot-blockers.spec.ts` ignores only that error, only after the 404 heading is visible. Revisit when Next is upgraded.
  - Lockout e2e runs leave `LoginAttempt` rows for `lockout-*@raphel.test` in the local DB.
  - Error boundaries are verified by render tests only; there is no route that triggers them on purpose.
  - `/forgot-password` and `/request-access` copy is still hardcoded Spanish.

## Q2: Time zone correctness (fix/app-timezone, 2026-10-16)

- **What users will notice:** reminders fire at the typed time (they fired 4 h early, and anything under 4 h ahead was rejected as past); record cards, signatures, conclusion, notifications, due dates and cambio times show Santo Domingo time with "GMT-4"; date filters include their whole "to" day; PDF reports and informes with a date-only "to" now include that evening's registros (they stopped at 19:59); informe prompts state "Horas en hora de República Dominicana (UTC-4)"; saving while offline no longer leaves the page.
- **What changed in code:**
  - `src/lib/time/zone.ts`: `APP_TIME_ZONE` (`NEXT_PUBLIC_APP_TIME_ZONE`, default `America/Santo_Domingo`, invalid falls back), `zonedWallTimeToUtc`, `startOfDayUtc`/`endOfDayUtc`, `parseInstantInput`, `parseDayBound`. Intl only.
  - `src/lib/format/datetime.ts`: every format pins `APP_TIME_ZONE`; new `formatRecordTime` (offset label); future instants are absolute, never "ahora". `src/lib/format/period.ts`: `formatPeriodDate`.
  - Composer and cambio form convert datetime-local to ISO in the browser (`src/lib/time/local-input.ts`); the input `min` is set after mount. Server parsers read offset-less values in `APP_TIME_ZONE`.
  - `parseRangeParam` / informe `parseDate`: date-only bounds are local days. PDF "Periodo" and informe PERIODO use `formatPeriodDate`.
  - `src/lib/offline/sync.ts`: `syncQueue` returns `{ synced }`; `OfflineProvider` refreshes only when it is > 0 (also drops the refresh on every page load). The composer no longer syncs or refreshes itself. A capture queued during a running pass is sent by that pass instead of waiting for the next page load.
- **Migrations:** none.
- **Accepted side effect:** the informe idempotency key changes for date-only periods, so the first identical request after deploy generates once more instead of reusing the old informe.
- **Rules for future work:**
  - No raw `toLocale*` in `web/src`. Use `formatRecordTime` for times that belong to the record, `formatTimestamp`/`formatDate` elsewhere.
  - Never `new Date(userInput)` on a wall-clock value: convert in the browser to ISO, or parse with `parseInstantInput`. Day filters use `parseDayBound` (or `startOfDayUtc`/`endOfDayUtc`).
  - Stored instants, `serverCreatedAt`, hashing and `idempotency.ts` stay UTC; PDF timestamps stay UTC with the "UTC" label.
  - Changing `NEXT_PUBLIC_APP_TIME_ZONE` needs a rebuild (inlined in the client bundle).
  - Call `router.refresh()` only after the server accepted work. `navigator.onLine` is not proof of a connection; a failed refresh navigates to the offline page.
- **How to verify:** `TZ=UTC npm test` and `TZ=Asia/Tokyo npm test` (653 tests); `E2E_PROD=1 npx playwright test e2e/app-timezone.spec.ts --workers=1` against a production build (20 tests, offline included).
- **Known limits:**
  - Offline entries queued by older builds hold offset-less values and are read as Santo Domingo time, whatever the device zone was.
  - On phone the pending "Resolver" button sometimes stays disabled after the action succeeds; the spec reloads to confirm the resolution.
  - E2E registros stay in the local DB (append-only), all in "Pruebas automáticas" (bloque Sala, E2E Obra Demo), with reminders resolved.

## Q3: Volver, pending Resolve, capture status (feat/volver, 2026-10-17)

- **What users will notice:** every app screen except the dashboard root has Volver (never the browser's Back). It returns to the last in-app screen, or to the page's parent if the tab has no history. Partida crumbs are Obras › Obra › Bloque › Partida. Resolving several reminders in a row no longer leaves Resolver stuck. After queueing a registro the composer says it is on this phone, then "Registrado y sellado." once the server takes it; a refusal shows the error and points at the sync list.
- **What changed in code:**
  - `lib/nav/trail.ts` + `nav-trail.tsx` (sessionStorage `raphel:nav-trail`) + `back-button.tsx`. `reconcileOnPop` keeps the trail when only the top equals current (transient-param popstate). A push of the previous screen pops (missed popstate / remount after browser back) so Volver cannot bounce forward.
  - Dashboard `page`/`loading` moved to `app/app/(home)/`; `operator/access-requests/loading.tsx` added. The root `/app` loading boundary is gone.
  - `PendingList` hides a resolved row with `useOptimistic` while the action runs; failure restores the row and shows `pendingWork.resolveError`.
  - `lib/offline/capture-status.ts`: `nextCaptureState` and `syncErrorText`. Sync stores `errorCode` `session_expired` / `forbidden` instead of Spanish text. Composer notices use theme tokens.
- **Migrations:** none.
- **Rules for future work:**
  - Volver is `router.push` of the previous trail entry, never `router.back()`. Only `/app` paths; cap 50. Wrap every sessionStorage access.
  - Client-made sync errors are codes; map them at the UI. Legacy queue items with only `error` render that text.
  - Do not add timers, retries or forced re-renders to paper over a stuck transition.
- **How to verify:** unit tests for trail, capture-status and sync codes. `E2E_PROD=1` `pending-resolve`, `volver`, `capture-status` (phone + desktop, es/en, night/day where the UI changed).
- **Known limits:**
  - Root cause of the stuck Resolver: bundled react-dom (`19.2.0-canary-0bdb9206-20250818`, Next 15.4 through 16.4) drops a ping that arrives during render (`pingSuspendedRoot` when `executionContext & 2`, [react/react#37805](https://github.com/react/react/issues/37805)). Phone production: **21/40 failed** after only narrowing the loading boundary; **0/40 failed** after optimistic Resolve. The hang can still stall `router.push` (Volver after browser back) and `<Link>` clicks; Volver e2e follows setup hrefs with `goto` for that reason. Planos → Analítica → Volver flaked 1/6 on desktop.
  - React #419 on app 404s is gone (0/20 after the route group; Q1's swallow was removed).
  - Server validation messages stay in the language the API sent. The 4xx fallback "No se pudo registrar." is still Spanish.
  - E2E registros stay in "Pruebas automáticas"; their reminders are resolved.

## Q4: Partidas list with half-screen panel (feat/partida-panel, 2026-10-17)

- **What users will notice:** opening a bloque shows the partida list on the left and a panel on the right (desktop, equal columns). Phone: the panel is a 55dvh sheet from the bottom. Tapping a row opens the panel without leaving the list; the first open is a history step, swapping rows replaces it, browser Back / Cerrar / Escape close it. Rows show last activity, 7-day brass and 14-day rust aging, and a Concluida badge. Nuevo registro lands on the Cuaderno composer. An assigned resident still sees Editar partida (same permission as before). Progress 100 still only via Concluir.
- **What changed in code:**
  - `lib/partida/preview.ts`: `getPartidaPreview` (access + `deletedAt` null; last 5 registros; text 280 chars; hash prefix 8; first IMAGE url; open CRs on the partida or its bloque) and `lastActivityByPartidaIds` (one `registro.groupBy`). `canEdit` = company-wide role or a `projectAssignment` — same as today's `canEditStructure`. No authz change.
  - `GET /api/partidas/[id]/preview`: `requireFreshSession`, 404 when null, `Cache-Control: private, no-store`, 401/403.
  - `lib/partida/aging.ts`: 7 / 14 day marks.
  - `lib/nav/trail.ts`: `onlyPChanged` + `replaceTop`. Push and `reconcileOnPop` treat a `p`-only change as the same screen, so Volver from the Cuaderno still lands on the list with that partida selected.
  - `partida-workspace.tsx`: native `history.pushState`/`replaceState` with `null` (not `history.state` — a `__NA` payload skips Next 15.5's ACTION_RESTORE patch). AbortController fetch; optimistic `run()` then refetch + `router.refresh()`; `openedByPush` + `history.back` vs replace on close.
  - `partida-panel.tsx`: view with no hooks. Hides Editar partida, progress, Concluir, Reabrir when `canEdit` is false. Concluded partidas never show a progress input.
  - `project-file-tree.tsx`: rows are buttons, not links; last activity and Concluida on the row; inline edit forms removed (they live in the panel).
  - `partida-summary.tsx` deleted (nothing imported it).
  - `log-composer.tsx`: `id="composer"`; `#composer` focuses the textarea.
  - `globals.css`: `--brass` / `--brass-bg` next to `--state-*` (day `#8a6c1a`, night `#b08a2e`); aging marks use the token; workspace 1fr 1fr ≥900px, mobile 55dvh sheet; 4px tree-row-band; coarse 44px row/close. Below 900px, an open sheet adds `padding-bottom: calc(55dvh + var(--safe-b))` on the workspace (desktop unchanged) and `scroll-margin-bottom` on rows, filters and Volver; the tapped row is scrolled into the area above the sheet (`prefers-reduced-motion` respected).
  - Dictionaries es+en: `newRegistro`, `openCuaderno`, `editPartida`, `panelOffline` (exact strings), `panelClose`, `aging7`/`aging14`, `noActivity`, `tagsLabel`.
- **Migrations:** none.
- **Rules for future work:**
  - Panel selection must not RSC-fetch: `pushState(null, …)` so Next patches it to ACTION_RESTORE. Passing `history.state` skips the patch.
  - `canEdit` on the panel is `canEditStructure`. Do not invent a narrower resident rule here.
  - Progress 100 only through Concluir. The concluded panel has no progress field.
  - Aging tokens: `--brass` / `--brass-bg`, not a hardcoded `#b08a2e`.
  - After a client-side create, `router.refresh()` can hang on the same react-dom ping (react/react#37805); e2e waits for the `next-action` POST then reloads.
- **How to verify:** `npm test` (708). `npx playwright test e2e/partida-panel.spec.ts` phone 390×844 + desktop 1280×800, es/en, night/day. `npx playwright test e2e/setup/partida-load.spec.ts --project desktop` (300 rows). `canEdit=false` is the unit test in `partida-panel.test.ts` (no e2e account in that state).
- **Known limits:**
  - 300-row desktop load: panel open **57ms** (under 1s). `content-visibility: auto` was not added.
  - Search on the obra overview is still a GET navigation. Same ping hang as other `<Link>` / form GETs. Follow-up: client search, same as the panel (do not change it in this quest).
  - Volver from Cuaderno → workspace with `p=` is covered. Phone "browser back then Volver" can still hang on react/react#37805 (Q3). Planos → Analítica → Volver still flakes on that ping. The notifications → partida Volver spec needs a live reminder notification for "Pruebas automáticas"; it is not a panel regression.
  - Remaining `#b08a2e` on health dots, supervisor avatar, and severity chips was not in this quest's files.
  - E2E leftover partidas named `Q4 concluida …` / `Q4 avance …` stay in bloque Cocina of E2E Obra Demo (append-only).
  - Playwright was run against this quest's production build on `:3002`; `:3000` may still be an older build. Carga's 300 rows are seeded and deleted in the load spec (`assertLocalDatabase`).

## Q4b: Patch bundled react-dom so pings that arrive during render are kept (fix/react-ping-patch, 2026-10-17)

- **What users will notice:** client navigations that used to freeze (Volver after a tab change, a `<Link>` click, `router.refresh` after an action) should complete. Optimistic Resolve on the pending queue stays; it is still the right UX even with the engine fix.
- **What the bug is:** Next 15.5.18 ships react-dom `19.2.0-canary-0bdb9206-20250818`. In `pingSuspendedRoot`, a ping that arrives while `executionContext` has the render bit (`& 2` / `RenderContext`) was dropped: `0 === (executionContext & 2) && prepareFreshStack(root, 0)` short-circuits and never records `workInProgressRootPingedLanes`. React then never retries the suspended tree. Upstream: [react/react#37805](https://github.com/react/react/issues/37805). The same change is in the React bundled with `next@16.5.0-canary.16`.
- **What changed in code:**
  - `web/patches/next+15.5.18.patch` via `patch-package` 8.0.1. `postinstall`: `patch-package`. `next` stays exactly `15.5.18`.
  - In all 10 `react-dom` / `react-dom-experimental` client, profiling, and `unstable_testing` cjs files (production, profiling, development), that `&&` becomes `? prepareFreshStack(root, 0) : (workInProgressRootPingedLanes |= pingedLanes)`. Nothing else in those files changes.
  - `web/tests/react-ping-patch.test.ts`: every one of those files contains the fixed ternary and none contains `&& prepareFreshStack(root, 0)`.
  - `volver.spec.ts`: notifications → partida creates a reminder in "Pruebas automáticas", resolves it, then follows the notification. E2E writes stay in that partida.
- **How to remove it:** when upgrading Next to a version whose bundled React already keeps pings during render, delete `web/patches/next+15.5.18.patch` and the `postinstall` script. The guard test will fail and say so.
- **Migrations:** none.
- **Optimistic UI:** `PendingList` still hides a resolved row with `useOptimistic`. Keep it.
- **How to verify:** `rm -rf node_modules .next && npm ci` (postinstall must print `next@15.5.18 ✔`). `npm test` (709). Production build. Stress against that build:
  - Planos → Analítica → Volver desktop: **before 1/6 hung, after 0/40**.
  - pending-resolve phone (optimistic still on): **before 21/40 then 0/40 with optimistic; after 0/40**.
  - Q1 404 phone: **before 0/20 (after the Q3 route group); after 0/20**.
  - Phone browser-back-then-Volver: **before 2/2 timed out (called a ping hang). After 13/13 timed out for a different reason** — Playwright cannot click Volver because `.workspace .viewport` (the open partida sheet) intercepts the pointer. Not a dropped ping. Desktop of that spec already passed in Q4.
- **Known limits:**
  - Phone: with a partida panel open, Volver is under the sheet. Follow-up, not this patch.
  - Q4 leftover `Q4 concluida …` / `Q4 avance …` rows in Cocina are left in place; new e2e writes go only to "Pruebas automáticas".

## Q5: Planos file names, thumbnails and search (feat/planos-thumbs-search, 2026-10-19)

- **What users will notice:** Planos cards show the real file name and a miniature (4:3, contain). Search filters instantly (`?pq=`). Editors see "Generar miniaturas (N)" when older documents have no miniature. Evidence (`url`, `sha256`) does not change.
- **What changed in code:**
  - `Document.fileName` and `Document.thumbKey` (nullable). `sanitizeFileName` is display-only — never a storage key or Content-Disposition.
  - Browser `generateThumbnail` (`pdfjs-dist@4.10.38` exact, `isEvalSupported: false`, worker via `new URL(..., import.meta.url)`). Images: longest side 480. PDFs: page 1 at 480px wide. webp 0.8, else jpeg 0.82. Failures never block upload.
  - Direct path: PUT file, PUT thumb (IMAGE grant), one `registerDocument`. Fallback: `thumb` File on `createDocument` (image, <2 MB, `storage.put`).
  - `setDocumentThumbnail`: structure access, atomic `updateMany` where `thumbKey` is null. No `revalidatePath` (would remount and abort the backfill loop); the client `router.refresh()`s at the end.
  - `/api/media/[key]` also looks up `Document.thumbKey` with the same project access filter.
  - Planos card grid + client search (fold NFD/diacritics). `?pq=` via `history.replaceState`, debounced 250 ms, skipped when unchanged. NavTrail sees it through Next's patched replaceState; the grid does not call `writeTrail`.
  - `IN_PLACE_PARAMS = ["p", "pq"]` in `lib/nav/trail.ts`. Obra search matches document `title` OR `fileName`. Documentos gallery uses `thumbKey` when present.
- **Migrations:** `20261019233800_document_filename_thumb` — nullable `fileName`/`thumbKey` + `Document_thumbKey_idx`. No new table, no RLS line.
- **Rules for future work:**
  - Do not add `pdfjs-dist` to `transpilePackages`: SWC injects `@swc/helpers` specifiers and the worker/fake-worker path dies ("Failed to resolve module specifier").
  - pdfjs 4.10.38 `page.render` needs the `canvas` element; the pin's types omit it.
  - Thumbnail grants: generated-key regex, `IMAGE` type, `verifyUploadGrant` for this user. Never write `url`/`sha256` from a thumb.
  - In-place trail params live in `IN_PLACE_PARAMS`. Add new ones there, do not special-case `p`.
- **How to verify:** `npm test` (728). `E2E_PROD=1` `e2e/planos-thumbs.spec.ts` phone 390×844 + desktop 1280×800, es/en, night/day (10 passed). **Post-merge on production:** upload a PDF over 5 MB on raphel360.com and confirm its thumbnail appears (direct R2 path; local e2e only covers `direct:false`).
- **Known limits:**
  - NavTrail `writeTrail` from the grid was not added; if a spec proves `?pq=` is dropped on Volver, add `replaceTop` then.
  - E2E leftover Planos uploads (`Planta Eléctrica <stamp>.pdf`, `Q5-detalle-*.png`) stay on E2E Obra Demo. Backfill Prisma rows and their files are deleted in spec cleanup.
  - Direct-path thumbnail PUT is unit-tested (`registerDocument` grant cases); the browser PUT to R2 is the post-merge check above.

## Q6: Notifications in read and unread sections (feat/notifications-sections, 2026-10-20)

- **What users will notice:** Notificaciones is two sections, Sin leer then Leídas, each with its own count, empty state and pager. Unread rows keep the rust bar and bold title; read rows are quieter. Opening a title marks it read without a full page load; Alerts sort to the top of Sin leer (CRITICAL, then IMPORTANT, SUCCESS, then the rest). "Estás al día." when Sin leer is empty.
- **What changed in code:**
  - `lib/notifications/sections.ts`: `getNotificationSections` — independent count/pagination; unread `orderBy` severity desc + `nulls: last`, then `createdAt` desc.
  - `lib/notifications/sections-state.ts`: `moveNotificationToRead` (pure); insert into the visible Leídas window only, cap `pageSize`.
  - `lib/notifications/link.ts`: `isSafeNotificationLink` — `/app`, `/app/…`, `/app?…`; reject `/apple`, whitespace, controls, `//`, `\`, schemes.
  - `lib/notifications/read-overlay.ts`: module-level id set so back/swipe of the cached page still shows the row under Leídas. The overlay is the single source for instant moves (not `useOptimistic`).
  - `notification-title-link.tsx`: `prefetch={false}`; primary unmodified click marks read; middle-click and new-tab do not.
  - `notifications-board.tsx`: renders `applyReadOverlay(data, overlayIds, pageSize)`; title-click fires `markNotificationRead` without await; `.then` `router.refresh()` only if pathname left `/app/notifications`; `.catch` drops the overlay id.
  - `actions/notifications.ts`: `where: { id, userId, readAt: null }` so the first readAt is kept.
  - Pagination params `up` / `rp`; filter submit omits them (page 1). Legacy `page` ignored. Sidebar unread query unchanged.
- **Migrations:** none.
- **Rules for future work:**
  - Do not `orderBy` severity asc: Postgres enum declaration is SUCCESS, IMPORTANT, CRITICAL, so desc + nulls last is the product order. Proved in `tests/notification-sections.test.ts`.
  - Prefetching a notification title must never mark read (`prefetch={false}`, mark only on primary click).
  - Next 15.5.18 discards a pending server-action result when a Link navigation starts (`needsRefresh`). Title-click must not rely on the action's revalidation payload; refresh the destination after the write if you already left `/app/notifications`.
  - Overlay ids live in a client-only module and are the single source for instant unread→Leídas moves. Drop an id once server data shows it read. Do not put the Set in a server file. Do not wrap overlay updates in `useOptimistic` — a transition with no async work reverts on the same render.
  - Safe links: exact `/app` or prefix `/app/` / `/app?`. `/apple` is not safe.
- **How to verify:** `npm test` (743). `E2E_PROD=1 npx playwright test e2e/notifications-sections.spec.ts --workers=1` phone 390×844 + desktop 1280×800: open→goBack (es/en, night/day), Volver after open (es/en), middle-click does not mark read (es/en). Screenshots in `web/e2e/artifacts/notifications-sections/`.
- **Known limits:**
  - E2E uses `reminder.resolved` (admin registro + resolve in "Pruebas automáticas"); the stored title is Spanish in both locales. Spec marks the resident inbox read first so leftover identical titles do not fill page 1.
  - Those registros stay in "Pruebas automáticas" (append-only); their reminders are resolved.
  - Mark-all in the spec is a real `updateMany` on the e2e resident's notifications.

## Q7: Analítica v1 (feat/analitica-v1, 2026-10-20)

- **What users will notice:** Analítica is KPIs, a 12-week activity chart, a partida-status chart, each bloque as its own plate (progress band, Cerrado, last activity with 7/14-day marks, photo coverage, partidas), open alerts, and entries by person. Progress stays one neutral accent; green only on a concluded partida. Charts have "Ver datos" tables.
- **What changed in code:**
  - `lib/analytics/weeks.ts`: Monday keys, `oldestWeekStartUtc` via `zonedWallTimeToUtc`, `calendarDaysOpen` from `Date.UTC` of `zonedDate` parts, `formatWeekLabel` with `timeZone: "UTC"`.
  - `lib/analytics/project.ts`: six aggregations, `Promise.all`, `projectAccessWhere` then `null`. Time filters in raw SQL are `(${iso}::timestamptz AT TIME ZONE 'UTC')`, never a Date. Week keys and `last_at` come back as text (`to_char`).
  - `components/analitica/{weekly-activity,partida-status,entries-by-author}.tsx`: inline SVG, `role="img"`, summary + "Ver datos". WS6 kept in `analitica-tab.tsx`. Bloque plates reuse `.repo-card` / `.plate-index` / `.plate-band` without `is-done`.
  - Project page runs aggregations only when `tab=analitica`. Overdue reminders stay the existing `registro.count`.
- **Migrations:** none.
- **Rules for future work:**
  - `Registro.serverCreatedAt` is `timestamp(3) without time zone` holding UTC. A single `AT TIME ZONE` is wrong. Local `SHOW TimeZone` is `America/New_York`; Supabase is UTC. Always pass `.toISOString()` and cast.
  - Week buckets: `to_char(date_trunc('week', local), 'YYYY-MM-DD')`. Zero-fill with the same keys. Labels from the key via `Date.UTC` + `timeZone: "UTC"` (es "8 mar", en "Mar 8").
  - `last_at`: `to_char(max(...), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, parse in JS. Do not return the timestamp.
  - Days open: calendar dates in `APP_TIME_ZONE`, never instant subtraction.
  - Concluded = `completedAt IS NOT NULL`. Open at `progressPct` 100 is in progress. Deleted partidas excluded. `segmentId` null is Sin bloque, last, only when it has partidas.
  - Author names: `companyId` of the viewer, same as `preview.ts`. Ranking `ORDER BY count(*) DESC, authorId ASC` (the SQL form of `[{ _count: { authorId: "desc" } }, { authorId: "asc" }]`).
  - SVG: omit `height="auto"` (console error). Scale with `viewBox` + `width="100%"`.
  - Do not bring `healthLevel` back onto this tab.
- **How to verify:** `npm test` (763). `E2E_PROD=1 npx playwright test e2e/analitica.spec.ts --workers=1` phone 390×844 + desktop 1280×800, es/en, night/day. Screenshots in `web/e2e/artifacts/analitica/`.
- **Known limits:**
  - Q4 300-partida load on E2E Obra Demo: `getProjectAnalytics` ~9 ms, page include + overdue ~15 ms total locally. No index. Recreated with `carga-load.ts` and removed.
  - E2E is read-only on E2E Obra Demo; it creates no rows.
  - Stacked on #25. Review only the commits after `71f3a27`.

## Q10: Demo hardening (chore/demo-hardening, 2026-10-20)

- **What users will notice:** night rust buttons and steel metadata clear 4.5:1. The new-obra toggle and active badges use chalk type; the rust icon and green border stay the marks. File pickers and the assignment selects have names.
- **What changed in code:**
  - `--steel` #A0AAB1 night / #545E65 day. Night `--accent` #C34E2D. `.panel-create-toggle` and `.state-badge.is-active` use `--ink`. Sidebar count is chalk; the active language is chalk with a rust underline. DESIGN.md matches.
  - Names: cover file `dash.cover`, plano file new `planos.file`, role select `admin.selectRole`, user select `project.chooseUser`.
  - Unused keys removed in both locales: `lifecycle.blockHasOpenPartidas`, `progressRange`, `reopenBlockFirst`; `landing.ctaStart`; `dash.emptyArchived`, `analyticsProgress`, `analyticsPartidas`, `analyticsOpenChanges`, `analyticsOverdue`, `analyticsHealth`, `analyticsRisk`, `analyticsNoRisk`; `project.tabChanges`, `lastUpdate`, `openLog`, `dangerArchiveHint`, `dangerArchivedHint`, `analitica.byPerson`, `bloqueNotEmpty`; `changes.itemPlural`, `impactCost`, `impactTime`; `partida.exportPdf`; `admin.archivedEmpty`.
  - `e2e/journey-resident.spec.ts` (phone), `e2e/journey-manager.spec.ts` (desktop), `e2e/a11y.spec.ts`, `e2e/helpers/watch.ts`. `@axe-core/playwright` 4.13.0.
- **Migrations:** none.
- **Rules for future work:**
  - Click Nuevo registro. Do not goto its href.
  - Offline window may drop only `ERR_INTERNET_DISCONNECTED` and Next's `Failed to fetch RSC payload` lines.
  - After sync, each registro text is once, and the pending-on-this-phone copy is gone.
  - Volver reaches the obra in at most 3 taps and stays under `/app`.
  - E2E alerts are Rechazar, never Integrar (that writes a registro on every partida in the bloque).
  - File inputs are buttons. Their accessible name must not match the submit button. Do not disable axe rules.
  - Do not move `--steel` or night `--accent` back; small text on a slate plane cannot be rust or the green mark.
- **How to verify:** lint, `tsc --noEmit`, `npm test` (763). `E2E_PROD=1 npx playwright test e2e/journey-resident.spec.ts e2e/journey-manager.spec.ts e2e/a11y.spec.ts --workers=1`. Screenshots in `web/e2e/artifacts/journey-resident/` and `journey-manager/`. Moderate axe findings: none. Production checklist is in the PR body.
- **Known limits:**
  - Local upload is the server-action fallback. A PDF over 5 MB on raphel360.com still needs the R2 check.
  - Leftovers in E2E Obra Demo, registros only in "Pruebas automáticas": `Q10 en línea` / `Q10 sin señal` for 1792501009502, 1792501475637, 1792502071846. Planos `Q10-plano-1792501033838.pdf`, `Q10-plano-1792502095853.pdf`. Alerts `Q10 alerta 1792501033838` and `1792502095853`, both REJECTED. `Q10-plano-1792501500675.pdf` was written on disk and not uploaded.
  - `dash.analyticsGreen/Yellow/Red` are only read by `dictionary-labels.test.ts`. No unused component or lib file. Operator scripts left.
  - Stacked on #26. Review only the commits after `eb6d7c8`.

## Q11: Localized errors and instant obra search (fix/i18n-errors-search, 2026-10-20)

- **What users will notice:** errors that the app catches come back in the language of the session, including an old failed informe. Searching an obra updates the results as you type and does not reload the page. Volver from a search leaves the obra, and opening a hit then Volver returns to that search.
- **What changed in code:**
  - `UserError` carries a `serverErrors` key. `toUserMessage` fills that sentence, maps the exact `Unauthorized` / `Forbidden` sentinels to `unauthorized`, and logs anything else before returning `generic`. It never returns an unknown `e.message`.
  - Reachable bare forms return the sentence through `useActionState` (`InlineActionForm`). The throwing action stays for tests and for states the UI already prevents.
  - Informe `errorMessage` stores the key. The four old Spanish sentences (`clave de API invalida`, `servicio esta ocupado`, `no tiene saldo`, `No se pudo generar el informe`) map to `informeBadKey`, `informeBusy`, `informeNoCredit`, `informeFailed`. Anything else is `generic`.
  - Offline sync stores `errorCode` only. A 400 without a known code is `generic` and the raw body is not kept. A row that has only `error` still shows that text.
  - `GET /api/projects/[id]/search` and `ObraSearch`: 250 ms, one in-flight request, nothing under 2 characters, `replaceState` for `q`. The GET form remains. `q` is an in-place trail param on every `/app` path. The route trims `q`, returns empty groups under 2 characters, and searches only the first 200. `Unauthorized` is 401 and `Forbidden` is 403; anything else is logged and returns 404 with an empty body. The box shows its search error for those statuses and does not retry until the query changes.
  - DESIGN.md line 102: night rust `#C34E2D`, day `#C24A2A`.
- **Migrations:** none.
- **Rules for future work:**
  - Do not put a database or library message in a response, a queue row, or `Error.message` that the UI prints. Add a key to both locales.
  - `Unauthorized` and `Forbidden` stay the machine strings `requireFreshSession` throws. Routes still map those two to 401 and 403.
  - On the obra root, `q` feeds only the search box and the results panel. Bloque cards and their counts do not read it, and links into a bloque do not carry `q`.
  - A change of only `q` replaces the trail top. On Notificaciones, a submit that also changes status, obra, type, severity, or dates still pushes.
- **How to verify:** lint, `tsc --noEmit`, `npm test` (782, was 763). `E2E_PROD=1 npx playwright test e2e/obra-search.spec.ts e2e/journey-resident.spec.ts e2e/journey-manager.spec.ts --workers=1`: obra search 8 passed (phone and desktop, es/en, night/day); resident journey passed on phone and manager journey passed on desktop (the other project skips each). Screenshots in `web/e2e/artifacts/q11-search/`.
- **Known limits:**
  - The partida name filter stays on the server. `page.tsx` runs `filterPartidaGroups` and passes only the matches to `ProjectFileTree`. Open solicitudes and `createdAt` are applied before the row is built, so the client row has no `createdAt` and no `hasOpenCambios`. Follow-up: pass the facet-filtered rows and filter the name on the client the way Planos filters `pq`, and leave the facet submit as a navigation.
  - Because `q` is in-place, a name-only filter submit on the bloque list replaces the trail entry. Volver from that list goes to the screen before the list, not the unfiltered list. Facet submits (`tags`, `pmin`, `pmax`, `cambios`, `ffrom`, `fto`) still push.
  - Resolve stays a throw. `SubmitButton` disables the clicked button while that form is pending, so a double tap does not send a second resolve. Integrate and Reject are separate forms; the sibling button stays enabled.
  - Close-block e2e asserts the refusal and writes nothing. Self-archive stays hidden and thrown.
  - Stacked on #27. Review only the commits after `437c761`.

## Q11c: Instant partida name filter (feat/partida-filter-instant, 2026-10-20)

- **What users will notice:** in a bloque, typing a partida name filters the list at once and does not reload the page. A link that already has `?q=` opens filtered. Submitting a facet still reloads, and it keeps the name that is in the box even when the address has not caught up. Volver from a name filter leaves the list for the screen that opened it. An open partida stays open when its row is filtered out.
- **What changed in code:**
  - `partidaNameMatches` and `applyPartidaNameFilter` in `web/src/lib/project/partida-filter.ts`. The rule is trim, then lower case, then `includes`. `filterPartidaGroups` uses that function, so the server and the client share it.
  - The bloque page still applies block, tags, progress, open solicitudes, and dates. It does not apply the name. Those rows go to `ProjectFileTree`.
  - The tree filters during render from the address, so the first HTML is already filtered. Typing updates the list immediately. `replaceState` writes `q` after 250 ms and skips when it is unchanged. The folder percent is `projectProgress` of the visible rows. The total, `hasFilters` (true when `q` is non-empty), the empty state, and empty bloque groups match the old server result. The name field is controlled, so a facet submit sends the text in the box.
  - The open panel is still `p`. Filtering the list does not clear it.
- **Migrations:** none.
- **Rules for future work:**
  - Do not fold accents in this filter. A later quest can, and the obra search half of that needs Postgres `unaccent`, which is a migration.
  - Facet submits stay navigations. The name field on that form is the current text, not a hidden copy of the last address.
  - `q` stays an in-place trail param. A name-only change still replaces the trail top.
- **How to verify:** lint, `tsc --noEmit`, `npm test` (784, was 782). Filtering the Q4 load of 300 partidas took 0.118 ms; the script and the Carga rows were removed. `E2E_PROD=1 npx playwright test e2e/partida-filter.spec.ts --workers=1`: 4 passed (phone and desktop, es and en).
- **Known limits:**
  - Matching is accent-sensitive. "mamposteria" does not find "Mampostería", here and in the obra search. Field users on phones often skip accents. Candidate for a later quest. The obra search side would need Postgres `unaccent`, which means a migration.
  - Because `q` is in-place, Volver from a name-only filter leaves the bloque list for the screen that opened it, not the unfiltered list. Facet submits still push, and they keep `q`.
  - Stacked on #28. Review only the commits after `542c9d6`.

## Q11b: Node 22 (chore/node-22, 2026-10-20)

- **What users will notice:** nothing. The app runs on Node 22 instead of Node 20.
- **What changed in code:**
  - `NODE_VERSION` is `"22"` in `netlify.toml`. GitHub Actions `node-version` is `22`. `web/package.json` `engines` is `>=22 <23`. `web/.nvmrc` is `22`. `@types/node` is pinned at `22.20.5`. `web/README.md` asks for Node.js 22.
  - No other dependency moved. `pdfjs-dist` stays `4.10.38`. `pdfjs-dist` 5.x can be evaluated later now that Node 22 is the floor.
  - Lockfile native surface on this install: `bcryptjs` (pure JavaScript, not native `bcrypt`), no `canvas`, `sharp` `0.34.5` as an optional dependency of Next (its engines allow Node 22), `@prisma/engines` `6.19.3`. `npm ci` on Node 22.23.3 still applies `patches/next+15.5.18.patch`.
- **Migrations:** none.
- **Rules for future work:**
  - Do not add `AWS_LAMBDA_JS_RUNTIME` to `netlify.toml`. Netlify ignores that variable in the config file. Functions follow the build Node version unless that variable is set in the Netlify UI, CLI, or API.
  - Stay on Node 22 until a later quest. Do not bump `pdfjs-dist` in a drive-by.
  - `web/.nvmrc` is the one Node version source. CI reads it (`node-version-file`). `netlify.toml` repeats it only because the Netlify UI still holds a stale `NODE_VERSION=20` and the file overrides the UI; `tests/node-version.test.ts` fails if they differ. Delete the UI variable (production and deploy-preview), then the `netlify.toml` line can go. `engines` is a floor (`>=22`), so Netlify's Node 24 fallback is not out of range.
- **How to verify:** on Node v22.23.3: lint, `tsc --noEmit`, `npm test` (784), `npm run build`. `E2E_PROD=1 npx playwright test e2e/obra-search.spec.ts e2e/journey-resident.spec.ts e2e/journey-manager.spec.ts --workers=1`: 10 passed, 2 skipped (resident is the phone project, manager is the desktop project).
- **Known limits:**
  - If the Netlify site already has `AWS_LAMBDA_JS_RUNTIME` set to `nodejs20.x`, that override keeps functions on Node 20 after this change. Remove it or set `nodejs22.x`, then redeploy. It is not in the repo.
  - `nodejs22.x` on Lambda is scheduled to deprecate on 30 April 2027. Netlify falls back to Node 24 if the build Node is not a valid Lambda runtime within two months of deprecation.
  - Stacked on #29. Review only the commits after `2e3afef`.

## Q11d: Accent-insensitive search (feat/accent-insensitive-search, 2026-10-20)

- **What users will notice:** a query without accents finds the accented name. "mamposteria" finds "Mampostería" in a bloque, "demolicion" finds "Demolición de revestimientos" in the bloque list and in the obra search, "electrica" finds "Planta Eléctrica" in Planos, and "cimentacion" finds a notification whose text says "cimentación". The dashboard search does the same. Matching stays a case-insensitive "contains".
- **What changed in code:**
  - `foldForSearch` in `web/src/lib/text/fold.ts`: NFD, strip combining marks, lower case. The bloque name filter, Planos, and the dashboard fold both sides with it.
  - Obra search no longer uses Prisma `contains`. It asks Postgres for the matching ids with `translate(lower(column), …)` and `LIKE`, then loads those rows. Same access check, same ten-per-group limit, same order.
  - `buildNotificationWhere` no longer matches `q`. Its only app caller is `getNotificationSections`, which resolves `q` through the same fold, scoped to `userId`, and then applies the other filters. Counts and pages stay separate. The "Bloque Norte" / "cimentación" assertions go through `getNotificationSections`, plus "cimentacion".
- **Migrations:** none. No extension, no column, no index.
- **Rules for future work:**
  - New search boxes use `foldForSearch` on the client and `foldedLike` on the server. Do not add a second `contains` path for notification text.
  - Escape `\`, `%`, and `_` after folding, then bind the pattern. The SQL adds the wildcards.
  - Do not add `unaccent` or an index for this fold unless a later measurement is over 100 ms.
- **How to verify:** lint, `tsc --noEmit`, `npm test` (789, was 784). On the local database (`datctype` `en_US.UTF-8`; `SHOW lc_ctype` is not a parameter on this PostgreSQL 16.15): obra search over the 300-partida Carga set was 1.9 ms with `contains` and 11.2 ms with `searchProject`. One user with 5,000 notifications, 2,000 matching `pano`: the old `contains` page was 2.7 ms and `getNotificationSections` for unread page 1 and read page 1 was 29.7 ms, with 2,000 ids, 1,000 unread and 1,000 read. Those rows and the Carga partidas were deleted in the same script, and the script was removed. `E2E_PROD=1 npx playwright test e2e/accent-search.spec.ts --workers=1`: 4 passed (phone and desktop, es and en). The planos step found an existing "Planta Eléctrica" card.
- **Known limits:**
  - JavaScript strips every combining mark. The SQL `translate` covers only ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇ and the same letters in lower case. The parity fixture is that set. A character outside it can match in the browser and miss in Postgres, or the reverse.
  - Stacked on #30. Review only the commits after `54fb00f`.

## Q7b: Progress history and pace (feat/progress-history, 2026-12-14)

- **What users will notice:** Saving a percent writes a sealed entry. The stored sentence stays Spanish. English renders "Progress updated: 14% → 60%" only when the text matches that pattern exactly; a near miss stays as stored. The partida chart shows the steps, the pace, and the last change. A span under 7 days reads per day ("Ritmo: +23 pts/día"); from 7 days it reads per week. Analítica draws a line on each bloque and on the obra from the first sealed change, and lists the fastest, the slowest, and partidas with no change in 14 days.
- **What changed in code:**
  - `commitPartidaProgress` locks the partida, writes nothing when the percent is unchanged, and appends the Spanish sentence in the same transaction as the guarded update. Concluir and Reabrir still write audits, not registros.
  - Pace uses the real elapsed span. The unit is day under 7 days and week from exactly 7 days. Ranking sorts the unrounded points per day, puts a partida in fastest first, and leaves the rest for slowest.
  - Bloque and obra days start at the obra's first sealed change, omit earlier days, and average every non-deleted partida. Before a partida's first entry the value is that entry's from-number. A partida with no entry keeps its current percent. A concluded partida is 100 from `completedAt` until a reopen.
  - The chart is HTML labels plus one SVG path, in `details.analitica-data`, not `section.analitica-chart-card`.
- **Migrations:** none.
- **Rules for future work:**
  - Do not translate the stored sentence. Localize only `/^Avance actualizado: (\d{1,3})% → (\d{1,3})%$/` when category is null and progressPct is set. A number above 100 stays stored.
  - Do not edit the ledger files for this. The append writes the same percent again and caps an open partida at 99.
  - A registro progressPct of 100 is not Concluir. 100 comes from the conclude audit, or from `completedAt` when no audit covers it.
- **How to verify:** lint, `tsc --noEmit`, `npm test` (1379), `npm run build`. A 300-partida pace query on localhost took 45 ms and the rows were deleted. `E2E_PROD=1 npx playwright test e2e/progress-history.spec.ts --workers=1`: 2 passed (phone and desktop, es and en, night and day). Screenshots in `web/e2e/artifacts/q7b/`. "Pruebas automáticas" was left at 12%.
- **Known limits:**
  - PDF and obra search still print the stored Spanish sentence.
  - A single day of history draws the line and says there is no pace yet, because the daily series needs two days. The partida's own pace still appears under Ritmo when two entries exist.
  - `authorId` is not a foreign key. The rollback test throws after the real append, inside the same transaction.

## E2E in CI (ci/e2e-in-ci, 2026-11-20)

- **What users will notice:** nothing. No app code changed.
- **What changed in code:**
  - `.github/workflows/ci.yml`: new `e2e` job, a matrix of `phone` and `desktop`. Each half has its own Postgres 16 service and runs `npm ci`, `migrate deploy`, seeds the admin and resident with `scripts/create-admin.ts` (same company), builds, starts `npm start` once, runs the `@setup` demo fixture, then `playwright test --project <half> --workers=1`. Report, traces and the server log are uploaded on failure. A new push to a PR cancels that PR's older run.
  - `e2e/setup/dev-fixture.spec.ts` also creates "Pruebas automáticas" in bloque Sala and uploads one "Planta Eléctrica" plano. On an empty database, `a11y` needed that partida before any spec had created it, and `accent-search` / `journey-resident` waited for the Planos search box, which is hidden while an obra has no documents.
  - `e2e/helpers/pdf.ts`: `writeTinyPdf`, shared by the fixture, `accent-search` and `planos-thumbs`.
- **Migrations:** none.
- **Rules for future work:**
  - A spec must pass on a database that holds only the fixture. Anything it needs before its first step goes in `dev-fixture.spec.ts`, not in another spec.
  - CI has no secrets: no `S3_BUCKET` (uploads go to local disk), no `RESEND_API_KEY` (email is logged), no `ANTHROPIC_API_KEY`. A spec that needs one of them does not belong in this job.
  - The `E2E_*` passwords in `ci.yml` are throwaway values for a database that lives only for that job. Never point that job at a shared database.
  - Keep `--workers=1` per half until specs stop sharing the inbox (mark-all-read) and the login lockout key.
- **How to verify:** the two `e2e · phone` / `e2e · desktop` checks on the PR. Before this change, a fresh-database run (one worker, 1 retry) gave 170 passed, 5 failed (all phone, all missing fixture data), 0 flaky, 26.5 min. After it, a local stand-in for the matrix (one build, each half on its own fresh Postgres, seeded as `ci.yml` seeds it, `CI=1`) gave phone 87 passed / 3 skipped and desktop 88 passed / 2 skipped, 0 failed, 0 flaky, 4.9 min per half.
- **Known limits:**
  - Not a required check yet. Watch it for one to two weeks of PRs for flakes before making it required.
  - CI covers only `direct:false` uploads (no R2). The production R2 check from Q5 still stands.

## Q12: Supervisiones (feat/supervisiones, 2026-12-14)

- **What users will notice:** A Supervisiones tab sits after Partidas. During a walkthrough the supervisor adds observations with photos, a bloque (or Sin bloque), and a priority that shows its color and its name: Leve, Media, Crítica. The draft stays on the phone. Saving seals one dated folio. Anyone on the obra can open it. Opening marks it read, and the detail says who read it. Replies are capped. The PDF downloads. There is no company seal on it.
- **What changed in code:**
  - The grant returns, per photo, a presigned storage URL or a one-photo app URL. The phone PUTs the blob to that URL. Confirm, in batches of 20, checks magic bytes, size, dimensions, and the real sha256, and checks the PDF sibling is a JPEG, at most 320 px on the long edge, at most 16 KB, and within 2% of the photo's aspect. The phone lowers the sibling's quality, then its dimensions, until it fits. Sync only checks that every referenced row is verified. It does not read the photo files.
  - The seal includes each photo's sha256 and pdfSha256, plus a copy of the signature. The copy is written before the transaction and deleted if the transaction fails.
  - IndexedDB `raphl-offline` moves to version 2, adds the supervisiones store, and keeps every queued registro.
  - At most 3 open unsynced supervisions per user, and at most 1,000 staged photos per user per 24 hours.
  - `/api/media` serves a supervision's view photo to anyone who can open the obra. The PDF sibling is not served there.
  - CI seeds `E2E_SUPERVISOR_*` in the same company as the admin and the resident.
- **Migrations:** `web/prisma/migrations/20261214120000_supervisiones/migration.sql`. Six tables, RLS enabled, no policies. `pdfSha256` on `SupervisionPhoto`. `sha256`, `pdfSha256`, `bytes`, `width`, `height`, and `verifiedAt` on `SupervisionPhotoStaging`.
- **Rules for future work:**
  - Archived obras follow registros. ADMIN and MANAGER can start a supervision on an archived obra. SUPERVISOR and SUPERADMIN can start one only on an obra they are assigned to, and archiving already hides that obra from them. Do not add a second archived-obra check.
  - Do not send these uploads through `/api/uploads/presign`. Do not read photo files in the final sync.
  - `INCLUDE_COMPANY_SEAL` in `web/src/lib/supervision/pdf.ts` stays false until Victor decides. Informes still require a seal.
  - Do not rename `raphl-offline`. Do not edit the registro ledger files for this.
  - The supervisor e2e account is seeded, not created by the spec. Credentials stay in gitignored `web/.env.e2e.local` locally and in the CI job env.
- **How to verify:** `tsc --noEmit`. `vitest` on `tests/supervision.test.ts`, `tests/offline-queue.test.ts`, `tests/project-tabs.test.ts`, and `tests/media-route-auth.test.ts`: 51 passed. Confirm of 20 local photos: 23 ms. Sync of a 200-observation, 300-photo supervision: 77 ms. That PDF was 3,726,433 bytes in 27 ms. A 4032×3024 JPEG added through the file input stored a 1600×1200 view (12,011 bytes) and a 1,210-byte sibling, on phone and on desktop. Playwright, `--workers=1`: `e2e/project-tabs.spec.ts` 16 passed on phone and desktop under `E2E_PROD=1`. `e2e/supervisiones.spec.ts` 2 passed on the production server, phone and desktop, es and en, night and day. Screenshots in `web/e2e/artifacts/q12/`.
- **Known limits:**
  - The R2 presign path is covered with a fake driver. The real bucket is a post-merge check on raphel360.com, the same kind of check as Planos.
  - The sibling cap is 16 KB so 300 photos plus maximum-length descriptions stay under 5.5 MB. Netlify's buffered response is 6 MB (docs.netlify.com/build/functions/configuration/, 2026-09-17).
  - The run leaves sealed supervisions on E2E Obra Demo. Q7b left "Pruebas automáticas" in Sala at 12%.

## Q8: Budget import (feat/budget-import, 2026-12-15)

- **What users will notice:** On an obra, Importar presupuesto takes an Excel or CSV file. The app proposes bloques and partidas. A person reviews them, edits names, and confirms before anything is created. The file stays as evidence. Each partida can show a Presupuesto block: code, the original description, unit, quantity, and a link back to the sheet and row. No prices are stored. An administrator can undo the import until an imported partida has registros, signatures, a linked request, or the bloque has a supervision observation.
- **What changed in code:**
  - Parsing runs in the browser, and only the import page loads SheetJS 0.20.3 (the official tarball, not the npm 0.18 package). A code that is not a single letter, plus a unit or a numeric quantity, is an item. An integer code with an empty unit and an empty quantity stays a chapter. On a sheet with no codes, a description plus a unit plus a numeric quantity is an item. On a sheet that already has coded items, those code-less rows stay sub-lines, unchecked and still checkable. A header the synonyms miss leaves the sheet unchecked until the person picks the header row and the columns. The decimal mark is one choice for the whole file. A formula with no cached value stores no quantity and a warning. A row with a broken code and a description stays visible. Continuation lines append to the original description only. A sheet named like a summary, or one whose rows are mostly totals, starts unchecked.
  - Upload uses a budget-only presign route. Registros still cannot upload a spreadsheet. The evidence file is served as a download.
- **Migrations:** `web/prisma/migrations/20261215120000_budget_import/migration.sql`. `PRESUPUESTO` on `DocumentKind`, `SPREADSHEET` on `AttachmentType`, `BudgetImport` with RLS and no policies, and the budget columns on `Partida`. No price columns.
- **Rules for future work:**
  - Do not add spreadsheet MIME types to the registro allowlist.
  - Do not store a price. The cap is 1,000 lines, 10 MB, names of 200 characters, and original descriptions of 2,000.
  - Undo never deletes the evidence file or the `BudgetImport` row.
  - The real budget files stay in gitignored `web/e2e/fixtures/budgets/`. Do not commit them or quote them.
- **How to verify:** `npm run lint` (0 errors, 3 pre-existing warnings). `tsc --noEmit` clean. `npm test`: 186 files, 1422 tests. `npm run build` succeeded. Playwright `E2E_PROD=1 --workers=1`: `e2e/budget-import.spec.ts` 2 passed, phone and desktop, each looping es, en, night, and day. `e2e/partida-panel.spec.ts` and `e2e/partida-detail.spec.ts` passed on both projects. `e2e/project-header.spec.ts` reached the unstaffed obra and stopped: this local database has no E2E Obra Equipo.
- **Local check (not committed):** file 1, 8 bloques from checked sheets, 202 items start checked, 45 chapters, 87 totals. The summary sheet stays unchecked (2 items, 2 totals). File 2, 10 bloques including 3 level breaks, 370 items start checked, 80 chapters, 83 totals. Its summary sheet stays unchecked (7 items). File 3, 1 bloque, 145 items, 14 chapters, 1 total. The analysis sheet and the three sheets with no header stay unchecked. None of the three files asked for a decimal mark, because the quantities are numeric cells.
- **Known limits:**
  - File 1, the proposal sheet starts checked. A person unchecks it.
  - A line marked optional and not included in the total stays visible and starts unchecked. On a sheet that mixes formula codes with typed numbers, a typed code whose chapter number is below the highest already seen starts unchecked, and the next line that continues upward starts checked. A sheet where every code is typed is left alone. The review says why. An integer with no description is a heading.
  - File 1, one sheet still lists 90 items. 89 start checked. An asterisk note does not open a bloque.
  - File 2 still lists the survey gaps as items. The optional lines and the pasted trailing pair start unchecked. Rows whose code is an Excel error stay visible and unchecked. Rows with a broken quantity stay items with no quantity. One sheet keeps two different lines that share a code, so its count stays one above the survey.
  - File 3's chapter count matches the survey's 14. Duplicate codes are kept, with a warning.
  - Lettered sub-lines start unchecked.
  - The R2 upload path is the same presign shape as Planos. This run used local disk.

