# Per-User Settings Tab — Research & Architecture Map

**Date:** 2026-12-07
**Status:** Proposal (research map — no code modified)
**Scope:** Mapping a per-user Settings experience for Raphel (`web/`), clarifying the boundary with `/app/admin` and `/app/projects/[id]/equipo`, and identifying schema/auth gaps.

---

## Verified Baseline & Role Model

Before mapping settings, three verified facts in the current codebase shape every decision below:

1. **No settings route exists today.** Under `web/src/app/app/`, top-level routes are `(home)`, `admin`, `notifications`, `operator/access-requests`, `partidas/[id]`, `pending`, and `projects/[id]` (`planos`, `solicitudes`, `analitica`, `informes`, `equipo`, `cambios/[crId]`).
2. **Role enum has no `OWNER` value.** `web/prisma/schema.prisma` defines `enum Role { SUPERADMIN, ADMIN, MANAGER, SUPERVISOR, RESIDENT }`.
   - **`ADMIN`** is the tenant account owner (UI labels: `"Administrador"` / `"Admin"`, synonym `"Dueño de la cuenta"` / `"Account owner"` in `web/src/i18n/dictionaries.ts`; code treats `role === "ADMIN"` as `isOwner` in `web/src/app/app/(home)/page.tsx` and `web/src/app/app/projects/[id]/equipo/page.tsx`).
   - **`COMPANY_WIDE_ROLES`** (`web/src/lib/authz/projects.ts`) is `[Role.ADMIN, Role.MANAGER]`. Both can enter `/app/admin` and edit member profiles; only `ADMIN` can invite, resend invites, reset passwords, archive/restore users, or update `Company.sealKey`.
   - **`SUPERADMIN`** is the platform operator (`web/src/lib/auth/operator.ts`, `/app/operator/access-requests`). `hasCompanyWideAccess(Role.SUPERADMIN)` is `false`, so `SUPERADMIN` does not see `/app/admin`, but still has a `User` row and needs personal settings.
3. **Live UX dead-end for non-admin signatures.** Generating an AI informe requires `User.signatureKey` for *every* role (`web/src/app/actions/informes.ts`). When missing, `InformesTab` (`web/src/components/informes-tab.tsx`) links to `/app/admin` (`"Ir a Equipo"` / `"Go to Team"`). However, `/app/admin` (`web/src/app/app/admin/page.tsx`) and `updateUserProfile` (`web/src/app/actions/profile.ts`) are restricted to `ADMIN | MANAGER` — redirecting `SUPERVISOR` and `RESIDENT` users back to `/app` with no way to upload their own firma.

---

## 1. Inventory of Existing User & Account Settings

### A. User-level — Database-backed (`User` in `web/prisma/schema.prisma`)

| Setting / Field | Prisma Field | Current UI Location | Files & Actions | Who Can Edit Today |
|---|---|---|---|---|
| Full name | `User.name` | Shown in sidebar footer, `/app/admin`, reports | `web/src/components/app-sidebar.tsx`, `web/src/app/app/admin/page.tsx` | **Nobody** after creation (`createUser` / `approveRequest`) |
| Email & verification | `User.email`, `User.emailVerifiedAt` | Shown in `/app/admin` directory | `web/src/components/admin-directory.tsx` | **Nobody** (immutable after invite) |
| Phone ("Celular / flota") | `User.phone` (max 30 chars) | Sheet per member in `/app/admin` | `web/src/components/member-profile-form.tsx`, `web/src/app/actions/profile.ts` (`updateUserProfile`) | `ADMIN`, `MANAGER` only (cannot self-edit as `SUPERVISOR`/`RESIDENT`) |
| Profile photo | `User.photoKey` (JPG/PNG/WebP, max 8 MB, served at `/api/media/[key]`) | Sheet per member in `/app/admin`; rendered in `/app/admin` only (sidebar `.rail-user` still renders initials) | `web/src/components/member-profile-form.tsx`, `web/src/app/actions/profile.ts`, `web/src/lib/storage/image-upload.ts`, `web/src/app/api/media/[key]/route.ts` | `ADMIN`, `MANAGER` only; no "remove photo" option |
| Handwritten signature ("Firma") | `User.signatureKey` (PNG-only, transparent/white bg, max 8 MB; required for AI informes PDF) | Sheet per member in `/app/admin`; audited as `signature.added` / `signature.replaced` | `web/src/components/member-profile-form.tsx`, `web/src/app/actions/profile.ts`, `web/src/app/actions/informes.ts`, `web/src/app/api/informes/[id]/pdf/route.ts` | `ADMIN`, `MANAGER` only; distinct from cryptographic partida sign-offs (`Signature` model in `web/src/app/actions/signatures.ts`) |
| Password | `User.passwordHash` (bcrypt cost 10, min 12 chars) | No logged-in UI; logged-out `/forgot-password` → `/reset/[token]`, or admin reset button in `/app/admin` | `web/src/app/actions/password-reset.ts`, `web/src/lib/auth/password-policy.ts`, `web/src/components/reset-password-button.tsx`, `web/src/app/actions/admin.ts` (`resetUserPassword`) | Self via emailed reset link while logged out; `ADMIN` can send reset link |
| Role & project access | `User.role`, `ProjectAssignment[]` | Sidebar footer (role label), `/app/admin`, `/app/projects/[id]/equipo` | `web/src/lib/format/role.ts`, `web/src/app/app/admin/page.tsx`, `web/src/app/app/projects/[id]/equipo/page.tsx` | Read-only for user (`ADMIN` sets role on invite; `ADMIN`/`MANAGER` manage project assignments) |

