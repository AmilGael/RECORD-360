import { FileField } from "@/components/file-field";
import { prisma } from "@/lib/db";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDict } from "@/i18n/server";
import { createUser } from "@/app/actions/admin";
import { formResult, type FormError } from "@/lib/errors/form-result";
import { updateCompanySealForm } from "@/app/actions/profile";
import { AdminDirectory, type DirectoryRole } from "@/components/admin-directory";
import { AdminInviteSheet } from "@/components/admin-invite-sheet";
import { ArchiveRestoreButton } from "@/components/archive-restore-button";
import { BackButton } from "@/components/back-button";
import { Key, Upload } from "@/components/icons";
import { InlineActionForm } from "@/components/inline-action-form";
import { SubmitButton } from "@/components/submit-button";
import { Disclosure } from "@/components/ui/disclosure";
import type { Lang } from "@/i18n/dictionaries";
import { formatTimestamp } from "@/lib/format/datetime";

const RESET_SENT_COOKIE = "r360_reset_sent";
const INVITE_SENT_COOKIE = "r360_invite_sent";

const ROLE_ORDER = ["ADMIN", "MANAGER", "SUPERVISOR", "RESIDENT"] as const;
type RoleKey = (typeof ROLE_ORDER)[number];

function roleClass(role: string): string {
  const map: Record<string, string> = {
    ADMIN: "is-admin",
    MANAGER: "is-manager",
    SUPERVISOR: "is-supervisor",
    RESIDENT: "is-resident",
  };
  return map[role] ?? "is-resident";
}

