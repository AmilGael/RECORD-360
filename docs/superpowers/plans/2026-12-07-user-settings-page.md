# User Settings Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every user a `/app/settings` page for their own profile, firma, preferences, password and notification muting, give ADMIN the company seal there and a way to change a member's email, and fix the dead end where supervisors and residents cannot add the firma that AI informes require.

**Architecture:** New self-service server actions in `web/src/app/actions/profile.ts`, `account.ts` and `notification-prefs.ts`, each scoped to the signed-in user via `requireFreshSession()`. One server page `web/src/app/app/settings/page.tsx` renders stacked section cards with anchors (`#perfil`, `#firma`, `#preferencias`, `#notificaciones`, `#seguridad`, `#empresa`). Two additive migrations: informe signer snapshot columns, and `User.mutedEventKeys`.

**Tech Stack:** Next.js App Router (server actions, `useActionState`), Prisma + Postgres, next-auth (JWT), bcryptjs, Vitest (DB-backed), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-user-settings-tab-map.md` (sections 1–5 are the research; section 7 holds the owner decisions, which win wherever they differ from the proposal).

## Global Constraints

- Every user-facing string goes in both the `es` and `en` blocks of `web/src/i18n/dictionaries.ts`.
- No emoji anywhere in the UI. Monochrome SVG line icons from `web/src/components/icons.tsx` (24×24, `strokeWidth={1.6}`, `currentColor`) or text only.
- `/app` styling: `.raphel-app` tokens in `web/src/app/app/raphel-app.css` (warm palette, `.card`, `--radius`, `page-narrow`, `.seal-preview-plate`, `FileField`, `SubmitButton`).
- Firma and seal uploads: PNG only, max 8 MB, via `uploadBrandedImage(file, storage, { pngOnly: true })`. Photo: JPG/PNG/WebP, max 8 MB.
- Password policy: `validatePassword()` from `web/src/lib/auth/password-policy.ts` (min 12), hashed with `bcrypt.hash(pw, 10)`.
- Every action writes an audit row with `writeAudit(tx, …)` inside the same transaction as the change.
- Migrations are hand-written SQL in `web/prisma/migrations/<timestamp>_<name>/migration.sql` (`prisma migrate dev` is broken in this repo); apply locally with `npx prisma migrate deploy`, then `npx prisma generate`. No new tables in this plan, so no new RLS lines; altered tables keep their RLS.
- Owner decisions (spec §7): users edit their own name; all roles upload their own PNG firma (no draw pad); seal lives in Settings → Empresa (ADMIN only) with a link left in `/app/admin`; notification muting is in-app only and never covers CRITICAL severity or `user.archived`; email changes are ADMIN only; language and theme stay cookie-only.
- Run Vitest from `web/`: `npx vitest run <file>`. Type-check: `npx tsc --noEmit -p .`.

## Review Focus

- A user renames themselves or replaces their firma after an informe was generated: re-downloading that informe must still show the old name and old firma (owner decision 1). Pinned in Task 2.
- A user submits the settings profile form with an empty or whitespace-only name: rejected with a clear message, name unchanged. Pinned in Task 1.
- A muted user is the explicit recipient of an event (e.g. `request.resolved` sent to the request author): muting still applies, because the user chose it; but a CRITICAL-severity event always arrives. Pinned in Task 6.
- ADMIN changes a member's email to one another account already uses (any case): rejected with the existing `emailTaken` message. Pinned in Task 7.
- A form posts another user's id to a self-service action: ignored; the action only ever touches the signed-in user. Pinned in Task 1.

---

### Task 1: Self-service profile and firma action

**Files:**
- Modify: `web/src/app/actions/profile.ts`
- Modify: `web/src/i18n/dictionaries.ts` (`serverErrors.nameRequired`, `serverErrors.nameTooLong`, es + en)
- Test: `web/tests/own-profile.test.ts`

**Interfaces:**
- Produces: `updateOwnProfile(formData: FormData): Promise<void>` and `updateOwnProfileForm(_prev: FormError | null, formData: FormData): Promise<FormError | null>`. Form fields: `name` (optional), `phone` (optional), `photo` (File, optional), `signature` (File, optional). Any `userId` field is ignored.

- [ ] **Step 1: Write the failing tests** in `web/tests/own-profile.test.ts`, copying the setup of `web/tests/profile-actions.test.ts` (auth, cache and storage mocks; one company with ADMIN, SUPERVISOR, RESIDENT).

```ts
it("RESIDENT sets their own name, phone and firma", async () => {
  authMock.mockResolvedValue({ user: { id: residentId, companyId, role: "RESIDENT" } });
  await updateOwnProfile(fd({ name: "  Rosa Pérez ", phone: "809-555-0199", signature: png("firma.png") }));
  const u = await prisma.user.findUniqueOrThrow({ where: { id: residentId } });
  expect(u.name).toBe("Rosa Pérez");
  expect(u.phone).toBe("809-555-0199");
  expect(u.signatureKey).toBeTruthy();
  const audits = await prisma.auditLog.findMany({ where: { targetId: residentId }, select: { action: true } });
  expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["user.profile_update", "signature.added"]));
});
it("logs signature.replaced the second time", async () => { /* same user, upload again, expect a "signature.replaced" audit row */ });
it("ignores a userId in the form and only edits the caller", async () => {
  authMock.mockResolvedValue({ user: { id: supervisorId, companyId, role: "SUPERVISOR" } });
  await updateOwnProfile(fd({ userId: adminId, phone: "111" }));
  expect((await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).phone).not.toBe("111");
  expect((await prisma.user.findUniqueOrThrow({ where: { id: supervisorId } })).phone).toBe("111");
});
it("rejects a blank name and keeps the old one", async () => {
  expect(await rejectedText(updateOwnProfile(fd({ name: "   " })))).toBeTruthy();
  expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).name).toBe("Rosa Pérez");
});
it("rejects a name over 80 characters", async () => { /* "x".repeat(81) → rejected */ });
it("rejects a non-PNG firma", async () => { /* jpg() as signature → rejectedText matches /PNG/i */ });
```

- [ ] **Step 2: Run them to see them fail.** `npx vitest run tests/own-profile.test.ts` → FAIL, `updateOwnProfile` is not exported.

- [ ] **Step 3: Implement `updateOwnProfile` and `updateOwnProfileForm` in `profile.ts`.** The target is always `actor.id`. Name: trim; empty → `UserError("nameRequired")`; over 80 → `UserError("nameTooLong")`. Phone, photo and firma follow `updateUserProfile` exactly; move its shared body (phone/photo/firma parsing, the added/replaced decision, the transaction with both audit rows) into one private helper used by both actions, adding `name` to the data. Audit summary uses the new name. `revalidatePath("/app/settings")` and `revalidatePath("/app", "layout")` (the sidebar shows the name). Add the two error keys to both dictionary blocks: es "Escribe tu nombre." / "El nombre no puede pasar de 80 caracteres.", en "Enter your name." / "The name can't be longer than 80 characters."

- [ ] **Step 4: Run the tests.** `npx vitest run tests/own-profile.test.ts tests/profile-actions.test.ts` → all PASS.

- [ ] **Step 5: Commit.** `git commit -m "Let every user edit their own name, phone, photo and firma"`

---

### Task 2: Informes keep the signer's name and firma from when they were made

**Files:**
- Create: `web/prisma/migrations/20261207120000_informe_signer_snapshot/migration.sql`
- Modify: `web/prisma/schema.prisma` (`model Informe`)
- Create: `web/src/lib/informes/signer.ts`
- Modify: `web/src/app/actions/informes.ts` (requester select near line 69 and `dataToCreate`)
- Modify: `web/src/app/api/informes/[id]/pdf/route.ts:39-49,69,73`
- Test: `web/tests/informe-signer.test.ts`, `web/tests/informes-action.test.ts`

**Interfaces:**
- Produces: `Informe.requesterName String?` and `Informe.requesterSignatureKey String?`; `informeSigner(informe: { requesterName: string | null; requesterSignatureKey: string | null }, current: { name: string; signatureKey: string | null } | null): { name: string | null; signatureKey: string | null }` in `signer.ts`.

- [ ] **Step 1: Write the failing tests.**

```ts
// web/tests/informe-signer.test.ts
expect(informeSigner({ requesterName: "Ana Vieja", requesterSignatureKey: "old.png" }, { name: "Ana Nueva", signatureKey: "new.png" }))
  .toEqual({ name: "Ana Vieja", signatureKey: "old.png" });
