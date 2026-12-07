import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/project-assignments", () => ({
  assignProjectUserForm: async () => null,
  removeProjectAssignmentForm: async () => null,
}));

import { ProjectAssignmentsPanel } from "@/components/project-assignments-panel";

const t = {
  title: "Equipo", supervisor: "Supervisor", resident: "Residente",
  noAssigned: "Nadie", assign: "Asignar", remove: "Quitar",
  removeTitle: "Quitar", removeBody: "Fuera", removeCancel: "Cancelar",
  chooseUser: "Seleccionar colaborador",
};

describe("project assignment form", () => {
  it("offers only supervisors and residents, and no separate role control", () => {
    const html = renderToStaticMarkup(createElement(ProjectAssignmentsPanel, {
      projectId: "p1",
      assignments: [],
      canManage: true,
      users: [
        { id: "res", name: "Ana", email: "ana@x.do", role: "RESIDENT" },
        { id: "adm", name: "Admin", email: "admin@x.do", role: "ADMIN" },
      ],
      t,
    }));
    expect(html).not.toContain('name="role"');
    expect(html).toContain("Ana");
    expect(html).toContain("Residente");
    expect(html).not.toContain("admin@x.do");
  });
});