### B. User-level — Browser / Cookie-backed (Device-local, not in Prisma)

| Preference | Storage Key | Current UI Location | Files | Notes |
|---|---|---|---|---|
| Language (`es` \| `en`) | Cookie `r360_lang` (1 yr, `samesite=lax`, default `es`) | Sidebar footer (`ES · EN`) | `web/src/components/language-switcher.tsx`, `web/src/i18n/server.ts`, `web/src/app/app/layout.tsx` | Controls UI copy, notification message rendering (`messageKey`), and AI informe generation language. Does not sync across devices or localize transactional emails (`web/src/lib/email/templates.ts` is Spanish-only). |
| Theme (`dark` \| `light`) | Cookie `r360_theme` (1 yr, `samesite=lax`, default `dark`) | Sidebar footer (`Claro` / `Oscuro`) | `web/src/components/theme-switcher.tsx`, `web/src/app/layout.tsx`, `web/src/app/app/raphel-app.css` | Switches `body[data-theme]` between Warm Obsidian (night) and Warm Alabaster (day). Device-local only. |
| Sidebar collapsed (`1` \| `0`) | Cookie `r360_rail` (1 yr, `samesite=lax`) | Rail masthead toggle button | `web/src/components/app-shell.tsx`, `web/src/components/app-sidebar.tsx`, `web/src/app/app/layout.tsx` | Pure layout chrome; should stay on the rail, not inside Settings. |
| Offline capture queue | IndexedDB (`IndexedDbQueue`) | Topbar sync banner when non-empty | `web/src/components/offline-provider.tsx`, `web/src/lib/offline/queue.ts` | Operational sync state, not a preference. |

### C. Company & Environment Settings (Boundary Reference)

| Setting | Backing Source | Current UI Location | Files | Scope |
|---|---|---|---|---|
| Company seal | `Company.sealKey` (PNG-only, max 8 MB; required for AI informes & stamped on PDFs) | Bottom card of `/app/admin` | `web/src/app/app/admin/page.tsx`, `web/src/app/actions/profile.ts` (`updateCompanySeal`), `web/src/lib/report/seal.ts` | Company-level (`ADMIN` only) |
| Company name | `Company.name` | Read-only in `/app/projects/[id]/equipo` | `web/src/app/app/projects/[id]/equipo/page.tsx` | Company-level (no edit UI today) |
| App timezone | Env `NEXT_PUBLIC_APP_TIME_ZONE` (default `America/Santo_Domingo`) | Not exposed in UI | `web/src/lib/time/zone.ts`, `web/src/lib/format/datetime.ts` | Global deployment constant |

---

## 2. Proposed Settings Tab Structure & Role Visibility

Use a single `page-narrow` page under the existing `.raphel-app` Cuaderno Ejecutivo system (`web/src/app/app/raphel-app.css`): warm alabaster/obsidian surfaces, `16px` hairline `.grid-bg`, `.card` containers with `--radius` (`10px`), `.kicker` mono headings, and monochrome SVG line icons from `web/src/components/icons.tsx` (strictly zero emoji anywhere). Use stacked section cards with stable anchor IDs (plus a horizontal `SegmentedControl` jump strip if sections grow) so mobile field users can scroll naturally without nested routing friction.

