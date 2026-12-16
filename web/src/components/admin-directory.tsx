"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { resendInviteForm } from "@/app/actions/admin";
import { ArchiveRestoreButton } from "@/components/archive-restore-button";
import { EmptyState } from "@/components/empty-state";
import { Search, Users, X } from "@/components/icons";
import { InlineActionForm } from "@/components/inline-action-form";
import { MemberProfileForm } from "@/components/member-profile-form";
import { ResetPasswordButton } from "@/components/reset-password-button";
import { SubmitButton } from "@/components/submit-button";
import { Disclosure } from "@/components/ui/disclosure";
import { CustomSelect } from "@/components/ui/select";
import { foldForSearch } from "@/lib/text/fold";

export type DirectoryRole = "ADMIN" | "MANAGER" | "SUPERVISOR" | "RESIDENT";

export type DirectoryMember = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: DirectoryRole;
  photoUrl: string | null;
  signatureUrl: string | null;
  verified: boolean;
  addedLabel: string;
  assignments: { id: string; name: string; archived: boolean }[];
};

export type AdminDirectoryCopy = {
  searchLabel: string;
  searchPlaceholder: string;
  allRolesLabel: string;
  noResults: string;
  clearSearch: string;
  roles: Record<DirectoryRole, string>;
  added: string;
  signed: string;
  assignedObras: string;
  noAssignedObras: string;
  archivedSuffix: string;
  resendInvite: string;
  profile: {
    editProfile: string;
    emailLabel: string;
    emailHint: string;
    emailSavedProfileError?: string;
    phone: string;
    phoneHint: string;
    photo: string;
    signature: string;
    saveProfile: string;
    photoHint: string;
    signatureHint: string;
    invalidFormat: string;
    fileTooLarge: string;
    currentSignature: string;
    newSignaturePreview: string;
    currentPhoto: string;
    newPhotoPreview: string;
    chooseFile: string;
    close: string;
    savedChanges: string;
  };
  reset: {
    resetPw: string;
    resetConfirm: string;
    yes: string;
    no: string;
    cancel: string;
  };
  archive: {
    archiveMember: string;
    archiveTitle: string;
    archiveConfirm: string;
    cancel: string;
    restoreMember: string;
    restoreConfirm: string;
    yes: string;
    no: string;
  };
};

const ROLE_ORDER: readonly DirectoryRole[] = ["ADMIN", "MANAGER", "SUPERVISOR", "RESIDENT"];

function roleClass(role: DirectoryRole): string {
  const map: Record<DirectoryRole, string> = {
    ADMIN: "is-admin",
    MANAGER: "is-manager",
    SUPERVISOR: "is-supervisor",
    RESIDENT: "is-resident",
  };
  return map[role];
}