// rows made before this change have no snapshot: fall back to the current user
expect(informeSigner({ requesterName: null, requesterSignatureKey: null }, { name: "Ana", signatureKey: "k.png" }))
  .toEqual({ name: "Ana", signatureKey: "k.png" });
expect(informeSigner({ requesterName: null, requesterSignatureKey: null }, null)).toEqual({ name: null, signatureKey: null });
```

In `web/tests/informes-action.test.ts`, extend the existing READY-informe test: after `createInforme` succeeds, the stored row has `requesterName` equal to the manager's name and `requesterSignatureKey` equal to their `signatureKey`.

- [ ] **Step 2: Run them to see them fail.** `npx vitest run tests/informe-signer.test.ts tests/informes-action.test.ts` → FAIL (module missing; fields undefined).

- [ ] **Step 3: Migration and schema.** `ALTER TABLE "Informe" ADD COLUMN "requesterName" TEXT, ADD COLUMN "requesterSignatureKey" TEXT;` Mirror both as optional fields on `model Informe`. Run `npx prisma migrate deploy && npx prisma generate`.

- [ ] **Step 4: Implement.** `informeSigner` prefers each snapshot field and falls back to `current` per field. In `createInforme`, widen the requester select to `{ name: true, signatureKey: true }` and add `requesterName` and `requesterSignatureKey` to `dataToCreate` (so retries, which reuse it, snapshot the values at retry time). In the PDF route, pass the informe and the looked-up requester through `informeSigner` and use its `name` for `generatedBy`/`requesterName` (still falling back to `t.common.unknownName`) and its `signatureKey` for `keyToBuffer`.

- [ ] **Step 5: Run the tests.** `npx vitest run tests/informe-signer.test.ts tests/informes-action.test.ts tests/informe-pdf-route.test.ts` → all PASS.

- [ ] **Step 6: Commit.** `git commit -m "Keep the signer's name and firma on each informe as it was when made"`

---

### Task 3: Settings page with Perfil, Firma and Preferencias, and the way in

**Files:**
- Create: `web/src/app/app/settings/page.tsx`, `web/src/app/app/settings/loading.tsx`
- Create: `web/src/components/settings/own-profile-form.tsx`
- Modify: `web/src/components/member-profile-form.tsx` (export `FilePreviewField` and `validateFile` for reuse; no behavior change)
- Modify: `web/src/components/icons.tsx` (add `Settings` gear icon)
- Modify: `web/src/components/app-sidebar.tsx` (Settings link in the main nav for all roles; `.rail-user` becomes a link to `/app/settings`)
- Modify: `web/src/app/app/layout.tsx` (`labels.nav.settings`; `nav-settings` command item)
- Modify: `web/src/components/ui/command-palette.tsx` (`"settings"` icon)
- Modify: `web/src/components/informes-tab.tsx:266` (missing-firma link → `/app/settings#firma`)
- Modify: `web/src/i18n/dictionaries.ts` (`nav.settings`, `settings.*`, `informes.missingFirma`, rename `informes.goToEquipo` → `informes.goToSettings`)
- Test: `web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `updateOwnProfileForm` (Task 1).
- Produces: route `/app/settings` with section anchors `perfil`, `firma`, `preferencias` (later tasks add `notificaciones`, `seguridad`, `empresa`); the page loads the user with `select: { name, email, phone, photoKey, signatureKey, role }` and the company name. Later tasks widen that select and add their section component to this page.

- [ ] **Step 1: Write the failing e2e test** `web/e2e/settings.spec.ts`, using the throwaway RESIDENT account from `.env.e2e.local` (see the project's local e2e setup):

```ts
test("a resident adds their firma from Settings", async ({ page }) => {
  await loginAs(page, "resident");
  await page.getByRole("link", { name: /Ajustes/ }).first().click();
  await expect(page).toHaveURL(/\/app\/settings/);
  await page.locator("#firma input[type=file]").setInputFiles("e2e/fixtures/firma.png");
  await page.locator("#firma").getByRole("button", { name: /Guardar/ }).click();
  await expect(page.locator("#firma")).toContainText("Firma registrada");
});
test("the missing-firma message in Informes links to Settings", async ({ page }) => {
  // resident without firma → generate → link href is /app/settings#firma
});
```

Add a small transparent `e2e/fixtures/firma.png` if none exists.

- [ ] **Step 2: Run it to see it fail.** `npx playwright test e2e/settings.spec.ts` → FAIL (no Ajustes link).

- [ ] **Step 3: Build the page.** Server component, `page-narrow`, heading "Ajustes" / "Settings". Sections as `.card` with `id` anchors:
  - **Perfil:** `OwnProfileForm` with name (required, max 80), phone, photo (`FilePreviewField`, kind photo), and a read-only row: email, role (`roleLabel`), company name.
  - **Firma:** status text "Firma registrada" / "Sin firma" (en "Signature on file" / "No signature"), `.seal-preview-plate` with the current firma, PNG upload (`FilePreviewField`, kind signature), and one line explaining it signs AI informe PDFs and is separate from the password used to sign partidas. Its own form posting only `signature` to `updateOwnProfileForm`.
  - **Preferencias:** the existing `ThemeSwitcher` and `LanguageSwitcher`, as in the sidebar footer.
  Toast "Cambios guardados" on success, error text from the action on failure, same pattern as `MemberProfileForm`.
- [ ] **Step 4: Ways in.** Sidebar: a `sidebar-link` to `/app/settings` with the `Settings` icon, visible to every role in both rail states (same markup as the Notifications link), and wrap `.rail-user` in a `Link` to the same route. Command palette: `{ id: "nav-settings", label: t.nav.settings, href: "/app/settings", icon: "settings" }` for all roles. Informes: link to `/app/settings#firma` with copy es "Registra tu firma en Ajustes para poder firmar informes." / "Ir a Ajustes", en "Add your signature in Settings to be able to sign reports." / "Go to Settings".