### Sections

| # | Section (`es` / `en`) | Anchor | Contents | Backing / Action | Visible To |
|---|---|---|---|---|---|
| 1 | **Perfil / Profile** | `#perfil` | Avatar preview + upload (`User.photoKey`, JPG/PNG/WebP ≤ 8 MB) + remove option; phone (`User.phone`); editable or read-only `User.name` (see Open Questions); read-only summary row for email (with verified badge), role (`roleLabel`), and company name. | New self-service `updateOwnProfileForm` action in `web/src/app/actions/profile.ts` (scoped strictly to `actor.id`, audited as `user.profile_update`). Also wire `User.photoKey` into `AppSidebar` `.rail-user`. | All roles (`SUPERADMIN`, `ADMIN`, `MANAGER`, `SUPERVISOR`, `RESIDENT`) |
| 2 | **Firma / Signature** | `#firma` | Dedicated card with status badge (`Firma registrada` / `Sin firma`), `.seal-preview-plate` preview of `User.signatureKey`, PNG-only upload (`FileField`), optional future in-browser draw pad (exports PNG), and clear helper copy explaining it signs AI informe PDFs and is separate from password-based partida sign-offs. | Self-service `updateOwnSignatureForm` (or part of `updateOwnProfileForm`), audited as `signature.added` / `signature.replaced`. Unblocks `SUPERVISOR` and `RESIDENT`. | `ADMIN`, `MANAGER`, `SUPERVISOR`, `RESIDENT` (optional/hidden for `SUPERADMIN`) |
| 3 | **Preferencias / Preferences** | `#preferencias` | **Idioma / Language** (`SegmentedControl`: `Español` / `English`, writing `r360_lang` + future `User.preferredLang`); **Tema / Appearance** (`SegmentedControl`: `Oscuro` / `Claro`, writing `r360_theme` + future `User.preferredTheme`); read-only timezone label (`APP_TIME_ZONE`). | Existing cookie helpers now; server action once persisted on `User`. | All roles |
| 4 | **Notificaciones / Notifications** | `#notificaciones` | Phase 1: summary of the two inbox lanes (`Requiere acción` vs `Actividad`, `web/src/lib/work/action-rules.ts`) + link to `/app/notifications`. Phase 2 (after schema): toggles for non-critical in-app `Actividad` events (`block.created`, `partida.created`, `partida.completed`, etc.), default inbox lane, and email alerts/digest. Critical/safety events (`alert.created`, critical `request.created`, `informe.failed`, `user.archived`) stay locked on. | New `updateNotificationPrefsForm` writing to `UserNotificationPreference` (see Section 4). | All roles (tenant events apply to company roles) |
| 5 | **Seguridad / Security** | `#seguridad` | **Change password** form (`Contraseña actual` + existing `PasswordFields` from `web/src/components/password-fields.tsx`, 12-char policy via `lib/auth/password-policy.ts`); read-only current email (Phase 2: verified email-change flow); session note (60-min JWT) + "Cerrar sesión" (`Sign out`) button and Phase 2 "Cerrar otras sesiones". | New `changeOwnPasswordForm` action verifying current `passwordHash`, updating hash, incrementing `User.sessionVersion`, writing `user.password_changed` audit log. | All roles |
| 6 | **Empresa / Company** | `#empresa` | **Company seal** (`Company.sealKey`, `.seal-preview-plate` + PNG-only upload via existing `updateCompanySealForm`); **Company name** (`Company.name`, new `updateCompanyProfileForm` audited as `company.profile_update`). Cross-link to `/app/admin` for team & role management. | `updateCompanySealForm` (`web/src/app/actions/profile.ts`) + new `updateCompanyProfileForm`. | **`ADMIN` only** (hidden from `MANAGER`, `SUPERVISOR`, `RESIDENT`, `SUPERADMIN`) |

### Role Visibility Matrix

| Section | `RESIDENT` | `SUPERVISOR` | `MANAGER` | `ADMIN` | `SUPERADMIN` |
|---|:---:|:---:|:---:|:---:|:---:|
| Perfil | Edit own | Edit own | Edit own | Edit own | Edit own |
| Firma | Edit own | Edit own | Edit own | Edit own | Hide (platform-only) |
| Preferencias (Idioma/Tema) | Edit own | Edit own | Edit own | Edit own | Edit own |
| Notificaciones | Edit own | Edit own | Edit own | Edit own | Hide or operator-only |
| Seguridad (Contraseña) | Edit own | Edit own | Edit own | Edit own | Edit own |
| Empresa (Sello, Nombre) | — | — | — | Edit | — |

