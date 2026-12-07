import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { generateRegistrationCode } from "@/lib/project/registration-code";
import { notifyEvent } from "@/lib/notifications/events";
import { createNotifications } from "@/lib/notifications/create";
import { getNotificationSections } from "@/lib/notifications/sections";
import { localizeNotification, messageFields, renderNotificationMessage } from "@/lib/notifications/messages";

describe("renderNotificationMessage", () => {
  const cases: Array<[string, Record<string, string | null>, string, string | null, string, string | null]> = [
    ["partida.completed", { name: "Zapata" }, "Partida concluida: Zapata", null, "Work item completed: Zapata", null],
    ["partida.reopened", { name: "Zapata" }, "Partida reabierta: Zapata", null, "Work item reopened: Zapata", null],
    ["partida.created", { name: "Zapata" }, "Nueva partida: Zapata", null, "New work item: Zapata", null],
    ["block.closed", { name: "B1" }, "Bloque cerrado: B1", null, "Block closed: B1", null],
    ["block.reopened", { name: "B1" }, "Bloque reabierto: B1", null, "Block reopened: B1", null],
    ["block.created", { name: "B1" }, "Nuevo bloque: B1", null, "New block: B1", null],
    ["reminder.resolved", { name: "Zapata" }, "Recordatorio resuelto: Zapata", null, "Reminder resolved: Zapata", null],
    ["request.created", { kind: "CHANGE", code: "SC-1", title: "Refuerzo" }, "Solicitud de cambio SC-1: Refuerzo", null, "Change request SC-1: Refuerzo", null],
    ["alert.created", { kind: "ALERT", code: "SC-2", title: "Grieta" }, "Alerta SC-2: Grieta", null, "Alert SC-2: Grieta", null],
    ["request.resolved", { kind: "CHANGE", code: "SC-1", title: "Refuerzo", note: "ok" }, "Solicitud de cambio SC-1 integrada", "Refuerzo · ok", "Change request SC-1 integrated", "Refuerzo · ok"],
    ["request.rejected", { kind: "ALERT", code: "SC-2", title: "Grieta", note: "no" }, "Alerta SC-2 rechazada", "Grieta · no", "Alert SC-2 rejected", "Grieta · no"],
    ["user.archived", { name: "Ana", role: "MANAGER", project: "Torre", actor: "Luis" }, "Usuario archivado: Ana", "Ana (Gerente) fue removido de Torre por Luis.", "User archived: Ana", "Ana (Manager) was removed from Torre by Luis."],
    ["delete.partida", { name: "Zapata", actor: "Luis" }, "Partida borrada definitivamente: Zapata", "Borrada por Luis.", "Work item permanently deleted: Zapata", "Deleted by Luis."],
    ["delete.segment", { name: "B1", actor: null }, "Bloque borrado definitivamente: B1", "Borrado por Desconocido.", "Block permanently deleted: B1", "Deleted by Unknown."],
    ["delete.project", { name: "Torre", actor: "Luis" }, "Obra borrada definitivamente: Torre", "Borrada por Luis.", "Site permanently deleted: Torre", "Deleted by Luis."],
    ["informe.ready", { brief: "Resumen" }, "Informe listo", "Resumen", "Report ready", "Resumen"],
  ];
  it.each(cases)("%s renders in ES and EN", (key, params, esT, esB, enT, enB) => {
    expect(renderNotificationMessage(key, params, "es")).toEqual({ title: esT, body: esB });
    expect(renderNotificationMessage(key, params, "en")).toEqual({ title: enT, body: enB });
  });

  it("translates the informe failure code for the reader", () => {
    const es = renderNotificationMessage("informe.failed", { error: "informeTimedOut" }, "es");
    const en = renderNotificationMessage("informe.failed", { error: "informeTimedOut" }, "en");
    expect(es?.title).toBe("Informe falló");
    expect(en?.title).toBe("Report failed");
    expect(es?.body).toBeTruthy();
    expect(en?.body).toBeTruthy();
    expect(en?.body).not.toBe(es?.body);
  });

  it("returns null for null key, unknown key and bad params", () => {
    expect(renderNotificationMessage(null, {}, "en")).toBeNull();
    expect(renderNotificationMessage("nope.nope", { name: "x" }, "en")).toBeNull();
    expect(renderNotificationMessage("partida.completed", null, "en")).toBeNull();
    expect(renderNotificationMessage("partida.completed", [], "en")).toBeNull();
    expect(renderNotificationMessage("partida.completed", { name: 5 }, "en")).toBeNull();
    expect(renderNotificationMessage("request.created", { kind: "WEIRD", code: "1", title: "t" }, "en")).toBeNull();
    expect(renderNotificationMessage("informe.failed", { error: "__proto__" }, "en")).toBeNull();
  });

  it("localizeNotification falls back to the stored text", () => {
    const row = { title: "Guardado", body: "Cuerpo" };
    expect(localizeNotification(row, "en")).toEqual(row);
    expect(localizeNotification({ ...row, messageKey: "zzz", messageParams: {} }, "en")).toEqual(row);
    expect(localizeNotification({ ...row, messageKey: "partida.completed", messageParams: { name: 1 } }, "en")).toEqual(row);
  });

  it("messageFields stores the Spanish rendering with the raw params", () => {
    expect(messageFields("block.created", { name: "B1" })).toEqual({
      title: "Nuevo bloque: B1", body: null, messageKey: "block.created", messageParams: { name: "B1" },
    });
  });
});