- [ ] **Step 5: Verify.** `npx tsc --noEmit -p .` → no errors; `npx vitest run` → all PASS (dictionary parity tests included); `npx playwright test e2e/settings.spec.ts` → PASS.

- [ ] **Step 6: Commit.** `git commit -m "Add the Settings page with profile, firma and preferences"`

---

### Task 4: Company seal moves to Settings → Empresa

**Files:**
- Create: `web/src/components/settings/company-seal-card.tsx`
- Modify: `web/src/app/app/settings/page.tsx` (render the card for ADMIN only, anchor `empresa`)
- Modify: `web/src/app/app/admin/page.tsx:297-327` (replace the seal card with a one-line link to `/app/settings#empresa`)
- Modify: `web/src/app/actions/profile.ts` (`updateCompanySeal` also revalidates `/app/settings`)
- Modify: `web/src/components/informes-tab.tsx` (missing-seal notice: ADMIN gets a link to `/app/settings#empresa`; others keep "ask an administrator")
- Modify: `web/src/i18n/dictionaries.ts` (`settings.company*`, `admin.sealMoved`)
- Test: `web/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: existing `updateCompanySealForm`; the page's `isAdmin` flag (`role === "ADMIN"`).

- [ ] **Step 1: Write the failing e2e tests.** ADMIN sees `#empresa` with the seal upload and the admin page shows a link to it instead of the upload; MANAGER and RESIDENT see no `#empresa` section.
- [ ] **Step 2: Run them to see them fail.** `npx playwright test e2e/settings.spec.ts -g empresa` → FAIL.
- [ ] **Step 3: Move the card.** Lift the markup at `admin/page.tsx:297-327` unchanged into `CompanySealCard({ sealKey, labels })`; render it in Settings for ADMIN only. In admin, leave es "El sello de la compañía ahora está en Ajustes." with a link "Abrir Ajustes" (en "The company seal is now in Settings." / "Open Settings").
- [ ] **Step 4: Verify.** `npx tsc --noEmit -p .`, `npx vitest run tests/profile-actions.test.ts`, `npx playwright test e2e/settings.spec.ts` → all PASS.
- [ ] **Step 5: Commit.** `git commit -m "Move the company seal to Settings, admin only"`