### Boundary: `/app/settings` vs. `/app/admin` vs. `/app/projects/[id]/equipo`

- **`/app/settings` ("Ajustes" / "Settings")** = *Personal account* (all roles) + *Company identity* (`ADMIN` only: legal name, official seal, future company-wide defaults like timezone).
- **`/app/admin` ("Equipo" / "Team")** = *People & access management* (`ADMIN` & `MANAGER`): searchable team directory, invite collaborator (`ADMIN`), resend invite (`ADMIN`), edit *another* member's profile/firma on their behalf (`ADMIN`/`MANAGER`), send member password-reset email (`ADMIN`), inspect project assignments, archive/restore members (`ADMIN`).
- **`/app/projects/[id]/equipo`** = *Obra-specific roster & metadata*: per-project assignments, cover image, registration code/QR, `ownerName`, `description`.
- **`/app/operator/access-requests`** = *Platform operator* (`SUPERADMIN` only): tenant onboarding approvals.

---

## 3. Navigation & Entry Points

### Route

- **Recommended route:** **`/app/settings`** (with `web/src/app/app/settings/page.tsx` and `loading.tsx`).
- **Why English slug:** Every top-level route under `web/src/app/app/` uses an English slug (`pending`, `notifications`, `admin`, `projects`, `operator/access-requests`) while displaying localized labels via `web/src/i18n/dictionaries.ts`. Display label: **`Ajustes`** (`es`) / **`Settings`** (`en`) (matching existing `project.tabSettings` terminology).

### Entry Points in Shell & Sidebar

1. **Sidebar footer user card (`web/src/components/app-sidebar.tsx`):**
   - Turn `.rail-user` into a `<Link href="/app/settings">` showing the user's photo (`User.photoKey`, falling back to initials), name, role label, and a monochrome gear/sliders icon (`Sliders` or new `Settings` SVG in `web/src/components/icons.tsx`) with active state styling (`.is-on`) when `pathname.startsWith("/app/settings")`.
   - **Collapsed rail fix:** Today `.rail-user` and `.rail-prefs-row` carry `rail-hide-collapsed` (`web/src/app/app/raphel-app.css`), hiding them completely when collapsed (`68px`). Add a compact icon-only `<Link href="/app/settings">` in the collapsed rail (or put an `Ajustes` / `Settings` link in the main/footer nav visible in both collapsed and expanded states) so Settings is always 1 click away on desktop, collapsed rail, and mobile drawer.
2. **Command Palette (`⌘K` / `Ctrl K`):**
   - Add a `nav-settings` entry for all roles in `web/src/app/app/layout.tsx` (`commandItems`) and add `"settings"` to `CommandPaletteIcon` in `web/src/components/ui/command-palette.tsx`.
3. **Contextual deep links:**
   - **`InformesTab` (`web/src/components/informes-tab.tsx`):** Update the `missingFirma` link from `/app/admin` to `/app/settings#firma` and update `informes.missingFirma` / `informes.goToEquipo` copy in `web/src/i18n/dictionaries.ts` (`es` & `en`).
   - **`InformesTab` (`missingSeal`):** For `ADMIN`, optionally link to `/app/settings#empresa`; non-admins keep the existing notice to contact an administrator.
   - **`NotificationsPage` (`web/src/app/app/notifications/page.tsx`):** Once notification preferences exist, add a ghost link in `page-head-actions` → `/app/settings#notificaciones`.

### What Moves vs. What Stays

