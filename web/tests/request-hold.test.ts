import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { requestHoldLine } from "@/lib/project/request-hold";

const copy = {
  open: "La tiene la gerencia, en espera de revisión",
  resolvedBy: "La resolvió {name}",
  resolvedUnknown: "Cerrada sin nombre de quien la resolvió",
  deadline: "Plazo {date}",
  noDeadline: "Sin plazo",
};

describe("requestHoldLine", () => {
  it("holds an open request for management and still shows a missing deadline", () => {
    expect(requestHoldLine({ status: "OPEN", resolverName: "Ana", deadlineText: null }, copy))
      .toBe("La tiene la gerencia, en espera de revisión. Sin plazo.");
  });

  it("names the resolver on an integrated or rejected request", () => {
    expect(requestHoldLine({ status: "INTEGRATED", resolverName: "Ana", deadlineText: "15 ene 2027" }, copy))
      .toBe("La resolvió Ana. Plazo 15 ene 2027.");
    expect(requestHoldLine({ status: "REJECTED", resolverName: "Luis", deadlineText: "15 ene 2027" }, copy))
      .toBe("La resolvió Luis. Plazo 15 ene 2027.");
  });

  it("does not invent a name when a closed request has no resolver", () => {
    expect(requestHoldLine({ status: "REJECTED", resolverName: null, deadlineText: null }, copy))
      .toBe("Cerrada sin nombre de quien la resolvió. Sin plazo.");
  });
});

describe("solicitud required fields and links", () => {
  const form = readFileSync(path.resolve(__dirname, "../src/components/cambios-create.tsx"), "utf8");
  const list = readFileSync(path.resolve(__dirname, "../src/components/cambios-list.tsx"), "utf8");
  const schema = readFileSync(path.resolve(__dirname, "../prisma/schema.prisma"), "utf8");

  it("shows a required mark and help text on the new request form", () => {
    expect(form).toContain("requiredHelp");
    expect(form).toContain("requiredMark");
  });

  it("links each request to its blocks and work items and prints the hold line", () => {
    expect(list).toContain("requestHoldLine");
    expect(list).toContain("projectTabHref");
    expect(list).toContain("/app/partidas/");
  });

  it("keeps the three stored request statuses", () => {
    const block = schema.slice(schema.indexOf("enum ChangeStatus"), schema.indexOf("enum RequestKind"));
    expect(block).toContain("OPEN");
    expect(block).toContain("INTEGRATED");
    expect(block).toContain("REJECTED");
    expect(block).not.toMatch(/BORRADOR|EN_REVISION|APROBADA/);
  });
});