---

### Task 5: Change password while signed in

**Files:**
- Create: `web/src/app/actions/account.ts`
- Create: `web/src/components/settings/change-password-form.tsx`
- Modify: `web/src/app/app/settings/page.tsx` (section `seguridad`: the form plus a sign-out button)
- Modify: `web/src/i18n/dictionaries.ts` (`serverErrors.wrongCurrentPassword`, `settings.security*`)
- Test: `web/tests/change-password.test.ts`

**Interfaces:**
- Produces: `changeOwnPassword(formData: FormData): Promise<void>` and `changeOwnPasswordForm(_prev, formData): Promise<FormError | null>`. Fields: `currentPassword`, `password`, `confirm`.

- [ ] **Step 1: Write the failing tests** (DB-backed, user created with `passwordHash: await bcrypt.hash("old-password-123", 10)`):

```ts
it("changes the password when the current one is right", async () => {
  await changeOwnPassword(fd({ currentPassword: "old-password-123", password: "new-password-456", confirm: "new-password-456" }));
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  expect(await bcrypt.compare("new-password-456", u.passwordHash!)).toBe(true);
  expect(await prisma.auditLog.count({ where: { targetId: userId, action: "user.password_changed" } })).toBe(1);
});
it("rejects a wrong current password and keeps the old hash", async () => { /* rejectedText truthy; old still compares true */ });
it("rejects a new password under 12 characters", async () => { /* "short-pw" → rejected */ });
it("rejects a confirmation that doesn't match", async () => { /* reuse the existing mismatch error key used by password reset */ });
```