describe("notification messages in the database", () => {
  let companyId = "", adminId = "", otherId = "", projectId = "";
  beforeAll(async () => {
    const s = `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    companyId = (await prisma.company.create({ data: { name: `Msg Co ${s}` } })).id;
    adminId = (await prisma.user.create({ data: { email: `a-${s}@x.do`, name: "A", role: "ADMIN", companyId, passwordHash: "x" } })).id;
    otherId = (await prisma.user.create({ data: { email: `b-${s}@x.do`, name: "B", role: "ADMIN", companyId, passwordHash: "x" } })).id;
    projectId = (await prisma.project.create({ data: { companyId, name: `Msg ${s}`, registrationCode: generateRegistrationCode() } })).id;
  });
  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { companyId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({ where: { companyId } });
    await prisma.company.deleteMany({ where: { id: companyId } });
  });

  it("notifyEvent stores messageKey and messageParams next to the Spanish text", async () => {
    await notifyEvent({ key: "block.created", companyId, actorId: otherId, projectId, ...messageFields("block.created", { name: "Torre B" }) });
    const row = await prisma.notification.findFirstOrThrow({ where: { companyId, userId: adminId, eventKey: "block.created" } });
    expect(row.title).toBe("Nuevo bloque: Torre B");
    expect(row.messageKey).toBe("block.created");
    expect(row.messageParams).toEqual({ name: "Torre B" });
  });

  it("an EN reader sees English for a new row and stored Spanish for an old row", async () => {
    await prisma.notification.deleteMany({ where: { companyId } });
    await createNotifications([
      { companyId, userId: adminId, type: "block.created", eventKey: "block.created", projectId, ...messageFields("block.created", { name: "Torre B" }) },
      { companyId, userId: adminId, type: "block.closed", eventKey: "block.closed", projectId, title: "Bloque cerrado: Viejo", body: null },
    ]);
    const page = { unreadPage: 1, readPage: 1, pageSize: 25 };
    const en = await getNotificationSections(adminId, { lane: "activity" }, page, "en");
    expect(en.unread.items.map((i) => i.title).sort()).toEqual(["New block: Torre B", "Bloque cerrado: Viejo"].sort());
    const es = await getNotificationSections(adminId, { lane: "activity" }, page, "es");
    expect(es.unread.items.map((i) => i.title).sort()).toEqual(["Bloque cerrado: Viejo", "Nuevo bloque: Torre B"]);
  });
});