function avatarClass(role: string): string {
  const map: Record<string, string> = {
    ADMIN: "role-admin",
    MANAGER: "role-manager",
    SUPERVISOR: "role-supervisor",
    RESIDENT: "role-resident",
  };
  return map[role] ?? "role-resident";
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function toDirectoryRole(role: string): DirectoryRole {
  return (ROLE_ORDER as readonly string[]).includes(role) ? (role as DirectoryRole) : "RESIDENT";
}

export default async function AdminPage() {
  const session = await auth();
  const user = session!.user as { id: string; companyId: string; role: string };
  if (user.role !== "ADMIN" && user.role !== "MANAGER") redirect("/app");
  const isAdmin = user.role === "ADMIN";
  const { lang, t } = await getDict();
  const A = t.admin;
  const U = t.ui;

  const allUsers = await prisma.user.findMany({
    where: { companyId: user.companyId },
    orderBy: { createdAt: "asc" },
  });
  const users = allUsers.filter((u) => !u.disabledAt);
  const archivedUsers = allUsers.filter((u) => u.disabledAt);

  const assignmentRows = await prisma.projectAssignment.findMany({
    where: { user: { companyId: user.companyId } },
    select: {
      userId: true,
      project: { select: { id: true, name: true, archivedAt: true } },
    },
  });
  const assignmentsByUser = new Map<
    string,
    { id: string; name: string; archived: boolean }[]
  >();
  for (const a of assignmentRows) {
    const list = assignmentsByUser.get(a.userId) ?? [];
    list.push({ id: a.project.id, name: a.project.name, archived: Boolean(a.project.archivedAt) });
    assignmentsByUser.set(a.userId, list);
  }

  const company = await prisma.company.findUniqueOrThrow({
    where: { id: user.companyId },
    select: { sealKey: true },
  });

  const cookieStore = await cookies();
  const resetSent = cookieStore.get(RESET_SENT_COOKIE)?.value === "1";
  const inviteSent = cookieStore.get(INVITE_SENT_COOKIE)?.value === "1";

  async function addUser(_prev: FormError | null, formData: FormData): Promise<FormError | null> {
    "use server";
    return formResult("createUser", () => createUser(formData));
  }

  const directoryMembers = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: toDirectoryRole(u.role),
    photoUrl: u.photoKey ? `/api/media/${u.photoKey}` : null,
    signatureUrl: u.signatureKey ? `/api/media/${u.signatureKey}` : null,
    verified: Boolean(u.emailVerifiedAt),
    addedLabel: formatTimestamp(u.createdAt, lang as Lang),
    assignments: assignmentsByUser.get(u.id) ?? [],
  }));

  return (
    <div className="reveal page-narrow">
      <BackButton fallbackHref="/app" labels={{ label: t.nav.back, aria: t.nav.backAria }} />

      <header className="page-head">
        <div className="page-head-copy">
          <div className="kicker">{U.adminKicker}</div>
          <div className="page-head-title">
            <h1 className="h-lg">{A.title}</h1>
            <span className="page-count-pill">
              {users.length} {A.members}
            </span>
          </div>
        </div>
        {isAdmin && (
          <div className="page-head-actions">
            <AdminInviteSheet
              action={addUser}
              roles={ROLE_ORDER.map((role) => ({
                value: role,
                title: A.roles[role],
                description: A.roleDescs[role],
              }))}
              t={{
                inviteCta: U.inviteCta,
                inviteTitle: A.inviteTitle,
                name: A.name,
                memberNamePlaceholder: U.memberNamePlaceholder,
                email: A.email,
                emailPlaceholder: A.emailPlaceholder,
                selectRole: A.selectRole,
                create: A.create,
                close: t.sheet.close,
                inviteSent: A.inviteSent,
              }}
            />
          </div>
        )}
      </header>

      {resetSent && (
        <div
          role="status"
          className="card px-4 py-3.5 mb-5 flex items-center gap-3 border-[var(--line-strong)]"
        >
          <Key size={18} className="text-[var(--accent-text)] shrink-0" />
          <p className="mono text-[0.78rem] m-0">{A.resetSent}</p>
        </div>
      )}

      {inviteSent && (
        <div
          role="status"
          className="card px-4 py-3.5 mb-5 flex items-center gap-3 border-[var(--line-strong)]"
        >
          <Key size={18} className="text-[var(--accent-text)] shrink-0" />
          <p className="mono text-[0.78rem] m-0">{A.inviteSent}</p>
        </div>
      )}

      <AdminDirectory
        members={directoryMembers}
        currentUserId={user.id}
        isAdmin={isAdmin}
        t={{
          searchLabel: U.searchTeamLabel,
          searchPlaceholder: U.searchTeamPlaceholder,
          allRolesLabel: U.allRoles,
          noResults: U.noResults,
          clearSearch: U.clearSearch,
          roles: A.roles,
          added: A.added,
          signed: A.signed,
          assignedObras: A.assignedObras,
          noAssignedObras: U.noAssignedObras,
          archivedSuffix: A.archivedSuffix,
          resendInvite: A.resendInvite,
          profile: {
            editProfile: A.editProfile,
            emailLabel: A.emailLabel,
            emailHint: A.emailHint,
            phone: `${A.phone} ${t.common.optional}`,
            phoneHint: t.common.phoneHint,
            photo: `${A.photo} ${t.common.optional}`,
            signature: `${A.signature} ${t.common.optional}`,
            saveProfile: A.saveProfile,
            photoHint: A.photoHint,
            signatureHint: A.signatureHint,
            invalidFormat: A.invalidFormat,
            fileTooLarge: A.fileTooLarge,
            currentSignature: A.currentSignature,
            newSignaturePreview: A.newSignaturePreview,
            currentPhoto: A.currentPhoto,
            newPhotoPreview: A.newPhotoPreview,
            chooseFile: A.chooseFile,
            close: t.sheet.close,
            savedChanges: U.savedChanges,
          },
          reset: {
            resetPw: A.resetPw,
            resetConfirm: A.resetConfirm,
            yes: A.yes,
            no: A.no,
            cancel: t.dash.cancel,
          },
          archive: {
            archiveMember: A.archiveMember,
            archiveTitle: A.archiveTitle,
            archiveConfirm: A.archiveConfirm,
            cancel: t.dash.cancel,
            restoreMember: A.restoreMember,
            restoreConfirm: A.restoreConfirm,
            yes: A.yes,
            no: A.no,
          },
        }}
      />

      {archivedUsers.length > 0 && (
        <section className="mt-7">
          <Disclosure title={A.archivedTitle} count={archivedUsers.length}>
            <div className="border-t border-[var(--line)]">
              {archivedUsers.map((u) => (
                <div key={u.id} className="member-card">
                  <div className="member-row">
                    {u.photoKey ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`/api/media/${u.photoKey}`}
                        alt=""
                        className={`avatar object-cover opacity-60 ${avatarClass(u.role)}`}
                      />
                    ) : (
                      <div className={`avatar opacity-60 ${avatarClass(u.role)}`}>
                        {initials(u.name)}
                      </div>
                    )}
                    <div className="member-info">
                      <div className="member-name" title={u.name}>
                        {u.name}
                      </div>
                      <div className="member-email" title={u.email}>
                        {u.email}
                      </div>
                    </div>
                    <span className={`role-badge ${roleClass(u.role)}`}>
                      {A.roles[u.role as RoleKey]}
                    </span>
                    <span className="member-date">
                      {A.archivedOn}{" "}
                      {u.disabledAt ? formatTimestamp(u.disabledAt, lang as Lang) : ""}
                    </span>
                  </div>
                  {isAdmin && (
                    <div className="member-actions">
                      <ArchiveRestoreButton
                        userId={u.id}
                        mode="restore"
                        name={u.name}
                        role={A.roles[u.role as RoleKey]}
                        t={{
                          archiveMember: A.archiveMember,
                          archiveTitle: A.archiveTitle,
                          archiveConfirm: A.archiveConfirm,
                          cancel: t.dash.cancel,
                          restoreMember: A.restoreMember,
                          restoreConfirm: A.restoreConfirm,
                          yes: A.yes,
                          no: A.no,
                        }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Disclosure>
        </section>
      )}

      {isAdmin && (
        <section className="card p-5 mt-7">
          <h2 className="form-label m-0 mb-1.5">{A.sealTitle}</h2>
          <p className="mono text-[0.75rem] text-[var(--steel)] m-0 mb-3.5">{A.sealHint}</p>
          <div className="flex items-center gap-4 flex-wrap">
            {company.sealKey ? (
              <div className="seal-preview-plate">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/media/${company.sealKey}`} alt={A.sealTitle} />
              </div>
            ) : (
              <span className="mono text-[0.75rem] text-[var(--steel)]">{A.noSeal}</span>
            )}
            <InlineActionForm
              action={updateCompanySealForm}
              className="inline-flex items-center gap-2.5 flex-wrap max-w-full"
            >
              <FileField
                name="seal"
                required
                requiredMessage={t.serverErrors.fileRequired}
                accept="image/png"
                label={A.chooseFile}
              />
              <SubmitButton className="btn btn-ghost btn-sm">
                <Upload size={13} />
                <span>{A.sealUpload}</span>
              </SubmitButton>
            </InlineActionForm>
          </div>
        </section>
      )}
    </div>
  );
}