| Item | Destination | Rationale |
|---|---|---|
| Self profile (`phone`, `photoKey`, `signatureKey`, optional `name`) | **Moves to `/app/settings`** (all roles) | Unblocks `SUPERVISOR`/`RESIDENT` self-service; stops burying own profile inside team directory. |
| Company seal (`Company.sealKey`) | **Moves from `/app/admin` bottom card to `/app/settings#empresa`** (`ADMIN` only), with a small link from `/app/admin` | Keeps `/app/admin` purely focused on team/roles; groups company identity together. |
| Quick Language (`ES · EN`) & Theme (`Claro`/`Oscuro`) toggles | **Stay in sidebar footer** (`.rail-prefs-row`) **AND mirror in `/app/settings#preferencias`** | Fast 1-click daylight/night switching on construction sites, while remaining discoverable inside Settings. |
| Sign out button | **Stays in sidebar footer** (also reachable in `/app/settings#seguridad`) | Standard quick exit. |
| Sidebar rail collapse toggle (`r360_rail`) | **Stays on rail masthead only** | Viewport chrome, not an account setting. |
| Team member edits (`MemberProfileForm` for *other* users), invites, resets, archival | **Stay in `/app/admin`** | Multi-user administration belongs in Team (`Equipo`). |
| Notification inbox (read/done/filters) | **Stays in `/app/notifications`** | Operational inbox vs. configuration. |

---

## 4. Gaps & Required Schema Changes

Every new table created in a Prisma migration **must** include `ALTER TABLE "public"."<TableName>" ENABLE ROW LEVEL SECURITY;` (see `web/prisma/migrations/20260714133434_enable_rls_public_tables/migration.sql`), because Supabase exposes `public` to PostgREST `anon`/`authenticated` roles unless RLS is enabled with zero policies. Altering existing tables (`User`, `Company`, `VerificationToken`) inherits their existing RLS.

| # | Expected Setting / Capability | Current Gap | Proposed Schema & Migration Change | RLS Note |
|---|---|---|---|---|
| 1 | **Logged-in password change + session revocation** | No authenticated password-change action. Stateless 60-min JWTs (`web/src/auth.config.ts`) cannot be invalidated on other devices because `requireFreshSession()` (`web/src/lib/auth/session.ts`) only checks `disabledAt`, `companyId`, and `role`. | Add `sessionVersion Int @default(1)` (and optionally `passwordChangedAt DateTime?`) to `User`. Store `sv` in JWT; verify `current.sessionVersion === token.sv` in `requireFreshSession()`. Increment on password change, reset, and "Sign out other devices". | Alters `User` (RLS already enabled). |
| 2 | **Verified email change** | `User.email` is read-only. `TokenPurpose` (`ACTIVATION`, `PASSWORD_RESET`) and `VerificationToken` have no target-email field. | **Option A (minimal):** Add `EMAIL_CHANGE` to `enum TokenPurpose` and nullable `targetEmail String?` on `VerificationToken`. **Option B (separate table):** New `EmailChangeRequest` table (`id`, `userId`, `newEmail`, `tokenHash @unique`, `expiresAt`, `consumedAt`, `createdAt`). Add bilingual template in `web/src/lib/email/templates.ts`. | Option A: alters `VerificationToken` (RLS enabled). **Option B: add `ALTER TABLE "public"."EmailChangeRequest" ENABLE ROW LEVEL SECURITY;`.** |
| 3 | **Notification preferences (in-app & email)** | `notifyEvent()` (`web/src/lib/notifications/events.ts`) inserts rows for all resolved recipients with no opt-out; no non-auth notification emails exist. | **Recommended:** New `UserNotificationPreference` table (`userId`, `eventKey String`, `inApp Boolean @default(true)`, `email Boolean @default(false)`, `updatedAt`, `@@id([userId, eventKey])`, FK → `User` cascade). Filter recipients in `resolveRecipients()` while keeping critical/safety events non-disableable. *(Simpler v1 alternative: `notificationPrefs Json?` on `User`.)* | **New table requires `ALTER TABLE "public"."UserNotificationPreference" ENABLE ROW LEVEL SECURITY;`.** |
| 4 | **Cross-device Language & Theme + localized emails** | `r360_lang` and `r360_theme` exist only as browser cookies. Switching devices resets to `es` + `dark`; emails in `web/src/lib/email/templates.ts` are hardcoded Spanish. | Add nullable `preferredLang String?` (`"es" \| "en"`) and `preferredTheme String?` (`"dark" \| "light"`) on `User`. Sync cookie ↔ DB on change and seed cookie on login; let email templates read `user.preferredLang ?? "es"`. | Alters `User` (RLS already enabled). |
| 5 | **Clear/remove photo or signature + storage cleanup** | `updateUserProfile` only sets `photoKey`/`signatureKey` when a new file is uploaded; users cannot remove an existing photo/firma, and replaced files stay in storage. | No schema change (`photoKey` and `signatureKey` are already nullable). Add explicit `clearPhoto` / `clearSignature` flags in `updateOwnProfile`, audit `signature.removed`, and evaluate safe storage deletion (confirming no other reference). | No migration needed. |
| 6 | **Self-service profile & company name edits** | `updateUserProfile` rejects `SUPERVISOR`/`RESIDENT` and ignores `User.name`; `Company.name` has no edit UI. | No schema change (`User.name`, `Company.name` exist). Add `updateOwnProfile` (all roles) and `updateCompanyProfile` (`ADMIN` only) with `writeAudit`. | No migration needed. |
| 7 | **Company / display timezone** | `APP_TIME_ZONE` (`web/src/lib/time/zone.ts`) is an env constant (`America/Santo_Domingo`). | Add `timeZone String @default("America/Santo_Domingo")` on `Company` if multi-region tenants are needed (keep one coherent clock per company so `Partida.dueDate` and report day bounds stay consistent). | Alters `Company` (RLS already enabled). |
| 8 | **In-browser signature pad (mobile field UX)** | `User.signatureKey` requires uploading a pre-made transparent PNG, which field residents rarely have on their phone. | No schema change — client `<canvas>` exports transparent `image/png` into existing `uploadBrandedImage(..., { pngOnly: true })` and `User.signatureKey`. | No migration needed. |