- [ ] **Step 2: Run them to see them fail.** `npx vitest run tests/change-password.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Target is `actor.id`. `bcrypt.compare(currentPassword, passwordHash)`; false or no hash → `UserError("wrongCurrentPassword")` (es "La contraseña actual no es correcta.", en "The current password is wrong."). Validate with `validatePassword`, check confirm with the same key `password-reset.ts` uses, hash with cost 10, update and audit `user.password_changed` in one transaction. The form uses `PasswordFields` for the new password plus one current-password input. Below it, one line: es "Las otras sesiones abiertas se cierran solas en menos de una hora." / en "Other open sessions end on their own within an hour." (JWTs last 60 minutes; no session revocation in this plan.) Add the sign-out button (same server action as the sidebar).
- [ ] **Step 4: Run the tests.** `npx vitest run tests/change-password.test.ts tests/password-policy.test.ts` → PASS.
- [ ] **Step 5: Commit.** `git commit -m "Let users change their password from Settings"`

---

### Task 6: Mute non-critical activity notifications

**Files:**
- Create: `web/prisma/migrations/20261207130000_user_muted_event_keys/migration.sql`
- Modify: `web/prisma/schema.prisma` (`model User`)
- Modify: `web/src/lib/notifications/events.ts`
- Create: `web/src/app/actions/notification-prefs.ts`
- Create: `web/src/components/settings/notification-prefs-form.tsx`
- Modify: `web/src/app/app/settings/page.tsx` (section `notificaciones`)
- Modify: `web/src/app/app/notifications/page.tsx` (ghost link in the page head to `/app/settings#notificaciones`)
- Modify: `web/src/i18n/dictionaries.ts` (`settings.notifications*`, one label per mutable event)
- Test: `web/tests/notification-muting.test.ts`

**Interfaces:**
- Produces: `User.mutedEventKeys String[] @default([])`; `MUTABLE_EVENT_KEYS: readonly EventKey[]` exported from `events.ts`, exactly `["block.created", "block.closed", "block.reopened", "partida.created", "partida.completed", "partida.reopened", "partida.deleted", "request.resolved", "request.rejected", "reminder.resolved"]`; `updateNotificationPrefs(formData: FormData): Promise<void>` (+ `…Form`), field `muted` repeated per checked key.
- Not mutable (and why): `request.created`, `alert.created`, `informe.failed` (they need action), `user.archived` (owner decision), `informe.ready` (it is the only signal a background informe finished).

- [ ] **Step 1: Write the failing tests.**

```ts
it("skips a recipient who muted the event", async () => {
  await prisma.user.update({ where: { id: managerId }, data: { mutedEventKeys: ["partida.completed"] } });
  await notifyEvent({ key: "partida.completed", companyId, actorId: adminId, projectId, title: "x" });
  expect(await prisma.notification.count({ where: { userId: managerId, eventKey: "partida.completed" } })).toBe(0);
});
it("still delivers a CRITICAL event of a muted key", async () => { /* same mute, severity CRITICAL → 1 row */ });
it("applies muting to explicit recipients too", async () => { /* recipientIds: [managerId], key request.resolved muted → 0 rows */ });
it("updateNotificationPrefs keeps only mutable keys", async () => {
  await updateNotificationPrefs(fdMulti({ muted: ["partida.created", "user.archived", "alert.created", "bogus"] }));
  expect((await prisma.user.findUniqueOrThrow({ where: { id: managerId } })).mutedEventKeys).toEqual(["partida.created"]);
});
```