function avatarClass(role: DirectoryRole): string {
  const map: Record<DirectoryRole, string> = {
    ADMIN: "role-admin",
    MANAGER: "role-manager",
    SUPERVISOR: "role-supervisor",
    RESIDENT: "role-resident",
  };
  return map[role];
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export function AdminDirectory({
  members,
  currentUserId,
  isAdmin,
  t,
}: {
  members: DirectoryMember[];
  currentUserId: string;
  isAdmin: boolean;
  t: AdminDirectoryCopy;
}) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("");

  const filtered = useMemo(() => {
    const q = foldForSearch(query.trim());
    return members.filter((m) => {
      if (roleFilter && m.role !== roleFilter) return false;
      if (!q) return true;
      return foldForSearch(`${m.name} ${m.email} ${m.phone ?? ""}`).includes(q);
    });
  }, [members, query, roleFilter]);

  const grouped = useMemo(() => {
    const map = new Map<DirectoryRole, DirectoryMember[]>();
    for (const role of ROLE_ORDER) {
      const list = filtered.filter((m) => m.role === role);
      if (list.length > 0) map.set(role, list);
    }
    return map;
  }, [filtered]);

  const hasFilter = query.trim().length > 0 || roleFilter !== "";

  const clearFilters = () => {
    setQuery("");
    setRoleFilter("");
  };

  return (
    <div>
      <div className="filter-bar">
        <div className="filter-field is-search">
          <label className="form-label" htmlFor="admin-team-search">
            {t.searchLabel}
          </label>
          <div className="search-wrap">
            <span className="icon" aria-hidden="true">
              <Search size={15} />
            </span>
            <input
              id="admin-team-search"
              type="search"
              className="search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              autoComplete="off"
            />
            {query.length > 0 && (
              <button
                type="button"
                className="search-clear"
                aria-label={t.clearSearch}
                onClick={() => setQuery("")}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="filter-field">
          <CustomSelect
            value={roleFilter}
            onChange={setRoleFilter}
            ariaLabel={t.allRolesLabel}
            options={[
              { value: "", label: t.allRolesLabel },
              ...ROLE_ORDER.map((r) => ({ value: r, label: t.roles[r] })),
            ]}
          />
        </div>

        {hasFilter && (
          <div className="filter-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              {t.clearSearch}
            </button>
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users size={18} />}
          title={t.noResults}
          hint={t.searchPlaceholder}
          action={
            <button type="button" className="btn btn-ghost" onClick={clearFilters}>
              {t.clearSearch}
            </button>
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          {[...grouped.entries()].map(([role, list]) => (
            <section key={role}>
              <div className="flex items-center justify-between mb-2">
                <h2 className="kicker m-0">
                  {t.roles[role]} · {list.length}
                </h2>
              </div>
              <div className="inbox-list">
                {list.map((u) => (
                  <div key={u.id} className="member-card">
                    <div className="member-row">
                      {u.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={u.photoUrl}
                          alt=""
                          className={`avatar object-cover ${avatarClass(u.role)}`}
                        />
                      ) : (
                        <div className={`avatar ${avatarClass(u.role)}`}>{initials(u.name)}</div>
                      )}

                      <div className="member-info">
                        <div className="member-name" title={u.name}>
                          {u.name}
                        </div>
                        <div
                          className="member-email"
                          title={`${u.email}${u.phone ? ` · ${u.phone}` : ""}`}
                        >
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ""}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {u.signatureUrl && (
                            <span className="state-badge is-ready">{t.signed}</span>
                          )}
                          {(u.role === "SUPERVISOR" || u.role === "RESIDENT") &&
                            u.assignments.length === 0 && (
                              <span className="page-count-pill">{t.noAssignedObras}</span>
                            )}
                        </div>

                        {(u.role === "SUPERVISOR" || u.role === "RESIDENT") &&
                          u.assignments.length > 0 && (
                            <div className="mt-2 max-w-md">
                              <Disclosure
                                title={`${u.assignments.length} ${t.assignedObras}`}
                              >
                                <div className="flex flex-col gap-1 px-3.5 py-2.5 border-t border-[var(--line)]">
                                  {u.assignments.map((p) => (
                                    <Link
                                      key={p.id}
                                      href={`/app/projects/${p.id}`}
                                      className="mono text-[0.75rem] text-[var(--accent-text)] hover:underline no-underline"
                                    >
                                      {p.name}
                                      {p.archived ? t.archivedSuffix : ""}
                                    </Link>
                                  ))}
                                </div>
                              </Disclosure>
                            </div>
                          )}
                      </div>

                      <span className={`role-badge ${roleClass(u.role)}`}>
                        {t.roles[u.role]}
                      </span>
                      <span className="member-date">
                        {t.added} {u.addedLabel}
                      </span>
                    </div>

                    <div className="member-actions">
                      <MemberProfileForm
                        userId={u.id}
                        memberName={u.name}
                        email={u.email}
                        // Email edit only: admins can't move another admin's address.
                        isAdmin={isAdmin && (u.role !== "ADMIN" || u.id === currentUserId)}
                        canEditSignature={u.role !== "ADMIN" || u.id === currentUserId}
                        phone={u.phone}
                        photoUrl={u.photoUrl}
                        signatureUrl={u.signatureUrl}
                        t={t.profile}
                      />

                      {isAdmin && u.verified && (
                        <ResetPasswordButton
                          userId={u.id}
                          name={u.name}
                          t={t.reset}
                        />
                      )}

                      {isAdmin && !u.verified && (
                        <InlineActionForm action={resendInviteForm} className="inline-confirm">
                          <input type="hidden" name="userId" value={u.id} />
                          <SubmitButton className="btn btn-ghost btn-sm">
                            {t.resendInvite}
                          </SubmitButton>
                        </InlineActionForm>
                      )}

                      {isAdmin && u.id !== currentUserId && (
                        <ArchiveRestoreButton
                          userId={u.id}
                          mode="archive"
                          name={u.name}
                          role={t.roles[u.role]}
                          t={t.archive}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
