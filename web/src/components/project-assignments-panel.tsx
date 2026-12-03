import type { Role } from "@prisma/client";
import { assignProjectUserForm, removeProjectAssignment } from "@/app/actions/project-assignments";
import { SubmitButton } from "@/components/submit-button";
import { InlineActionForm } from "@/components/inline-action-form";
import { ConfirmDialog } from "@/components/confirm-dialog";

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
  selectRole: string;
};

export function ProjectAssignmentsPanel({
  projectId, assignments, users, canManage, t,
}: {
  projectId: string;
  assignments: AssignmentRow[];
  users: UserOption[];
  canManage: boolean;
  t: T;
}) {
  const supervisors = assignments.filter((a) => a.role === "SUPERVISOR");
  const residents = assignments.filter((a) => a.role === "RESIDENT");
  return (
    <div className="assignment-panel">
      <div className="assignment-head">{t.title}</div>
      <AssignmentGroup label={t.supervisor} rows={supervisors} t={t} canManage={canManage} />
      <AssignmentGroup label={t.resident} rows={residents} t={t} canManage={canManage} />
      {assignments.length === 0 && <div className="mono text-steel" style={{ fontSize: "0.75rem" }}>{t.noAssigned}</div>}
      {canManage && (
        <InlineActionForm action={assignProjectUserForm} className="assignment-form">
          <input type="hidden" name="projectId" value={projectId} />
          <div className="form-group">
            <label className="form-label" htmlFor={`assign-role-${projectId}`}>{t.selectRole}</label>
            <select id={`assign-role-${projectId}`} name="role" className="input" defaultValue="SUPERVISOR">
              <option value="SUPERVISOR">{t.supervisor}</option>
              <option value="RESIDENT">{t.resident}</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`assign-user-${projectId}`}>{t.chooseUser}</label>
            <select id={`assign-user-${projectId}`} name="userId" className="input" required defaultValue="">
              <option value="" disabled>{t.chooseUser}</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
            </select>
          </div>
          <SubmitButton className="btn btn-ghost">{t.assign}</SubmitButton>
        </InlineActionForm>
      )}
    </div>
  );
}

function AssignmentGroup({
  label, rows, t, canManage,
}: {
  label: string;
  rows: AssignmentRow[];
  t: T;
  canManage: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="assignment-group">
      <div className="form-label">{label}</div>
      {rows.map((row) => (
        <div key={row.id} className="assignment-row">
          <span>{row.user.name}</span>
          <span className="mono text-steel">{row.user.email}</span>
          {canManage && (
            <ConfirmDialog
              action={removeProjectAssignment}
              fields={{ assignmentId: row.id }}
              trigger={t.remove}
              title={t.removeTitle.replace("{name}", row.user.name)}
              body={t.removeBody.replace("{name}", row.user.name).replace("{role}", label)}
              confirmLabel={t.remove}
              cancelLabel={t.removeCancel}
            />
          )}
        </div>
      ))}
    </div>
  );
}