- [ ] **Step 2: Run them to see them fail.** `npx vitest run tests/notification-muting.test.ts` → FAIL.
- [ ] **Step 3: Migration and schema.** `ALTER TABLE "User" ADD COLUMN "mutedEventKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];` then `npx prisma migrate deploy && npx prisma generate`.
- [ ] **Step 4: Implement.** In `notifyEvent`, after computing `severity`: when `ev.key` is in `MUTABLE_EVENT_KEYS` and `severity !== "CRITICAL"`, drop recipients whose `mutedEventKeys` contains `ev.key` (one `findMany` on the recipient ids). `updateNotificationPrefs` writes the intersection of the posted `muted` values with `MUTABLE_EVENT_KEYS` to `actor.id`, audits `user.notification_prefs_update`. The form lists each mutable event as a checkbox labelled "Silenciar …" in es/en, and states that action items and critical alerts always arrive.
- [ ] **Step 5: Run the tests.** `npx vitest run tests/notification-muting.test.ts tests/notifications-generation.test.ts tests/notification-confirmations.test.ts` → PASS.
- [ ] **Step 6: Commit.** `git commit -m "Let users mute non-critical activity notifications"`

---

### Task 7: ADMIN changes a member's email

**Files:**
- Modify: `web/src/app/actions/admin.ts`
- Modify: `web/src/components/member-profile-form.tsx` (email field, shown only when the viewer is ADMIN)
- Modify: `web/src/app/app/admin/page.tsx` (pass the member's email and `isAdmin` to the form)
- Modify: `web/src/i18n/dictionaries.ts` (`admin.emailLabel`, `admin.emailHint`, `serverErrors.invalidEmail` if missing)
- Test: `web/tests/admin-email-change.test.ts`

**Interfaces:**
- Produces: `updateUserEmail(formData: FormData): Promise<void>` (+ `updateUserEmailForm`), fields `userId`, `email`.

- [ ] **Step 1: Write the failing tests.**

```ts
it("ADMIN changes a member's email, lowercased, and it is audited", async () => {
  authMock.mockResolvedValue({ user: { id: adminId, companyId, role: "ADMIN" } });
  await updateUserEmail(fd({ userId: residentId, email: "  Nueva@Obra.DO " }));
  expect((await prisma.user.findUniqueOrThrow({ where: { id: residentId } })).email).toBe("nueva@obra.do");
  expect(await prisma.auditLog.count({ where: { targetId: residentId, action: "user.email_changed" } })).toBe(1);
});
it("rejects an email another account uses, whatever the case", async () => { /* other user's email uppercased → rejected with emailTaken text */ });
it("rejects MANAGER", async () => { /* throws Forbidden */ });
it("rejects a member of another company", async () => { /* outsider id → Forbidden */ });
it("rejects an invalid email", async () => { /* "no-at-sign" → rejected */ });
```

- [ ] **Step 2: Run them to see them fail.** `npx vitest run tests/admin-email-change.test.ts` → FAIL.
- [ ] **Step 3: Implement.** ADMIN only, same company. Trim and lowercase; validate with the same rule the invite flow uses; reject when another user has it (`UserError("emailTaken")`). Keep `emailVerifiedAt` as is, because login requires it (`web/src/lib/auth/credentials.ts:43`) and the admin vouches for the address. Audit summary includes old and new address. In the form, ADMIN sees an email input pre-filled with the current address; MANAGER does not.
- [ ] **Step 4: Run the tests.** `npx vitest run tests/admin-email-change.test.ts tests/profile-actions.test.ts` → PASS.
- [ ] **Step 5: Commit.** `git commit -m "Let admins change a member's email"`

---

## Final check

- [ ] `npx tsc --noEmit -p .`, `npx vitest run`, `npx playwright test e2e/settings.spec.ts` all pass from `web/`.
- [ ] By hand at phone width: a RESIDENT can reach Settings from the sidebar and ⌘K, add a firma, and then generate an informe; an ADMIN sees Empresa and the admin page points there.
