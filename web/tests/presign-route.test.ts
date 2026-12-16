import { beforeEach, describe, expect, it, vi } from "vitest";
import { verifyUploadGrant } from "@/lib/uploads/grant";

const authMock = vi.hoisted(() => vi.fn());
const presignPut = vi.hoisted(() => vi.fn());
const canAccessProjectMock = vi.hoisted(() => vi.fn());
const rateLimitMock = vi.hoisted(() => vi.fn());
const storageMock = vi.hoisted(() => ({ put: vi.fn(), get: vi.fn(), presignPut }) as Record<string, unknown>);
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique: vi.fn().mockImplementation(async () => userRow) } } }));
vi.mock("@/lib/storage", () => ({ storage: storageMock }));
vi.mock("@/lib/authz/projects", () => ({ canAccessProject: canAccessProjectMock }));
vi.mock("@/lib/auth/rate-limit", () => ({ rateLimit: rateLimitMock }));

let userRow: Record<string, unknown> | null = null;

import { POST } from "@/app/api/uploads/presign/route";

function req(body: unknown) {
  return new Request("http://test.local/api/uploads/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  authMock.mockReset();
  presignPut.mockReset();
  canAccessProjectMock.mockReset();
  rateLimitMock.mockReset();
  storageMock.presignPut = presignPut;
  userRow = { id: "u1", companyId: "c1", role: "ADMIN", disabledAt: null, sessionVersion: 0, name: "U", email: "u@x.do" };
  authMock.mockResolvedValue({ user: { id: "u1", companyId: "c1", role: "ADMIN" } });
  canAccessProjectMock.mockResolvedValue(true);
  rateLimitMock.mockResolvedValue(false);
  presignPut.mockResolvedValue({ url: "https://r2.example/put?sig=x", key: "11111111-2222-3333-4444-555555555555.pdf" });
});

describe("POST /api/uploads/presign", () => {
  it("401s without a session", async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(401);
  });
  it("400s when projectId is missing", async () => {
    const res = await POST(req({ contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(400);
  });
  it("403s when the user lacks project access", async () => {
    canAccessProjectMock.mockResolvedValue(false);
    const res = await POST(req({ projectId: "p-foreign", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(403);
    expect(presignPut).not.toHaveBeenCalled();
  });
  it("429s when rate limit is exceeded", async () => {
    rateLimitMock.mockResolvedValue(true);
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(429);
    expect(presignPut).not.toHaveBeenCalled();
  });
  it("rejects a disallowed content type", async () => {
    const res = await POST(req({ projectId: "p1", contentType: "image/svg+xml", size: 1000 }));
    expect(res.status).toBe(415);
  });
  it("rejects a spreadsheet on the registro upload", async () => {
    const res = await POST(req({
      projectId: "p1",
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size: 1000,
    }));
    expect(res.status).toBe(415);
    expect(presignPut).not.toHaveBeenCalled();
  });
  it("rejects an oversize file with a message", async () => {
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 31 * 1024 * 1024 }));
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(typeof body.error).toBe("string");
  });
  it("rejects a bogus size", async () => {
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: -5 }));
    expect(res.status).toBe(400);
  });
  it("returns direct:false when the storage driver cannot presign", async () => {
    storageMock.presignPut = undefined;
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ direct: false });
  });
  it("returns a JSON error when storage.presignPut throws", async () => {
    presignPut.mockRejectedValueOnce(new Error("R2 down"));
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(typeof body.error).toBe("string");
  });
  it("returns a presigned url plus a grant bound to user and project", async () => {
    const res = await POST(req({ projectId: "p1", contentType: "application/pdf", size: 1000 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.direct).toBe(true);
    expect(body.url).toBe("https://r2.example/put?sig=x");
    expect(body.key).toBe("11111111-2222-3333-4444-555555555555.pdf");
    expect(body.fileType).toBe("PDF");
    expect(verifyUploadGrant("u1", "p1", body)).toBe(true);
    expect(verifyUploadGrant("u1", "other-project", body)).toBe(false);
    expect(verifyUploadGrant("someone-else", "p1", body)).toBe(false);
    expect(presignPut).toHaveBeenCalledWith({ contentType: "application/pdf", size: 1000 });
  });
});