---

## 5. Implementation & Design Constraints

- **Bilingual copy (`es` + `en`):** Every label, hint, toast, error, and email string must be added to both `es` and `en` blocks in `web/src/i18n/dictionaries.ts` (e.g., `nav.settings`, `settings.*`, updated `informes.missingFirma` / `informes.goToSettings`).
- **Icons:** Zero emoji anywhere. Reuse monochrome line icons from `web/src/components/icons.tsx` (`Sliders`, `Pencil`, `Key`, `Bell`, `ShieldCheck`, `Sun`, `Moon`, `LogOut`) and add any needed icons (`Settings`, `User`, `PenTool`, `Building`) matching the existing `24×24`, `strokeWidth={1.6}`, `currentColor` spec.
- **Visual language:** Follow `.raphel-app` tokens in `web/src/app/app/raphel-app.css` (warm alabaster/obsidian surfaces, terracotta `--accent`, hairline `.grid-bg`, `--radius` rounded cards, `page-narrow` column, `.seal-preview-plate`, `FileField`, `SegmentedControl`, `PasswordFields`).

---

## 6. Open Product Questions for the Owner

1. **Self-editing display name:** Should users be able to edit their own `User.name`, or should only `ADMIN` edit names for legal/audit consistency? *(Existing `Signature.signerName` rows stay snapshotted, while live `Informe` PDFs read current `User.name`.)*
2. **Field-role firmas & draw pad:** Confirm `SUPERVISOR` and `RESIDENT` can upload/replace their own `User.signatureKey` directly (fixing the AI informes dead-end). Do we want an in-browser draw-signature pad in v1, or PNG upload first?
3. **Company seal placement:** Move `Company.sealKey` completely from `/app/admin` into `/app/settings#empresa` (`ADMIN` only), or keep it in `/app/admin` with a link from Settings?
4. **Notification preferences scope:** For v1, should we ship in-app muting of non-critical `Actividad` events only, or also add email notifications? Which events (if any beyond `CRITICAL` alerts and `user.archived`) must remain non-mutable?
5. **Email changes:** Should users self-serve email changes (via verification link to the new address), or must an `ADMIN` handle email changes to keep company-domain control?
6. **Persist language/theme to DB now?** Keep cookie-only for v1, or add `User.preferredLang` now so password-reset and future notification emails match the user's language?

## 7. Owner Decisions (2026-12-07)

1. **Display name:** users can edit their own `User.name`. Signed documents keep the name as it was when signed.
2. **Field-role firmas:** `SUPERVISOR` and `RESIDENT` upload and replace their own `User.signatureKey`. v1 is PNG upload; a draw-signature pad is deferred.
3. **Company seal:** moves to `/app/settings#empresa` (`ADMIN` only); `/app/admin` keeps a link to it.
4. **Notifications v1:** in-app muting of non-critical activity only; `CRITICAL` alerts and `user.archived` cannot be muted. No email notifications yet.
5. **Email changes:** `ADMIN` only. No self-serve email change in v1.
6. **Language/theme:** stay cookie-only for v1; no `User.preferredLang` yet.
