"use client";
import { useState } from "react";
import type { Role } from "@prisma/client";
import { assignProjectUserForm, removeProjectAssignmentForm } from "@/app/actions/project-assignments";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CustomSelect } from "@/components/ui/select";

type AssignmentRow = { id: string; role: Role; user: { name: string; email: string } };
type UserOption = { id: string; name: string; email: string; role: Role };
type T = {
  title: string;
  supervisor: string;
  resident: string;
  noAssigned: string;
  assign: string;
  remove: string;
  removeTitle: string;
  removeBody: string;
  removeCancel: string;
  chooseUser: string;
  allAssigned?: string;
  searchPlaceholder?: string;
  noResults?: string;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function ProjectAssignmentsPanel({
  projectId,
  assignments,
  users,
  canManage,
  t,
}: {
  projectId: string;
  assignments: AssignmentRow[];
  users: UserOption[];
  canManage: boolean;
  t: T;
}) {
  const [selectedUserId, setSelectedUserId] = useState("");
  const supervisors = assignments.filter((a) => a.role === "SUPERVISOR");
  const residents = assignments.filter((a) => a.role === "RESIDENT");
  const assignedEmails = new Set(assignments.map((a) => a.user.email));
  const assignable = users.filter(
    (u) => (u.role === "SUPERVISOR" || u.role === "RESIDENT") && !assignedEmails.has(u.email),
  );
  const roleName = (role: Role) => (role === "RESIDENT" ? t.resident : t.supervisor);
  // After an assignment lands, the chosen user leaves `assignable`: a stale pick
  // must not stay selected, posted, or enable the submit button.
  const effectiveUserId = assignable.some((u) => u.id === selectedUserId) ? selectedUserId : "";

  return (
    <section className="assignment-panel">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="assignment-head m-0">{t.title}</h2>
        <span className="page-count-pill">{assignments.length}</span>
      </div>

      <AssignmentGroup label={t.supervisor} role="SUPERVISOR" rows={supervisors} t={t} canManage={canManage} />
      <AssignmentGroup label={t.resident} role="RESIDENT" rows={residents} t={t} canManage={canManage} />

      {assignments.length === 0 && (
        <p className="mono text-steel text-xs m-0 py-2">{t.noAssigned}</p>
      )}

      {canManage && (
        assignable.length === 0 ? (
          <p className="text-xs text-[var(--steel)] m-0 mt-3 pt-3 border-t border-[var(--line)]">
            {t.allAssigned ?? t.noAssigned}
          </p>
        ) : (
          <InlineActionForm action={assignProjectUserForm} className="assignment-form pt-3 mt-3 border-t border-[var(--line)]">
            <input type="hidden" name="projectId" value={projectId} />
            <div className="form-group">
              <label className="form-label" htmlFor={`assign-user-${projectId}`}>
                {t.chooseUser}
              </label>
              <CustomSelect
                id={`assign-user-${projectId}`}
                name="userId"
                value={effectiveUserId}
                onChange={setSelectedUserId}
                searchable
                required
                placeholder={t.chooseUser}
                searchPlaceholder={t.searchPlaceholder ?? t.chooseUser}
                emptyText={t.noResults ?? "..."}
                ariaLabel={t.chooseUser}
                options={assignable.map((u) => ({
                  value: u.id,
                  label: `${u.name} · ${roleName(u.role)}`,
                  meta: u.email,
                }))}
              />
              <noscript>
                <select name="userId" className="input" required defaultValue="">
                  <option value="" disabled>{t.chooseUser}</option>
                  {assignable.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {roleName(u.role)} · {u.email}
                    </option>
                  ))}
                </select>
              </noscript>
            </div>
            <SubmitButton className="btn btn-accent" disabled={!effectiveUserId}>
              {t.assign}
            </SubmitButton>
          </InlineActionForm>
        )
      )}
    </section>
  );
}

function AssignmentGroup({
  label,
  role,
  rows,
  t,
  canManage,
}: {
  label: string;
  role: "SUPERVISOR" | "RESIDENT";
  rows: AssignmentRow[];
  t: T;
  canManage: boolean;
}) {
  if (rows.length === 0) return null;
  const avatarRoleClass = role === "SUPERVISOR" ? "role-supervisor" : "role-resident";
  const badgeRoleClass = role === "SUPERVISOR" ? "is-supervisor" : "is-resident";

  return (
    <div className="assignment-group">
      <div className="form-label mb-1.5">{label}</div>
      <div className="flex flex-col">
        {rows.map((row) => (
          <div key={row.id} className="assignment-row">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`avatar is-sm ${avatarRoleClass}`} aria-hidden="true">
                {initials(row.user.name)}
              </span>
              <span className="font-semibold text-[var(--ink)] truncate">{row.user.name}</span>
            </div>
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="mono text-steel text-xs truncate">{row.user.email}</span>
              <span className={`role-badge ${badgeRoleClass}`}>{label}</span>
            </div>
            {canManage ? (
              <ConfirmDialog
                action={removeProjectAssignmentForm}
                fields={{ assignmentId: row.id }}
                trigger={t.remove}
                title={t.removeTitle.replace("{name}", row.user.name)}
                body={t.removeBody.replace("{name}", row.user.name).replace("{role}", label)}
                confirmLabel={t.remove}
                cancelLabel={t.removeCancel}
              />
            ) : (
              <span aria-hidden="true" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
